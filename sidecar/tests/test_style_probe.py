"""The style probe on clips whose cuts, zooms, captions and sound are known."""

import subprocess
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from cls_sidecar import style_probe as sp

W, H, FPS = 640, 360, 30


def picture(seed: int) -> np.ndarray:
    """A busy still with a clear texture, different for every seed."""
    rng = np.random.default_rng(seed)
    img = np.full((H, W, 3), rng.integers(20, 235, 3), np.uint8)
    for _ in range(90):
        x, y, w, h = rng.integers(0, W), rng.integers(0, H), rng.integers(12, 90), rng.integers(10, 60)
        cv2.rectangle(img, (int(x), int(y)), (int(x + w), int(y + h)), tuple(int(c) for c in rng.integers(0, 255, 3)), -1)
    return img


def write(path, frames, audio: np.ndarray | None = None, rate: int = 48000):
    wav = path.with_suffix(".f32")
    extra = []
    if audio is not None:
        wav.write_bytes(audio.astype(np.float32).tobytes())
        extra = ["-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", str(wav)]
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", *extra,
                          "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20", "-pix_fmt", "yuv420p", *(["-c:a", "aac", "-shortest"] if extra else []), str(path)], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(f.tobytes())
    p.stdin.close()
    assert p.wait() == 0
    return path


