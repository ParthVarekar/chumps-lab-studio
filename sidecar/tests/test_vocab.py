"""Tests for T-0054: Kokoro code-token pronunciation and ASR vocabulary restoration."""

from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

from cls_sidecar import asr, tts, vocab

CACHE_DIR = Path(r"D:\ChumpsLabStudio\cache\test-vocab")
POINTERS_DIR = Path(r"D:\ChumpsLabStudio\projects\_qa-video-pointers")


def _assert_monotonic_words(words: list[dict]) -> None:
    assert words, "expected non-empty words list"
    prev_start = -1.0
    for w in words:
        s = float(w["start"])
        e = float(w["end"])
        assert s >= 0.0, f"negative start on {w}"
        assert e >= s, f"end < start on {w}"
        assert s >= prev_start - 1e-3, f"non-monotonic timing before {w} (prev_start={prev_start})"
        prev_start = s


class VocabUnitTest(unittest.TestCase):
    def test_prepare_for_tts_defaults_boundaries_and_extensions(self) -> None:
        sample = "Pointers in C++. Use std::cout and std:: before cout, endl, g++, #include; not account or endless."
        spoken = vocab.prepare_for_tts(sample)
        self.assertIn("C plus plus", spoken)
        self.assertIn("standard see out", spoken)
        self.assertIn("standard colon colon", spoken)
        self.assertIn("see out", spoken)
        self.assertIn("end line", spoken)
        self.assertIn("G plus plus", spoken)
        self.assertIn("hash include", spoken)
        self.assertIn("account", spoken)
        self.assertIn("endless", spoken)

        ext = vocab.load_pronunciations(extra={"Qwen": "Kwen", "std::cout": "std c out"})
        out = vocab.prepare_for_tts("Ask Qwen about std::cout.", ext)
        self.assertEqual(out, "Ask Kwen about std c out.")

    def test_no_script_dict_and_ocr_fallback_fixes_t0012_garbles(self) -> None:
        fake_asr = [
            {"text": "Pointers", "start": 0.32, "end": 1.04},
            {"text": "in", "start": 1.04, "end": 1.28},
            {"text": "C.", "start": 1.28, "end": 2.48},
            {"text": "asks", "start": 25.1, "end": 25.4},
            {"text": "C<unk>", "start": 25.4, "end": 26.0},
            {"text": "with", "start": 32.0, "end": 32.2},
            {"text": "STD,", "start": 32.2, "end": 32.7},
            {"text": "count.", "start": 32.7, "end": 33.4},
            {"text": "and", "start": 53.0, "end": 53.2},
            {"text": "Endle.", "start": 53.2, "end": 53.9},
            {"text": "compile", "start": 65.0, "end": 65.4},
            {"text": "with", "start": 65.4, "end": 65.6},
            {"text": "G", "start": 65.6, "end": 66.2},
        ]
        ocr_els = json.loads((POINTERS_DIR / "ocr.json").read_text(encoding="utf-8"))["elements"]
        restored = vocab.restore_words(fake_asr, script=None, ocr=ocr_els)
        _assert_monotonic_words(restored)
        joined = " ".join(w["text"] for w in restored)
        self.assertIn("C++.", joined)
        self.assertIn("std::cout.", joined)
        self.assertIn("endl.", joined)
        self.assertIn("g++", joined)
        # Merged span "STD, count." keeps exact [32.2, 33.4] bounds
        cout_word = next(w for w in restored if "std::cout" in w["text"])
        self.assertAlmostEqual(cout_word["start"], 32.2, places=3)
        self.assertAlmostEqual(cout_word["end"], 33.4, places=3)

    def test_ordinary_speech_unchanged_without_ocr_and_restored_with_nearby_ocr(self) -> None:
        def words_for(sentence: str, start: float = 5.0) -> list[dict]:
            parts = sentence.split()
            return [{"text": p, "start": round(start + i * 0.3, 3), "end": round(start + (i + 1) * 0.3, 3)} for i, p in enumerate(parts)]

        probes = [
            ("I will see out the year", "cout"),
            ("the end line was close", "endl"),
            ("check the size of the file", "sizeof"),
            ("a null pointer bug", "nullptr"),
            ("print f is old", "printf"),
            ("the standard end line of the poem", "std::endl"),
        ]
        # No script and no OCR: ordinary speech stays 100% untouched
        for sentence, _tok in probes:
            restored = vocab.restore_words(words_for(sentence, 5.0), script=None, ocr=None)
            self.assertEqual(" ".join(w["text"] for w in restored), sentence)

        # Far-away OCR (> 10s away) must NOT trigger rewrite either
        for sentence, tok in probes:
            far_ocr = [{"text": tok, "from": 40.0, "to": 45.0}]
            restored = vocab.restore_words(words_for(sentence, 5.0), script=None, ocr=far_ocr)
            self.assertEqual(" ".join(w["text"] for w in restored), sentence)

        # Nearby OCR evidence (within 10s) restores each canonical code token cleanly
        for sentence, tok in probes:
            near_ocr = [{"text": f"code: {tok};", "from": 4.0, "to": 8.0}]
            restored = vocab.restore_words(words_for(sentence, 5.0), script=None, ocr=near_ocr)
            self.assertIn(tok, " ".join(w["text"] for w in restored), f"expected {tok} for {sentence!r}")

        # Unambiguous speech-only rules still fire with no script & no OCR
        unambiguous = vocab.restore_words(words_for("Using c plus plus and g plus plus with hash include and standard see out"), script=None, ocr=None)
        joined = " ".join(w["text"] for w in unambiguous)
        for tok in ("C++", "g++", "#include", "std::cout"):
            self.assertIn(tok, joined)


