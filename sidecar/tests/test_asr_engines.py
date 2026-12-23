"""The two speech engines: word times set by the sound, and whisper.cpp's output read correctly.

    .venv/Scripts/python.exe -m unittest tests.test_asr_engines
Set CLS_WHISPER_CLI (and CLS_WHISPER_MODEL) to try the real program as well.
"""

import json
import os
import tempfile
import unittest
import wave
from pathlib import Path

import numpy as np

import cls_sidecar  # noqa: F401
from cls_sidecar import asr_whisper as w
from cls_sidecar.asr import Word
from cls_sidecar.word_times import settle, silences

RATE = 16_000


def voice(spans, length, noise=0.0008, seed=1):
    """Something like speech at these times: a buzz that rises and falls, over a quiet room."""
    rng = np.random.default_rng(seed)
    out = rng.normal(0, noise, int(length * RATE)).astype(np.float32)
    for a, b in spans:
        t = np.arange(int((b - a) * RATE)) / RATE
        tone = sum(np.sin(2 * np.pi * f * t) / k for k, f in enumerate((130, 260, 390, 900, 1800), 1))
        swell = np.minimum(1, np.minimum(t / 0.012, (t[-1] - t) / 0.02 + 0.02))
        out[int(a * RATE) : int(a * RATE) + len(t)] += (0.16 * tone * swell * (0.8 + 0.2 * np.sin(2 * np.pi * 4 * t))).astype(np.float32)
    return out


class WordTimes(unittest.TestCase):
    #        a phrase, a pause, two words, a pause, one word
    SPANS = [(0.5, 1.4), (1.9, 2.7), (3.5, 3.9)]
    TRUE = [("One", 0.5, 0.9), ("two.", 0.9, 1.4), ("Three", 1.9, 2.3), ("four,", 2.3, 2.7), ("five", 3.5, 3.9)]

    def words(self, *off):
        return [Word(t, a + d, b) for (t, a, b), d in zip(self.TRUE, off)]

    def check(self, words, by=0.025):
        for w_, (text, a, b) in zip(words, self.TRUE):
            if text in ("One", "Three", "five"):
                self.assertAlmostEqual(w_.start, a, delta=by, msg=text)
            if text in ("two.", "four,", "five"):
                self.assertAlmostEqual(w_.end, b, delta=0.05, msg=text)
        self.in_order(words)

    def in_order(self, words):
        for x, y in zip(words, words[1:]):
            self.assertLess(x.start, y.start)
            self.assertLessEqual(x.end, y.start + 1e-9)
        for x in words:
            self.assertGreater(x.end, x.start)

    def test_starts_and_ends_go_to_the_sound(self):
        audio = voice(self.SPANS, 4.5)
        for off in [(-0.15, -0.1, -0.18, -0.1, -0.2), (0.1, 0.1, 0.12, 0.1, 0.14), (0.02, 0, -0.29, -0.02, 0.0)]:
            self.check(settle(self.words(*off), audio, RATE))

    def test_a_steady_delay_is_taken_off(self):
        self.check(settle(self.words(0.09, 0.09, 0.09, 0.09, 0.09), voice(self.SPANS, 4.5), RATE, 0.09))

    def test_two_words_in_one_silence(self):
        # "two." is said to begin after it was over, "Three" before it began.
        words = settle([Word("One", 0.5, 1.4), Word("two.", 1.45, 1.6), Word("Three", 1.6, 2.3), Word("four", 2.3, 2.7), Word("five", 3.5, 3.9)], voice(self.SPANS, 4.5), RATE)
        self.assertLess(words[1].start, 1.35)
        self.assertAlmostEqual(words[2].start, 1.9, delta=0.025)
        self.in_order(words)

    def test_the_words_after_a_moved_one_make_room(self):
        words = settle([Word("One", 0.5, 1.4), Word("a", 1.6, 1.75), Word("b", 1.75, 1.85), Word("c", 1.88, 2.2), Word("d", 2.4, 2.7)], voice(self.SPANS, 4.5), RATE)
        self.assertAlmostEqual(words[1].start, 1.9, delta=0.025)
        self.in_order(words)

    def test_music_under_the_voice_changes_nothing(self):
        audio = voice([*self.SPANS, (0, 4.5)], 4.5)
        self.assertIsNone(silences(audio, RATE))
        words = settle(self.words(-0.1, 0, 0.1, 0, -0.1), audio, RATE)
        self.assertEqual([round(x.start, 3) for x in words], [0.4, 0.9, 2.0, 2.3, 3.4])

    def test_a_click_does_not_end_a_silence(self):
        audio = voice(self.SPANS, 4.5)
        audio[int(3.1 * RATE) : int(3.1 * RATE) + 160] += 0.3
        self.check(settle(self.words(-0.1, -0.05, -0.1, 0, -0.25), audio, RATE))

    def test_nothing(self):
        self.assertEqual(settle([], np.zeros(1000, np.float32), RATE), [])
        self.assertEqual(len(settle([Word("a", 0, 0.1)], np.zeros(100, np.float32), RATE)), 1)


def token(text, a, b, dtw=None):
    return {"text": text, "offsets": {"from": int(a * 1000), "to": int(b * 1000)}, "t_dtw": -1 if dtw is None else int(dtw * 100)}


def segment(text, a, b, tokens):
    return {"text": text, "offsets": {"from": int(a * 1000), "to": int(b * 1000)}, "tokens": [token("[_BEG_]", a, a), *tokens]}