def voice(seconds: float, rate: int = 48000, seed: int = 3) -> np.ndarray:
    """Noise shaped like speech: low, in syllables, with an s now and then, in phrases of two seconds with a pause of 0.8."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * rate)) / rate
    noise, soft = rng.normal(size=len(t)), np.ones(24) / 24
    low = np.convolve(np.convolve(noise, soft, "same"), soft, "same")
    hiss = noise * 0.02 * (np.sin(2 * np.pi * 0.61 * t) > 0.93)
    return (low * (0.5 + 0.5 * np.sin(2 * np.pi * 4.5 * t) ** 2) + hiss) * (t % 2.8 < 2.0) * 0.6


def box(text: str, y: float, h: float = 4.0, x: float | None = None) -> dict:
    w = len(text) * 1.6
    return {"text": text, "rect": {"x": 50 - w / 2 if x is None else x, "y": y, "w": w, "h": h}}


LINES = ["so this is where it gets interesting", "and nobody told me", "the second one is much faster", "you can see it here", "it took three weeks", "but why would anybody do that",
         "let me show you", "that is the whole trick", "we start with a list", "then we sort it", "and we are done", "one more thing before you go"]


class StyleProbe(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.at = Path(self.folder.name)

    def test_counts_cuts(self):
        stills = [picture(i) for i in range(20)]
        for every in (2.0, 5.0):
            with self.subTest(every=every):
                clip = write(self.at / f"cuts-{every}.mp4", (stills[int(f / FPS // every)] for f in range(FPS * 40)))
                r, true = sp.measure(clip, text=False), (40 / every - 1) / 40 * 60
                self.assertAlmostEqual(r["changes"]["perMin"], true, delta=1.6)
                self.assertAlmostEqual(r["changes"]["cutsPerMin"], true, delta=1.6)
                self.assertAlmostEqual(r["changes"]["typical"], every, delta=0.2)
                self.assertLessEqual(r["zooms"]["perMin"], 1.5)
                self.assertIsNone(r["sound"])

    def test_counts_soft_changes(self):
        """Pictures that slide over each other in half a second: no cut, but something new all the same."""
        stills = [picture(60 + i) for i in range(12)]

        def frame(f: int) -> np.ndarray:
            n, q = int(f / FPS // 4), min(1.0, (f / FPS % 4) / 0.6)
            q = q * q * (3 - 2 * q)
            if n == 0:
                return stills[0]
            x = int(round(W * (1 - q)))
            out = stills[n - 1].copy()
            if x < W:
                out[:, x:] = stills[n][:, :W - x]
            return out
        r = sp.measure(write(self.at / "soft.mp4", (frame(f) for f in range(FPS * 44))), text=False)["changes"]
        self.assertAlmostEqual(r["perMin"], 10 / 44 * 60, delta=2.2)

    def test_finds_zooms(self):
        big = [cv2.resize(picture(40 + i), (W * 2, H * 2), interpolation=cv2.INTER_CUBIC) for i in range(8)]
        for seconds, scale in ((0.4, 1.4), (0.8, 1.5)):
            def frame(f: int, seconds=seconds, scale=scale) -> np.ndarray:
                t = f / FPS
                q = min(1.0, max(0.0, (t % 5 - 1.5) / seconds))
                k = 1 + (scale - 1) * (q * q * (3 - 2 * q))
                w, h = W * 2 / k, H * 2 / k
                m = np.float32([[W / w, 0, -(W * 2 - w) / 2 * W / w], [0, H / h, -(H * 2 - h) / 2 * H / h]])
                return cv2.warpAffine(big[int(t // 5)], m, (W, H), flags=cv2.INTER_AREA)
            with self.subTest(seconds=seconds):
                r = sp.measure(write(self.at / f"zoom-{seconds}.mp4", (frame(f) for f in range(FPS * 40))), text=False)["zooms"]
                self.assertTrue(9 <= r["perMin"] <= 14, r)
                self.assertAlmostEqual(r["seconds"], seconds, delta=0.2)
                self.assertAlmostEqual(r["scale"], scale, delta=0.16)

    def test_a_still_picture_has_no_style_of_its_own(self):
        still = picture(9)
        r = sp.measure(write(self.at / "still.mp4", (still for _ in range(FPS * 20))), text=False)
        self.assertEqual((r["changes"]["perMin"], r["zooms"]["perMin"]), (0, 0))
        self.assertGreaterEqual(r["changes"]["longest"], 19)

    def test_captions_are_centred_lines_that_change(self):
        code = [box("def main():", 30, 3, 8), box("    return total + 1", 34, 3, 12)]
        c = sp.captions([[box(t, 86), *code] for t in LINES])
        self.assertEqual((c["mode"], c["position"], c["upper"]), ("line", "bottom", False))
        self.assertTrue(3 <= c["words"] <= 7)
        big = sp.captions([[box(t, 48, 9)] for t in ["NOBODY KNOWS", "THREE WEEKS", "LOOK AT THIS", "FASTER", "WAIT", "SO MUCH", "ONE MORE", "THE TRICK", "DONE", "GO ON", "RUN IT", "AGAIN"]])
        self.assertEqual((big["mode"], big["position"], big["upper"]), ("pop", "middle", True))

    def test_captions_over_a_page_full_of_text(self):
        """The page has a column of lines, some at the height of the captions, and some in the middle by chance."""
        rng = np.random.default_rng(2)
        page = lambda: [box("word " * int(rng.integers(3, 11)), float(rng.uniform(8, 96)), float(rng.uniform(1.8, 3.2)), float(rng.choice([4.0, 23.6, 78.0]))) for _ in range(24)]  # noqa: E731
        c = sp.captions([[*page(), *([box(t, 84, 4.4)] if i % 4 else [])] for i, t in enumerate(LINES * 2)])
        self.assertEqual((c["mode"], c["position"]), ("line", "bottom"), c)
        self.assertEqual(sp.captions([page() for _ in range(24)])["mode"], "none")

    def test_finds_the_colour_of_cards(self):
        shots = [picture(i) for i in range(20)] + [np.full((H, W, 3), c, np.uint8) for c in [(255, 178, 36)] * 3 + [(20, 17, 12)] * 2] + [np.full((H, W, 3), (30, 30, 46), np.uint8)] * 30
        got = sp.cards([cv2.resize(f, (64, 36)) for f in shots])
        self.assertEqual([c["hex"] for c in got], ["#ffb224", "#14110c"], "the editor's own ground is left out")

    def test_screen_text_is_not_a_caption(self):
        # Lines of a program: they change, but they begin at the left. A menu: in the middle, but always the same.
        typed = [[box(t, 60, 3, 14), box("File Edit View Window Help", 2, 3)] for t in LINES]
        self.assertEqual(sp.captions(typed)["mode"], "none")
        self.assertEqual(sp.captions([[] for _ in range(12)])["mode"], "none")

    def test_sound(self):
        rate, seconds = 48000, 40
        t = np.arange(seconds * rate) / rate
        stills = [picture(i) for i in range(20)]
        frames = [stills[int(f / FPS // 2)] for f in range(FPS * seconds)]
        talk = voice(seconds)
        pad = sum(np.sin(2 * np.pi * f * t) for f in (146.8, 220.0, 261.6, 329.6)) / 4

        def level(x: np.ndarray) -> float:
            return float(np.sqrt((x[np.abs(x) > 0] ** 2).mean()))
        music = pad * level(talk) * 10 ** (-22 / 20) / level(pad)
        clicks, rng = np.zeros_like(t), np.random.default_rng(5)
        for k in range(1, 20):
            i = int(k * 2 * rate)
            clicks[i:i + 2400] += np.diff(rng.normal(size=2401)) * np.exp(-np.arange(2400) / 500) * 0.12
        plain = sp.measure(write(self.at / "a.mp4", frames, talk + rng.normal(size=len(t)) * 1e-4), text=False)["sound"]
        full = sp.measure(write(self.at / "b.mp4", frames, talk + music + clicks), text=False)["sound"]
        self.assertEqual((plain["music"], full["music"]), (False, True), (plain, full))
        self.assertTrue(-29 <= full["musicDb"] <= -16, full)
        self.assertGreaterEqual(full["onChange"], 0.6)
        self.assertLessEqual(plain["onChange"], 0.3)
        self.assertTrue(-40 < full["lufs"] < -5)

    def test_parts_of_a_long_video(self):
        self.assertEqual(sp.windows(100, 240), [(0.0, 100)])
        parts = sp.windows(1800, 420)
        self.assertEqual(parts[0], (0.0, 60.0))
        self.assertLessEqual(abs(sum(d for _, d in parts) - 420), 40)
        self.assertTrue(all(a + d <= b for (a, d), (b, _) in zip(parts, parts[1:])) and sum(parts[-1]) <= 1800)

    def test_refuses_what_is_no_video(self):
        f = self.at / "x.mp4"
        f.write_text("not a video")
        self.assertRaises(ValueError, sp.measure, f)
        wav = self.at / "only-sound.wav"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=d=2", str(wav)], check=True)
        self.assertRaises(ValueError, sp.measure, wav)


if __name__ == "__main__":
    unittest.main()
