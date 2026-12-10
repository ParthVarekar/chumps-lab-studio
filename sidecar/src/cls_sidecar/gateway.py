"""Model gateway: one place that talks to OpenRouter (and later NVIDIA / local llama.cpp).

Design points from the blueprint (Section 4.3):
- The OpenRouter free tier limits *requests* (20/min, 50 or 1,000/day), so callers batch work.
- Nemotron 3 Ultra's free endpoint has no `response_format`, so structured output uses one
  forced tool call whose parameters are a JSON Schema (`call_tool_json`).
- Every request is logged (metadata only, never prompt text or the API key) to
  D:\\ChumpsLabStudio\\logs\\llm-requests.jsonl, so request and token budgets can be measured.
"""

from __future__ import annotations

import json
import os
import random
import re
import time
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import httpx

from cls_sidecar.paths import STUDIO_ROOT

BASE_URL = "https://openrouter.ai/api/v1"
# The planner model (forced tool calls + a reasoning budget): Inkling 2 Small, as asked. Its FREE endpoint often answers HTTP 403 "only available on
# agentic harnesses" to ordinary API clients; _post then retries the same request on the backup (Nemotron 3 Ultra) and tries Inkling again after
# RESTRICTED_FOR_S seconds, so it is used whenever OpenRouter lets it through.
PLANNER_FREE = "thinkingmachines/inkling-2-small:free"
PLANNER_BACKUP = "nvidia/nemotron-3-ultra-550b-a55b:free"
ULTRA_FREE = PLANNER_FREE  # old name, kept so older scripts still import
FALLBACKS = {PLANNER_FREE: PLANNER_BACKUP}
RESTRICTED_FOR_S = 60  # a refusal costs ~0.1 s, so Inkling gets another chance every minute
_restricted_until: dict[str, float] = {}
SUPER_VL_FREE = "nvidia/nemotron-3.5-super-vl:free"
LOG_PATH = STUDIO_ROOT / "logs" / "llm-requests.jsonl"
DEFAULT_LOG_MAX_BYTES = 5 * 1024 * 1024
DEFAULT_LOG_MAX_FILES = 5


def rotate_log_file(
    log_path: Path,
    *,
    max_bytes: int = DEFAULT_LOG_MAX_BYTES,
    max_files: int = DEFAULT_LOG_MAX_FILES,
    incoming_bytes: int = 0,
) -> bool:
    """Rotate `log_path` to `.1`..`.<max_files>` when active bytes + `incoming_bytes` exceeds `max_bytes`."""
    if max_bytes <= 0 or not log_path.exists():
        return False
    limit_files = max(1, int(max_files))
    try:
        size = log_path.stat().st_size
        if size + max(0, int(incoming_bytes)) <= max_bytes:
            return False
        oldest = log_path.with_name(f"{log_path.name}.{limit_files}")
        if oldest.exists():
            oldest.unlink()
        for i in range(limit_files - 1, 0, -1):
            src = log_path.with_name(f"{log_path.name}.{i}")
            dst = log_path.with_name(f"{log_path.name}.{i + 1}")
            if src.exists():
                if dst.exists():
                    dst.unlink()
                src.replace(dst)
        bak1 = log_path.with_name(f"{log_path.name}.1")
        if bak1.exists():
            bak1.unlink()
        log_path.replace(bak1)
        return True
    except OSError:
        return False

RETRY_STATUS = {408, 429, 500, 502, 503, 504}


class GatewayError(RuntimeError):
    pass


# Local Qwen4-35B-A3B (llama.cpp, D:\llama\qwen4): OpenAI-compatible, unlimited and private. CLS_AI=auto (default) uses it first when its server
# answers, falling back to OpenRouter; CLS_AI=qwen uses only it; CLS_AI=cloud skips it. CPU-only mode (CLS_FORCE_CPU=1) never uses it.
QWEN_URL = (os.environ.get("CLS_QWEN_URL") or "http://127.0.0.1:8081").rstrip("/").removesuffix("/v1")
QWEN_MODEL = os.environ.get("CLS_QWEN_MODEL")
AI_MODE = os.environ.get("CLS_AI", "auto").lower()


