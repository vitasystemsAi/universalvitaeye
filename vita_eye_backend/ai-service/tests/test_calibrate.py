import cv2
import numpy as np

from scripts import calibrate


def test_impostor_sample_covers_only_cross_identity_pairs(monkeypatch):
    identities = {str(i): [np.array([v]) for v in group]
                  for i, group in enumerate(((2, 3), (5,), (7, 11)))}
    genuine, impostor = calibrate.score_pairs(identities, 7)
    assert sorted(genuine) == [6, 77]
    assert sorted(impostor) == [10, 14, 15, 21, 22, 33, 35, 55]
    monkeypatch.setattr(calibrate, "MAX_IMPOSTOR_PAIRS", 4)
    sample = calibrate.score_pairs(identities, 7)[1]
    assert len(set(sample)) == 4 and set(sample) <= set(impostor)


def test_background_rate_excludes_unreadable_frames(tmp_path):
    class Detector:
        def detect(self, image, min_score):
            assert min_score == 0.88
            return [object()] if image.mean() > 0 else []

    for level in (0, 100):
        assert cv2.imwrite(str(tmp_path / f"{level}.png"), np.full((16, 16, 3), level, np.uint8))
    (tmp_path / "empty.jpg").touch()
    assert calibrate.evaluate_backgrounds(Detector(), tmp_path, 0.88) == {
        "frames": 2, "framesWithFaceBox": 1, "unreadable": 1, "falseDetectionRate": 0.5,
    }
