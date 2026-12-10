"""Unit & CLI regression tests for AI pack preflight, no silent downloads, no raw tracebacks, and Kokoro exclusion (T-0067)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
import wave
from pathlib import Path
from unittest import mock

SIDECAR_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SIDECAR_ROOT.parent
sys.path.insert(0, str(SIDECAR_ROOT / "src"))

from cls_sidecar import asr, gateway, ocr, paths, tts  # noqa: E402


def _make_wav(path: Path, seconds: float = 0.5, sr: int = 16000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(b"\x00\x00" * int(seconds * sr))


class PacksPreflightTests(unittest.TestCase):
    def setUp(self) -> None:
        base_tmp = Path(r"D:\ChumpsLabStudio\tmp")
        base_tmp.mkdir(parents=True, exist_ok=True)
        self.tmp = base_tmp / f"_qa-py-packs-{uuid.uuid4().hex[:8]}"
        self.tmp.mkdir(parents=True, exist_ok=True)

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_asr_ensure_model_never_downloads_when_disabled(self) -> None:
        missing_dir = self.tmp / "models" / "parakeet-tdt-0.6b-v3-onnx"
        with mock.patch.object(asr, "MODEL_DIR", missing_dir), mock.patch.dict(
            os.environ, {"CLS_NO_AUTO_DOWNLOAD": "1", "CLS_OFFLINE": "1"}, clear=False
        ):
            with self.assertRaises(asr.ModelMissingError) as ctx:
                asr.ensure_model("int8")
            self.assertEqual(ctx.exception.code, "MODEL_MISSING")
            self.assertEqual(ctx.exception.pack_id, "speech")

    def test_asr_cli_clean_root_offline_no_traceback_no_hang(self) -> None:
        clean_root = self.tmp / "studio-clean"
        cfg_dir = self.tmp / "cfg"
        wav = self.tmp / "audio.wav"
        out_json = self.tmp / "words.json"
        _make_wav(wav)
        env = {
            **os.environ,
            "CLS_STUDIO_ROOT": str(clean_root),
            "CLS_CONFIG_DIR": str(cfg_dir),
            "CLS_OFFLINE": "1",
            "CLS_NO_AUTO_DOWNLOAD": "1",
        }
        res = subprocess.run(
            [sys.executable, "-m", "cls_sidecar.asr", str(wav), "--out", str(out_json), "--no-download"],
            cwd=str(SIDECAR_ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertNotIn("Traceback (most recent call last)", res.stderr)
        err_line = next((l for l in res.stderr.splitlines() if "CLS_ERROR_JSON:" in l), None)
        self.assertIsNotNone(err_line, f"Expected CLS_ERROR_JSON in stderr, got: {res.stderr}")
        payload = json.loads(err_line.split("CLS_ERROR_JSON:", 1)[1])  # type: ignore[union-attr]
        self.assertEqual(payload["code"], "MODEL_MISSING")
        self.assertEqual(payload["packId"], "speech")

    def test_ocr_missing_models_raises_without_network(self) -> None:
        empty_ocr = self.tmp / "empty-ocr"
        empty_ocr.mkdir(parents=True, exist_ok=True)
        with mock.patch.dict(
            os.environ,
            {"CLS_OCR_MODELS_DIR": str(empty_ocr), "CLS_NO_AUTO_DOWNLOAD": "1", "CLS_OFFLINE": "1"},
            clear=False,
        ):
            with self.assertRaises(ocr.OcrPackMissingError) as ctx:
                ocr.ensure_ocr_ready()
            self.assertEqual(ctx.exception.code, "PACK_MISSING")
            self.assertEqual(ctx.exception.pack_id, "ocr")

    def test_ocr_cli_clean_root_no_traceback(self) -> None:
        empty_ocr = self.tmp / "empty-ocr-cli"
        empty_ocr.mkdir(parents=True, exist_ok=True)
        env = {
            **os.environ,
            "CLS_OCR_MODELS_DIR": str(empty_ocr),
            "CLS_OFFLINE": "1",
            "CLS_NO_AUTO_DOWNLOAD": "1",
        }
        res = subprocess.run(
            [sys.executable, "-m", "cls_sidecar.ocr", str(self.tmp / "missing.mp4"), "--out", str(self.tmp / "ocr.json")],
            cwd=str(SIDECAR_ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertNotIn("Traceback (most recent call last)", res.stderr)
        self.assertIn("CLS_ERROR_JSON:", res.stderr)

    def test_tts_kokoro_excluded_when_packaged(self) -> None:
        script_file = self.tmp / "script.json"
        script_file.write_text(json.dumps([{"at": 0.0, "text": "Hello"}]), encoding="utf-8")
        out_dir = self.tmp / "tts_out"
        env = {
            **os.environ,
            "CLS_PACKAGED": "1",
            "CLS_OFFLINE": "1",
        }
        env.pop("CLS_ENABLE_CREATOR_TTS", None)
        res = subprocess.run(
            [sys.executable, "-m", "cls_sidecar.tts", str(script_file), str(out_dir), "--engine", "kokoro"],
            cwd=str(SIDECAR_ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertNotIn("Traceback (most recent call last)", res.stderr)
        err_line = next((l for l in res.stderr.splitlines() if "CLS_ERROR_JSON:" in l), None)
        self.assertIsNotNone(err_line, f"Expected CLS_ERROR_JSON in stderr, got: {res.stderr}")
        payload = json.loads(err_line.split("CLS_ERROR_JSON:", 1)[1])  # type: ignore[union-attr]
        self.assertEqual(payload["code"], "CREATOR_PACK_EXCLUDED")
        self.assertEqual(payload["packId"], "kokoro-creator")

    def test_resolve_ffmpeg_binary_precedence(self) -> None:
        res_dir = self.tmp / "res"
        (res_dir / "bin").mkdir(parents=True, exist_ok=True)
        bundled_ffmpeg = res_dir / "bin" / ("ffmpeg.exe" if sys.platform == "win32" else "ffmpeg")
        bundled_ffmpeg.write_text("stub", encoding="utf-8")
        override = str(self.tmp / "custom-ffmpeg.exe")
        self.assertEqual(
            paths.resolve_ffmpeg_binary("ffmpeg", env={"CLS_FFMPEG": override}, resources_dir=res_dir),
            override,
        )
        self.assertEqual(
            paths.resolve_ffmpeg_binary("ffmpeg", env={}, resources_dir=res_dir),
            str(bundled_ffmpeg),
        )
        self.assertEqual(
            paths.resolve_ffmpeg_binary("ffprobe", env={}, resources_dir=self.tmp / "empty"),
            "ffprobe",
        )

    def test_ffmpeg_h264_ladder_excludes_libx264_without_gpl(self) -> None:
        lgpl = paths.parse_ffmpeg_build(
            "ffmpeg version 8.1\nconfiguration: --disable-gpl --enable-ffnvcodec\n",
            " V....D h264_mf\n V....D libopenh264\n V....D libx264\n",
        )
        self.assertFalse(lgpl["gpl"])
        ladder = paths.ffmpeg_h264_ladder(lgpl, force_cpu=False)
        codecs = [cmd[cmd.index("-c:v") + 1] for cmd in ladder]
        self.assertEqual(codecs, ["h264_mf", "libopenh264"])
        self.assertNotIn("libx264", codecs)

        gpl = paths.parse_ffmpeg_build(
            "ffmpeg version 8.1\nconfiguration: --enable-gpl\n",
            " V....D h264_mf\n V....D libx264\n",
        )
        self.assertTrue(gpl["gpl"])
        gpl_codecs = [cmd[cmd.index("-c:v") + 1] for cmd in paths.ffmpeg_h264_ladder(gpl, force_cpu=True)]
        self.assertEqual(gpl_codecs, ["h264_mf", "libx264"])

    def test_gateway_rotate_log_file_caps_size_and_backups(self) -> None:
        log_file = self.tmp / "llm-requests.jsonl"
        payload = json.dumps({"ts": "2026-12-10T00:00:00", "status": 200}) + "\n"
        for _ in range(12):
            gateway.rotate_log_file(log_file, max_bytes=120, max_files=3, incoming_bytes=len(payload.encode("utf-8")))
            with log_file.open("a", encoding="utf-8") as fh:
                fh.write(payload)
        self.assertTrue(log_file.exists())
        self.assertLessEqual(log_file.stat().st_size, 120)
        self.assertTrue(log_file.with_name("llm-requests.jsonl.1").exists())
        self.assertTrue(log_file.with_name("llm-requests.jsonl.2").exists())
        self.assertTrue(log_file.with_name("llm-requests.jsonl.3").exists())
        self.assertFalse(log_file.with_name("llm-requests.jsonl.4").exists())


if __name__ == "__main__":
    unittest.main()