class VocabEndToEndKokoroParakeetTest(unittest.TestCase):
    def test_t0012_script_synth_transcribe_with_script_and_ocr_fallback(self) -> None:
        script = json.loads((POINTERS_DIR / "voice" / "script.json").read_text(encoding="utf-8"))
        ocr_els = json.loads((POINTERS_DIR / "ocr.json").read_text(encoding="utf-8"))["elements"]

        out_dir = CACHE_DIR / "t0012-e2e"
        out_dir.mkdir(parents=True, exist_ok=True)

        # 1) Synthesize T-0012 script with Kokoro (pre-TTS pronunciation pass)
        timing = tts.build(script, out_dir, voice="am_michael", rate=1.05, engine="kokoro")
        self.assertEqual(len(timing), len(script))
        timing_disk = json.loads((out_dir / "timing.json").read_text(encoding="utf-8"))
        # Original spellings preserved in timing.json
        all_timing_text = " ".join(item["text"] for item in timing_disk)
        for tok in ("C++", "std::cout", "std::", "endl", "g++"):
            self.assertIn(tok, all_timing_text)
        # Spoken text was expanded for TTS
        self.assertIn("C plus plus", timing_disk[0].get("spoken", ""))

        # Convert narration.wav -> 16 kHz mono PCM16 WAV on D:
        wav16 = out_dir / "narration_16k.wav"
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(out_dir / "narration.wav"), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(wav16)],
            check=True,
        )

        # 2) Raw Parakeet ASR + Script Alignment Restoration
        raw_asr = asr.transcribe(wav16)
        _assert_monotonic_words(raw_asr["words"])

        with_script = vocab.restore_asr_result(raw_asr, script=script)
        _assert_monotonic_words(with_script["words"])
        for tok in ("C++", "std::cout", "std::", "endl", "g++"):
            self.assertIn(tok, with_script["text"], f"missing {tok!r} in script-restored text: {with_script['text']}")

        # 3) Same clip WITHOUT script, using code-token dictionary + OCR fallback
        with_ocr = vocab.restore_asr_result(raw_asr, script=None, ocr=ocr_els)
        _assert_monotonic_words(with_ocr["words"])
        for tok in ("C++", "std::cout", "endl", "g++"):
            self.assertIn(tok, with_ocr["text"], f"missing {tok!r} in OCR/dict-restored text: {with_ocr['text']}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