class WhisperOutput(unittest.TestCase):
    def test_words_from_tokens(self):
        data = {"transcription": [segment(" Loops, tell C++ it's done.", 0.5, 2.4, [token(" Lo", 0.5, 0.7, 0.6), token("ops", 0.7, 0.9, 0.8), token(",", 0.9, 0.95, 0.95), token(" tell", 1.0, 1.2, 1.1), token(" C", 1.2, 1.3, 1.3), token("++", 1.3, 1.5, 1.4), token(" it", 1.5, 1.6, 1.6), token("'s", 1.6, 1.7, 1.7), token(" done", 1.7, 2.2, 1.8), token(".", 2.2, 2.4, 2.3), token("[_TT_120]", 2.4, 2.4)])]}
        words = w.read_result(data, 0.09)
        self.assertEqual([x.text for x in words], ["Loops,", "tell", "C++", "it's", "done."])
        self.assertEqual([round(x.start, 2) for x in words], [0.6, 1.1, 1.3, 1.6, 1.8])
        self.assertTrue(all(x.end <= y.start for x, y in zip(words, words[1:])))

    def test_what_nobody_said_is_left_out(self):
        audio = voice([(0.5, 1.4), (1.9, 2.7)], 12)
        real = segment(" One two", 0.4, 1.4, [token(" One", 0.5, 0.9, 0.5), token(" two", 0.9, 1.4, 0.9)])
        data = {"transcription": [real, segment(" [BLANK_AUDIO]", 1.4, 1.9, [token(" [", 1.4, 1.5)]), segment(" (upbeat music)", 1.9, 2.7, [token(" (", 1.9, 2)]), segment(" Thank you.", 5, 7, [token(" Thank", 5, 6, 5.2), token(" you", 6, 7, 6), token(".", 7, 7, 7)])]}
        self.assertEqual([x.text for x in w.read_result(data, 0, audio, RATE)], ["One", "two"])

    def test_a_loop_is_stopped(self):
        again = [segment(" I see.", i, i + 0.9, [token(" I", i, i + 0.2, i), token(" see", i + 0.2, i + 0.8, i + 0.2), token(".", i + 0.8, i + 0.9)]) for i in range(20)]
        self.assertEqual(len(w.read_result({"transcription": again}, 0)), 6)

    def test_letters_spread_over_tokens(self):
        data = {"transcription": [segment(" Größe zählt", 0, 1, [token(" Gr\ufffd", 0, 0.2, 0.1), token("\ufffd\ufffde", 0.2, 0.5, 0.3), token(" z\ufffd", 0.5, 0.7, 0.6), token("hlt", 0.7, 1, 0.8)])]}
        self.assertEqual([x.text for x in w.read_result(data, 0)], ["Größe", "zählt"])


class FindingWhisper(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.name = "whisper-cli.exe" if os.name == "nt" else "whisper-cli"
        self.saved = {k: os.environ.pop(k) for k in ("CLS_WHISPER_CLI", "CLS_WHISPER_MODEL") if k in os.environ}

    def tearDown(self):
        os.environ.update(self.saved)
        self.tmp.cleanup()

    def put(self, *names):
        for n in names:
            f = self.dir / n
            f.parent.mkdir(parents=True, exist_ok=True)
            with open(f, "wb") as h:
                h.truncate(30_000_000 if n.endswith(".bin") else 10)

    def test_the_best_model_beside_the_program(self):
        self.put(f"Release/{self.name}", "models/ggml-base.en.bin", "models/ggml-large-v3-q5_0.bin", "models/for-tests-ggml-large.bin", "models/ggml-small.bin")
        program, model = w.find_whisper(str(self.dir))
        self.assertEqual((program.parent.name, model.name), ("Release", "ggml-large-v3-q5_0.bin"))
        self.assertEqual(w.model_name(model), "large-v3")
        self.assertEqual(w.find_whisper(str(program), str(self.dir / "models/ggml-small.bin"))[1].name, "ggml-small.bin")

    def test_says_what_is_missing_and_where_to_get_it(self):
        with self.assertRaisesRegex(w.WhisperMissingError, "github.com/ggml-org/whisper.cpp"):
            w.find_whisper(str(self.dir))
        self.put(self.name)
        with self.assertRaisesRegex(w.WhisperMissingError, "no model file"):
            w.find_whisper(str(self.dir))
        with self.assertRaisesRegex(w.WhisperMissingError, "does not exist"):
            w.find_whisper(str(self.dir), str(self.dir / "nope.bin"))

    def test_the_names_whisper_cpp_uses(self):
        self.assertEqual([w.ALIGNED[n] for n in ("large-v3-turbo", "large-v3", "base.en")], ["large.v3.turbo", "large.v3", "base.en"])


@unittest.skipUnless(os.environ.get("CLS_WHISPER_CLI"), "CLS_WHISPER_CLI is not set")
class RealProgram(unittest.TestCase):
    def test_silence_has_no_words(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "quiet.wav"
            with wave.open(str(f), "wb") as h:
                h.setnchannels(1), h.setsampwidth(2), h.setframerate(RATE)
                h.writeframes((voice([], 4) * 32767).astype(np.int16).tobytes())
            from cls_sidecar.asr import transcribe

            got = transcribe(f, engine="whisper")
            self.assertEqual(got["words"], [], json.dumps(got)[:300])
            self.assertTrue(got["model"].startswith("whisper.cpp "))


if __name__ == "__main__":
    unittest.main()
