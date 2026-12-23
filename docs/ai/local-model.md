# Running on a local model

**Any program works** that speaks OpenAI's language: LM Studio, Ollama, llama.cpp (*Settings*, one click each). Each of them refuses something the
others accept; `askCompatible` in `app/server/llm.ts` says it differently then and remembers that. The context has to be 32,768 tokens or more: Ollama
gives 4,096 on ordinary graphics cards, and the editor says so when it notices. Measured is only the model below; the others are tested against
stand-ins with their real refusals (`app/test/local-models.test.mts`).

Chumps Lab Studio can run the assistant, element designer, and auto-edit planner on Qwen4-35B-A3B through
llama.cpp. The configured Windows endpoint listens on `127.0.0.1:8081`. The Studio editor listens on port `4173`.

## Start the editor in local-only mode

Use the existing Qwen server. If it is down when you ask the assistant, Studio launches
`D:\llama\qwen4\scripts\start.ps1` (`CLS_QWEN_START`) in the background, with no arguments, and answers at once that
the model is starting; ask again after 10-20 s. It only launches when that script exists and the configured address is
the one the script serves (`CLS_QWEN_START_URL`, default `http://127.0.0.1:8081`), at most once every 10 minutes. You
can also run the script yourself first.

```powershell
$env:CLS_AI = 'qwen'
cd app
node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

Open the AI workspace and check for **Qwen4-35B-A3B (local)** under an assistant reply. Local-only mode reports an
unavailable endpoint directly and leaves the cloud quota unused. When connecting to a different configured server,
set `CLS_QWEN_URL` and, if needed, `CLS_QWEN_MODEL` for the Studio and sidecar processes.

The assistant checks the local model endpoint with a 1.5-second timeout and caches the result for 30 seconds.
If the endpoint is unavailable, it reports that immediately. In `auto` mode, a configured cloud key enables
**Retry with cloud**. That action sends the request and relevant project context to the configured provider.

## How the local paths run

- The assistant uses the local grammar to choose editing intents from a compact list of candidate IDs. Enable
  **Review rendered frames** for visual checks. The vision encoder in the current setup runs on the CPU. The whole
  assistant request defaults to 60 seconds. Set `CLS_ASSISTANT_TIMEOUT_MS` on the Studio process to change it.
- The element designer checks the generated drawing and motion. It can retry with the validation failures and
  normalizes numeric ternaries to the renderer's `if(condition, trueValue, falseValue)` form.
- The planner uses forced tool calls over the numbered transcript and OCR timeline. Its local requests start with
  reasoning off and omit unused fields. Studio previews the visual intents, then sends placement and pacing feedback
  into one repair pass. Sidecar runs can include rendered-frame review. [Auto-edit workflow](auto-edit.md)

## Verify on a copy

Copy `showcase` to a `_qa-*` project under `D:\ChumpsLabStudio\projects`. From `app/`, run the local benchmark
against that copy and keep its output under the Studio cache on D:.

```powershell
node ../node_modules/tsx/dist/cli.mjs test/ai-bench.mts --project D:/ChumpsLabStudio/projects/_qa-ai-bench
```

See [tuning variables](../dev/operations.md#environment-variables), [test commands](../dev/testing.md#ai), and
[measured results](results.md).

Studio logs model calls to `D:\ChumpsLabStudio\logs\llm-requests.jsonl` by default. Node records include model,
route, request schema, HTTP status, tokens when available, and latency. The log stores request telemetry and omits
prompt and response content.
