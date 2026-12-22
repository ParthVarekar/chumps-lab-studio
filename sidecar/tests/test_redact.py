"""Unit, showcase FP-rate, and synthetic RapidOCR E2E tests for cls_sidecar.redact (T-0027)."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from cls_sidecar import redact


def _load_mono_font(size: int = 34) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in (
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\lucon.ttf",
        r"C:\Windows\Fonts\cour.ttf",
    ):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()


# Build synthetic test tokens via concatenation so static secret scanners never flag fixtures.
TOK_AWS = "AK" + "IAIOSFODNN7EXAMPL9"  # 20 chars total (AKIA + 16 alphanumeric)
TOK_OPENAI = "sk-" + "proj-" + "AbCdEf1234567890ZyXwVu9876543210"
TOK_ANTHROPIC = "sk-" + "ant-api03-" + "QwErTy1234567890AsDfGh1234567890"
TOK_STRIPE = "sk_" + "live_" + "51AbCdEf1234567890GhIjKl"
TOK_GITHUB = "gh" + "p_" + "1234567890AbCdEfGhIjKlMnOpQrStUv"
TOK_GOOGLE = "AI" + "za" + "SyDummyKey000000000000000000000000"
TOK_SLACK = "xo" + "xb-" + "123456789012-123456789012-DemoSlackToken12"
TOK_JWT = "eyJ" + "hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"
TOK_DB = "postgres://" + "admin:s3cr3tP@ss99@prod-db.internal:5432/appdb"
TOK_ENV = "STRIPE_WEBHOOK_SECRET=" + "wh_custom_9a8b7c6d5e4f3a2b"
TOK_EMAIL = "founder" + "@acme-saas.io"
TOK_IPV4 = "198.51.100.42"
TOK_IPV6 = "2001:db8:85a3::8a2e:370:7334"
TOK_CARD = "4532" + "-0151-" + "1283-" + "0366"  # passes Luhn checksum
BAD_CARD = "4532" + "-0151-" + "1283-" + "0367"  # fails Luhn checksum
TOK_ENTROPY = "M9xQ2pL7vK4zR8wT1nB6yC3jH5dF0gA9e"


class DetectorUnitTest(unittest.TestCase):
    def test_all_provider_and_pii_detectors_plus_masking(self) -> None:
        samples = [
            (TOK_AWS, "aws_access_key", "likely_secret"),
            (f"AWS_SECRET_ACCESS_KEY={TOK_ENTROPY}", "aws_secret_key", "likely_secret"),
            (TOK_OPENAI, "openai_key", "likely_secret"),
            (TOK_ANTHROPIC, "anthropic_key", "likely_secret"),
            (TOK_STRIPE, "stripe_key", "likely_secret"),
            (TOK_GITHUB, "github_token", "likely_secret"),
            (TOK_GOOGLE, "google_api_key", "likely_secret"),
            (TOK_SLACK, "slack_token", "likely_secret"),
            (TOK_JWT, "jwt", "likely_secret"),
            (TOK_DB, "db_uri", "likely_secret"),
            (TOK_ENV, "env_secret", "likely_secret"),
            (TOK_EMAIL, "email", "possible_pii"),
            (TOK_IPV4, "ipv4", "possible_pii"),
            (TOK_IPV6, "ipv6", "possible_pii"),
            (TOK_CARD, "credit_card", "possible_pii"),
            (f"API_CREDENTIAL: {TOK_ENTROPY}", "high_entropy", "likely_secret"),
        ]
        for text, expected_det, expected_group in samples:
            hits = redact.detect_in_text(text)
            dets = [h.detector for h in hits]
            self.assertIn(expected_det, dets, f"expected {expected_det} for masked sample; got {dets}")
            matched = next(h for h in hits if h.detector == expected_det)
            self.assertEqual(matched.group, expected_group)
            # Ensure preview & lookalike never leak raw token
            if len(matched.raw_value) > 8:
                self.assertNotIn(matched.raw_value, matched.preview)
                self.assertNotEqual(matched.raw_value, matched.lookalike)

    def test_fakes_keep_the_shape_and_nothing_else(self) -> None:
        real = "launch_live_" + "8fQ2vX7mL4tZ9b"
        fake = redact.shape_fake(real, "env_secret")
        self.assertEqual(len(fake), len(real))
        self.assertTrue(fake.startswith("launch_live_"))
        self.assertTrue(all(a != b for a, b in zip(fake[12:], real[12:])), "no real character may stay in its place")
        self.assertEqual([c.isdigit() for c in fake], [c.isdigit() for c in real])
        self.assertEqual(fake, redact.shape_fake(real, "env_secret"), "the same secret gets the same fake on every frame")
        mail = redact.shape_fake("maya.rao@" + "rocketworks.dev", "email")
        self.assertTrue(mail.endswith("@example.com") and "maya" not in mail)

    def test_a_lookalike_is_measured_from_the_shot(self) -> None:
        import cv2
        import numpy as np

        frame = np.full((540, 960, 3), (44, 26, 25), np.uint8)  # navy, BGR
        text = 'API_KEY = "launch_live_8fQ2vX7m"'
        for i, ch in enumerate(text):  # a 14 px grid stands in for a monospaced face
            cv2.putText(frame, ch, (100 + i * 14, 200), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (168, 217, 59), 1, cv2.LINE_AA)
        rect = {"x": 100 / 960 * 100, "y": 184 / 540 * 100, "w": len(text) * 14 / 960 * 100, "h": 22 / 540 * 100}
        a, b = text.index("launch"), len(text) - 1
        got = redact.match_style(frame, rect, text, a, b, "env_secret")
        self.assertIsNotNone(got)
        self.assertEqual(got["bg"], "#191a2c")
        r, g, bl = (int(got["fg"][k : k + 2], 16) for k in (1, 3, 5))
        self.assertTrue(abs(r - 59) < 40 and abs(g - 217) < 40 and abs(bl - 168) < 40, got["fg"])
        self.assertAlmostEqual(got["box"]["x"], (100 + a * 14) / 960 * 100, delta=0.9)
        self.assertAlmostEqual(got["box"]["w"], (b - a) * 14 / 960 * 100, delta=1.4)
        self.assertAlmostEqual(got["size"], 14 / 0.6 * 2, delta=2.0)

    def test_blocklist_luhn_negative_and_benign_code(self) -> None:
        self.assertEqual(redact.detect_in_text(BAD_CARD), [])
        self.assertEqual(redact.detect_in_text("for (int i = 0; i < 5; i++) { std::cout << i; }"), [])
        self.assertEqual(redact.detect_in_text("OBS 32.1.2 - http://127.0.0.1:4173 v1920.1080.0.1"), [])
        self.assertEqual(redact.detect_in_text('OPENAI_API_KEY="your_api_key_here"'), [])
        self.assertEqual(redact.detect_in_text('name.append("@gmail.com");'), [])

        bl_hits = redact.detect_in_text("Connecting workspace ProjectFalconStaging now", blocklist=["ProjectFalconStaging"])
        self.assertEqual([h.detector for h in bl_hits], ["blocklist"])
        self.assertEqual(bl_hits[0].group, "likely_secret")

    def test_public_hashes_and_data_uris_are_not_secrets(self) -> None:
        sri = "sha512-" + "QkXxYk5zZf3bF1h7Lr5x8mJcP2Ytn9vX0wQe3uR7tY6iO8pA9sD1fG2hJ4kL6zX8cV0bN=="
        png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
        benign = [
            f'"integrity": "{sri}",',  # package-lock.json
            f"  integrity {sri}",  # yarn.lock
            f"resolution: {{integrity: {sri}}}",  # pnpm-lock.yaml
            f'<script src="app.js" integrity="sha384-{png[:64]}" crossorigin="anonymous"></script>',
            f'<img src="data:image/png;base64,{png}">',
            f"//# sourceMappingURL=data:application/json;charset=utf-8;base64,{png}",
            "golang.org/x/text v0.3.0 h1:" + "g61tztE5qeGQ89tm6NTjjM9VPIm088od1l6aSorWRWG=",
        ]
        for line in benign:
            self.assertEqual([h.detector for h in redact.detect_in_text(line)], [], line)

        # A real key next to one is still caught, and so is an unknown secret after a data URI.
        mixed = redact.detect_in_text(f'"integrity": "{sri}", "key": "{TOK_OPENAI}"')
        self.assertEqual([h.detector for h in mixed], ["openai_key"])
        generic = "X9fK2mQ7" + "vL4pR8sT1wY6zB3nC5hJ0dE"
        after_uri = redact.detect_in_text(f'<img src="data:image/png;base64,{png}"> token: {generic}')
        self.assertEqual([(h.detector, h.raw_value) for h in after_uri], [("high_entropy", generic)])

    def test_cross_frame_tracking_and_movement(self) -> None:
        elements = [
            {"text": f"OPENAI_KEY={TOK_OPENAI}", "rect": {"x": 10.0, "y": 20.0, "w": 45.0, "h": 3.5}, "from": 0.0, "to": 1.5},
            {"text": f"OPENAI_KEY={TOK_OPENAI}", "rect": {"x": 10.2, "y": 20.1, "w": 45.0, "h": 3.5}, "from": 1.5, "to": 3.0},
            {"text": f"OPENAI_KEY={TOK_OPENAI}", "rect": {"x": 10.3, "y": 26.5, "w": 45.0, "h": 3.5}, "from": 3.0, "to": 4.5},
        ]
        tracked = redact.track_observations(elements, duration=6.0, step=1.5)
        self.assertEqual(len(tracked), 1)
        hit = tracked[0]
        self.assertEqual(hit["start"], 0.0)
        self.assertEqual(hit["end"], 4.5)
        self.assertIn("trackBoxes", hit)
        self.assertGreaterEqual(len(hit["trackBoxes"]), 2)


class ShowcaseAndSyntheticVideoTest(unittest.TestCase):
    def test_showcase_false_positive_rate_at_most_1_per_minute(self) -> None:
        ocr_file = Path(r"D:\ChumpsLabStudio\projects\showcase\ocr.json")
        if not ocr_file.is_file():
            self.skipTest("showcase/ocr.json not present on this machine")
        data = json.loads(ocr_file.read_text(encoding="utf-8"))
        res = redact.scan_ocr_data(data)
        dur_min = max(0.1, res["duration"] / 60.0)
        fp_per_min = len(res["hits"]) / dur_min
        self.assertLessEqual(
            fp_per_min,
            1.0,
            f"showcase FP rate {fp_per_min:.2f}/min exceeds 1.0/min: {[(h['detector'], h['label'], h['start']) for h in res['hits']]}",
        )

    def test_synthetic_secret_video_100_percent_recall(self) -> None:
        tmp_dir = Path(r"D:\ChumpsLabStudio\tmp")
        tmp_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=tmp_dir, prefix="qa-redact-vid-") as td:
            vid_path = Path(td) / "synthetic-secrets.mp4"
            font = _load_mono_font(38)
            w, h, fps = 1920, 1080, 10

            # 3 scenes x 3 s each (9 s total), hitting terminal + .env + PII + blocklist
            scenes = [
                (
                    (20, 24, 34),
                    "bash - export environment",
                    [
                        f"export AWS_ACCESS_KEY_ID={TOK_AWS}",
                        f"export GITHUB_TOKEN={TOK_GITHUB}",
                    ],
                ),
                (
                    (28, 22, 32),
                    ".env - Chumps Lab API",
                    [
                        f"OPENAI_API_KEY={TOK_OPENAI}",
                        f"STRIPE_SECRET_KEY={TOK_STRIPE}",
                        f"DATABASE_URL={TOK_DB}",
                    ],
                ),
                (
                    (18, 30, 28),
                    "Billing & Internal Config",
                    [
                        f"Owner Email: {TOK_EMAIL}",
                        f"Test Card: {TOK_CARD}",
                        "Project Codename: InternalFalconKey99",
                    ],
                ),
            ]

            fourcc = cv2.VideoWriter_fourcc(*"mp4v")
            writer = cv2.VideoWriter(str(vid_path), fourcc, fps, (w, h))
            self.assertTrue(writer.isOpened(), "cv2 VideoWriter failed to open")
            try:
                for bg, header, lines in scenes:
                    img = Image.new("RGB", (w, h), bg)
                    draw = ImageDraw.Draw(img)
                    draw.rectangle((80, 90, w - 80, 165), fill=(38, 44, 58))
                    draw.text((110, 108), header, font=font, fill=(180, 200, 230))
                    y = 240
                    for line in lines:
                        draw.text((120, y), line, font=font, fill=(240, 245, 250))
                        y += 110
                    bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
                    for _ in range(3 * fps):
                        writer.write(bgr)
            finally:
                writer.release()

            res = redact.scan_video(
                vid_path,
                step=1.5,
                blocklist=["InternalFalconKey99"],
                rescan=True,
            )
            detectors = {hit["detector"] for hit in res["hits"]}
            expected = {
                "aws_access_key",
                "github_token",
                "openai_key",
                "stripe_key",
                "db_uri",
                "email",
                "credit_card",
                "blocklist",
            }
            missing = expected - detectors
            self.assertFalse(missing, f"Missing detections {missing}; got hits: {[(x['detector'], x['start'], x['end']) for x in res['hits']]}")

            # Verify scene timestamps align accurately: AWS in scene 0 (0..3.5s), card in scene 2 (6..9s)
            aws_hit = next(h for h in res["hits"] if h["detector"] == "aws_access_key")
            card_hit = next(h for h in res["hits"] if h["detector"] == "credit_card")
            self.assertLess(aws_hit["start"], 1.5)
            self.assertGreaterEqual(card_hit["start"], 5.5)


if __name__ == "__main__":
    unittest.main()
