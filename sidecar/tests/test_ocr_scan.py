"""Reading the screen of a recording: only what changed is read again, and nothing gets lost by that.

    .venv/Scripts/python.exe -m unittest tests.test_ocr_scan        (needs the models of RapidOCR)
"""

import os
import tempfile
import unittest
from pathlib import Path

os.environ["CLS_FORCE_CPU"] = "1"

import cv2  # noqa: E402
import numpy as np  # noqa: E402

from cls_sidecar import ocr  # noqa: E402

W, H, FPS = 1280, 720, 10
PAGE = ["Loops in C++ explained", "First we need a counter", "while it is below ten", "print the counter", "and add one to it", "Then the loop ends"]


def picture(lines, top=150, bar="address bar example.com", pointer=None):
    img = np.full((H, W, 3), 250, np.uint8)
    cv2.rectangle(img, (0, 0), (W, 60), (225, 225, 225), -1)
    cv2.putText(img, bar, (40, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (30, 30, 30), 2, cv2.LINE_AA)
    for i, t in enumerate(lines):
        y = top + i * 80
        if y > 90:
            cv2.putText(img, t, (120, y), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (20, 20, 20), 2, cv2.LINE_AA)
    if pointer:
        cv2.fillConvexPoly(img, np.array([pointer, (pointer[0] + 14, pointer[1] + 14), (pointer[0], pointer[1] + 20)]), (0, 0, 0))
    return img


def bare(s):
    return "".join(c for c in s.lower() if c.isalnum())


@unittest.skipUnless(ocr.find_local_ocr_models(), "the models of RapidOCR are not here")
class Scan(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        file = Path(cls.tmp.name) / "screen ü.mp4"
        out = cv2.VideoWriter(str(file), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
        other = [*PAGE[:3], "print something else", *PAGE[4:]]
        for n in range(12 * FPS):
            t = n / FPS
            if t < 4:  # a page, the mouse wanders
                img = picture(PAGE, pointer=(200 + n * 12, 600))
            elif t < 7:  # one line changes
                img = picture(other, pointer=(680, 600))
            elif t < 8:  # it scrolls
                img = picture(other, top=150 - int((t - 7) * 260), pointer=(680, 600))
            else:
                img = picture(other, top=-110, pointer=(680, 600))
            out.write(img)
        out.release()
        cls.got = ocr.scan(file, 0.5)
        cls.whole = ocr.scan(file, 0.5, everything=True)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def when(self, text, got=None):
        return [(e["from"], e["to"]) for e in (got or self.got)["elements"] if bare(e["text"]) == bare(text)]

    def test_far_less_is_read(self):
        self.assertEqual(self.got["samples"], 24)
        self.assertEqual(self.whole["read_whole"], 24)
        self.assertLessEqual(self.got["read_whole"], 3)
        self.assertLess(self.got["read_area"], 7)

    def test_a_line_that_changes(self):
        self.assertEqual(self.when("print the counter"), [(0.0, 4.0)])
        a, b = self.when("print something else")[0]
        self.assertEqual(a, 4.0)
        self.assertGreaterEqual(b, 7.0)

    def test_what_stays_is_one_text_all_along(self):
        self.assertEqual(self.when("address bar example.com"), [(0.0, 12.0)], "through the change and the scrolling")
        self.assertEqual(self.when("while it is below ten")[0][0], 0.0)

    def test_after_scrolling_it_is_read_at_its_new_place(self):
        last = [e for e in self.got["elements"] if bare(e["text"]) == bare("Then the loop ends")]
        self.assertAlmostEqual(last[-1]["rect"]["y"] / 100 * H, -110 + 5 * 80 - 26, delta=14)
        self.assertEqual(last[-1]["to"], 12.0)
        self.assertFalse([e for e in self.got["elements"] if bare(e["text"]) == bare(PAGE[0]) and e["to"] > 9], "what scrolled away is gone")

    def test_the_same_as_reading_everything(self):
        for text in [*PAGE[1:3], *PAGE[4:], "print something else"]:
            a, b = self.when(text), self.when(text, self.whole)
            self.assertAlmostEqual(sum(y - x for x, y in a), sum(y - x for x, y in b), delta=1.6, msg=text)


if __name__ == "__main__":
    unittest.main()