def local_model_id(timeout_s: float = 1.5) -> str | None:
    """The local Qwen server's model id if it is answering (and local models are allowed), else None."""
    if AI_MODE == "cloud" or os.environ.get("CLS_FORCE_CPU", "").strip().lower() in ("1", "true", "yes"):
        return None
    try:
        r = httpx.get(f"{QWEN_URL}/v1/models", timeout=timeout_s)
        data = r.json().get("data") or []
        if r.status_code == 200 and data:
            return QWEN_MODEL or data[0]["id"]
        return None
    except Exception:
        return None


def to_local_params(params: dict) -> dict:
    """OpenRouter request fields → llama.cpp's: `reasoning` {enabled, effort} becomes `reasoning_effort`; OpenRouter-only fields are dropped."""
    out = {k: v for k, v in params.items() if k not in ("reasoning", "provider", "transforms", "fallback_model", "models", "route")}
    r = params.get("reasoning")
    if isinstance(r, dict):
        if r.get("enabled") is False:
            out["reasoning_effort"] = "off"
        else:
            out["reasoning_effort"] = "high" if r.get("effort") in ("high", "xhigh") else "low"
    elif "reasoning_effort" not in out:
        out["reasoning_effort"] = "off"
    if "max_tokens" in out and out.get("reasoning_effort", "off") != "off":
        out["max_tokens"] = int(out["max_tokens"]) + 4000  # room to think before the answer
    out["cache_prompt"] = True
    return out


PROJECT_ROOT = Path(__file__).resolve().parents[3]
PROJECT_KEY_VAR = "CLS_OPENROUTER_API_KEY"


def _read_dotenv(path: Path) -> dict[str, str]:
    """Minimal KEY=VALUE reader for the repo-root .env (git-ignored)."""
    out: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                v = v.strip()
                if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
                    v = v[1:-1]
                out[k.strip()] = v
    return out


def resolve_api_key() -> tuple[str | None, str]:
    """This project's own key wins over the machine-wide one.

    Order: CLS_OPENROUTER_API_KEY env var → CLS_OPENROUTER_API_KEY in <repo>/.env → OPENROUTER_API_KEY env var.
    Returns (key, source) — the source is safe to print, the key is not.
    """
    if os.environ.get(PROJECT_KEY_VAR):
        return os.environ[PROJECT_KEY_VAR], f"{PROJECT_KEY_VAR} environment variable"
    dotenv = _read_dotenv(PROJECT_ROOT / ".env")
    if dotenv.get(PROJECT_KEY_VAR):
        return dotenv[PROJECT_KEY_VAR], f"{PROJECT_KEY_VAR} in {PROJECT_ROOT / '.env'}"
    if os.environ.get("OPENROUTER_API_KEY"):
        return os.environ["OPENROUTER_API_KEY"], "OPENROUTER_API_KEY environment variable (shared key)"
    return None, "none"


class OpenRouterGateway:
    def __init__(self, api_key: str | None = None, timeout_s: float = 600.0, max_retries: int = 4):
        self.local_model = local_model_id()
        if AI_MODE == "qwen" and not self.local_model:
            raise GatewayError(f"CLS_AI=qwen but the local Qwen server is unavailable at {QWEN_URL}")
        if AI_MODE == "qwen":
            key, self.key_source = None, "local Qwen"
        else:
            key, self.key_source = (api_key, "argument") if api_key else resolve_api_key()
        self._local = httpx.Client(base_url=f"{QWEN_URL}/v1", timeout=httpx.Timeout(timeout_s, connect=10.0)) if self.local_model else None
        if not key and not self._local:
            raise GatewayError(f"No OpenRouter key: set {PROJECT_KEY_VAR} (or add it to {PROJECT_ROOT / '.env'}), or start the local Qwen server")
        self._client = httpx.Client(
            base_url=BASE_URL,
            timeout=httpx.Timeout(timeout_s, connect=20.0),
            headers={"Authorization": f"Bearer {key}", "X-Title": "Chumps Lab Studio"},
        ) if key else None
        self.max_retries = max_retries
        LOG_PATH.parent.mkdir(parents=True, exist_ok=True)

    def close(self) -> None:
        if self._client:
            self._client.close()
        if self._local:
            self._local.close()

    def __enter__(self) -> OpenRouterGateway:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    # ------------------------------------------------------------------ plumbing
    def _log(self, entry: dict) -> None:
        entry["ts"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        line = json.dumps(entry) + "\n"
        LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        rotate_log_file(LOG_PATH, incoming_bytes=len(line.encode("utf-8")))
        with LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(line)

    def _post(self, path: str, body: dict) -> dict:
        body = dict(body)
        wanted = body.get("model")
        # Which model to use when `wanted` is refused: the caller can name one (a picture job needs a vision model),
        # otherwise the default for that model (the planner's text backup).
        backup = body.pop("fallback_model", None) or FALLBACKS.get(wanted)
        if backup and wanted == PLANNER_FREE and _restricted_until.get(wanted, 0) > time.time():
            body["model"] = backup  # refused recently: don't knock again yet
        attempt = 0
        switched = False
        while True:
            t0 = time.perf_counter()
            try:
                resp = self._client.post(path, json=body)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                latency = round(time.perf_counter() - t0, 2)
                self._log({"path": path, "model": body.get("model"), "status": 0, "attempt": attempt, "latency_s": latency, "error": str(exc)[:200]})
                if attempt < self.max_retries:
                    time.sleep(min(2**attempt * 5 + random.uniform(0, 3), 120))
                    attempt += 1
                    continue
                raise GatewayError(f"{path} network error: {exc}") from exc
            latency = round(time.perf_counter() - t0, 2)
            data = _json_or_text(resp)
            usage = (data.get("usage") or {}) if isinstance(data, dict) else {}
            self._log({
                "path": path, "model": body.get("model"), "status": resp.status_code,
                "attempt": attempt, "latency_s": latency,
                "prompt_tokens": usage.get("prompt_tokens"), "completion_tokens": usage.get("completion_tokens"),
                "reasoning_tokens": (usage.get("completion_tokens_details") or {}).get("reasoning_tokens"),
                "provider": data.get("provider") if isinstance(data, dict) else None,
            })
            if resp.status_code == 200 and isinstance(data, dict) and "error" not in data:
                return data
            # OpenRouter sometimes reports an upstream failure (e.g. 504) inside an HTTP 200 body.
            code = resp.status_code
            if isinstance(data, dict) and isinstance(data.get("error"), dict):
                try:
                    code = int(data["error"].get("code") or code)
                except (TypeError, ValueError):
                    pass
            if code == 403 and not switched and backup and body.get("model") == PLANNER_FREE and "agentic harness" in str(_short(data)).lower():
                _restricted_until[body["model"]] = time.time() + RESTRICTED_FOR_S
                body["model"] = backup
                switched = True
                continue
            if code in RETRY_STATUS and attempt < self.max_retries:
                wait = _parse_retry_after(resp.headers.get("Retry-After")) or (2**attempt * 5 + random.uniform(0, 3))
                time.sleep(min(wait, 120))
                attempt += 1
                continue
            raise GatewayError(f"{path} failed with HTTP {resp.status_code}: {_short(data)}")

    # ------------------------------------------------------------------ API
    def key_info(self) -> dict:
        """Limits for this key (free-model daily ceiling, credits). Never includes the key itself."""
        if not self._client:
            raise GatewayError(f"No OpenRouter key: set {PROJECT_KEY_VAR}")
        resp = self._client.get("/key")
        resp.raise_for_status()
        return resp.json().get("data", {})

    def chat(self, model: str, messages: list[dict], **params: Any) -> dict:
        if self._local:
            body = {"model": self.local_model, "messages": messages, **to_local_params(params)}
            t0 = time.perf_counter()
            try:
                resp = self._local.post("/chat/completions", json=body)
                data = _json_or_text(resp)
                usage = (data.get("usage") or {}) if isinstance(data, dict) else {}
                self._log({"path": "/chat/completions", "model": f"{self.local_model} (local)", "status": resp.status_code, "attempt": 0,
                           "latency_s": round(time.perf_counter() - t0, 2), "prompt_tokens": usage.get("prompt_tokens"), "completion_tokens": usage.get("completion_tokens")})
                if resp.status_code == 200 and isinstance(data, dict) and "error" not in data:
                    return data
                err = f"local Qwen failed with HTTP {resp.status_code}: {_short(data)}"
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                err = f"local Qwen network error: {exc}"
            if AI_MODE == "qwen" or not self._client:
                raise GatewayError(err)
            # fall through to the cloud
        if not self._client:
            raise GatewayError(f"No OpenRouter key: set {PROJECT_KEY_VAR}")
        return self._post("/chat/completions", {"model": model, "messages": messages, **params})

    def call_tool_json(
        self, model: str, messages: list[dict], name: str, schema: dict, description: str = "", **params: Any
    ) -> tuple[dict, dict]:
        """Force the model to answer through one tool call; return (arguments, raw response)."""
        tool = {"type": "function", "function": {"name": name, "description": description, "parameters": schema}}
        body = {"tools": [tool], "tool_choice": {"type": "function", "function": {"name": name}}, **params}
        raw = self.chat(model, messages, **body)
        choices = raw.get("choices") or []
        if not choices:
            raise GatewayError("model returned no choices")
        message = choices[0].get("message") or {}
        calls = message.get("tool_calls") or []
        if not calls:
            raise GatewayError(f"model returned no tool call (finish_reason={choices[0].get('finish_reason')})")
        try:
            return json.loads(calls[0]["function"]["arguments"]), raw
        except (KeyError, TypeError, json.JSONDecodeError) as exc:
            raise GatewayError(f"model returned invalid JSON tool arguments: {exc}") from exc

    def json_schema_chat(self, model: str, messages: list[dict], name: str, schema: dict, **params: Any) -> tuple[dict, dict]:
        """Structured output via response_format (for endpoints that support it, e.g. Super VL free)."""
        fmt = {"type": "json_schema", "json_schema": {"name": name, "strict": True, "schema": schema}}
        raw = self.chat(model, messages, response_format=fmt, **params)
        choices = raw.get("choices") or []
        if not choices:
            raise GatewayError("model returned no choices")
        content = (choices[0].get("message") or {}).get("content") or ""
        try:
            return json.loads(_strip_fences(content)), raw
        except json.JSONDecodeError as exc:
            raise GatewayError(f"model returned invalid JSON content: {exc}") from exc


def image_part(path: Path, max_side: int = 1600, quality: int = 85) -> dict:
    """An OpenAI-style image content part (base64 JPEG), downscaled so the long side <= max_side."""
    import base64
    import io

    from PIL import Image

    with Image.open(path) as im:
        img = im.convert("RGB")
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}


def _parse_retry_after(val: str | None) -> float:
    if not val:
        return 0.0
    s = val.strip()
    try:
        return max(0.0, float(s))
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(s)
        return max(0.0, dt.timestamp() - time.time())
    except (TypeError, ValueError, OverflowError):
        return 0.0


def _json_or_text(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return resp.text[:500]


def _short(data: Any) -> str:
    if isinstance(data, dict) and "error" in data:
        err = data["error"]
        if isinstance(err, dict):
            meta = err.get("metadata") or {}
            detail = meta.get("raw") or meta.get("reasons") or ""
            return f"{err.get('code')}: {err.get('message')} {str(detail)[:600]}".strip()
        return str(err)[:300]
    return str(data)[:300]


def _strip_fences(text: str) -> str:
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)\s*```", text, re.S)
    if m:
        return m.group(1).strip()
    return text
