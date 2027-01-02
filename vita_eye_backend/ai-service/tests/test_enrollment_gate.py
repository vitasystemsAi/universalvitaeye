"""The capture guide and the final enrollment must give the same verdict for the same photo."""
import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.services.quality import (
    ENROLL_MIN_DETECTION,
    ENROLL_MIN_FACE,
    ENROLL_MIN_QUALITY,
    POSE_TARGETS,
    assess,
    enrollment_blockers,
    pose_nudge,
)
from tests.conftest import MODELS, TEST_TOKEN, fixture_bytes

AUTH = {"X-Internal-Token": TEST_TOKEN}
PEOPLE = ("person_a_1.jpg", "person_a_2.jpg", "person_b_1.jpg")


def face_row(yaw=0.0, size=200, score=0.93):
    eye = size * 0.4
    cx = 200.0
    return np.array(
        [cx - size / 2, 40, size, size * 1.2, cx - eye / 2, 120, cx + eye / 2, 120, cx + yaw * eye, 160,
         cx - eye / 3, 200, cx + eye / 3, 200, score],
        dtype=np.float32,
    )


def textured(lap, mean=120.0):
    """A 112x112 face stand-in with roughly the requested Laplacian variance and brightness."""
    noise = cv2.GaussianBlur(np.random.default_rng(7).normal(0, 1, (112, 112)), (0, 0), 1.2)
    noise *= np.sqrt(lap / cv2.Laplacian(noise, cv2.CV_64F).var())
    gray = np.clip(np.round(mean + noise), 0, 255).astype(np.uint8)
    return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


def verdict(lap=300, mean=120.0, target=None, **row):
    q = assess(textured(lap, mean), face_row(**row), ENROLL_MIN_FACE, ENROLL_MIN_DETECTION, target)
    return q, enrollment_blockers(q, ENROLL_MIN_QUALITY)


@pytest.mark.parametrize("target,yaw", [("straight", 0.05), ("left", 0.17), ("left", 0.40), ("right", -0.17), ("right", -0.40), ("up", 0.15), ("down", -0.15)])
def test_indoor_phone_photo_passes_in_every_pose(target, yaw):
    # A soft indoor front-camera face: the old gate refused every one of these as BLURRY.
    q, blockers = verdict(lap=45, mean=75, target=target, yaw=yaw)
    assert "BLURRY" in q.issues
    assert blockers == []


def test_commanded_turn_is_not_scored_as_a_failed_frontal():
    frontal, _ = verdict(target="left", yaw=0.0)
    turned, _ = verdict(target="left", yaw=0.35)
    unlabelled, _ = verdict(yaw=0.35)
    assert turned.score == pytest.approx(frontal.score)
    assert unlabelled.score < turned.score - 0.1


@pytest.mark.parametrize("target,yaw", [("left", 0.55), ("right", -0.55), ("straight", 0.5)])
def test_profile_is_still_refused(target, yaw):
    assert "POSE_NOT_FRONTAL" in verdict(target=target, yaw=yaw)[1]


def test_severe_problems_are_refused_with_their_reason():
    assert verdict(lap=8)[1] == ["BLURRY"]
    assert "TOO_DARK" in verdict(mean=20)[1]
    assert "TOO_BRIGHT" in verdict(mean=245)[1]
    assert verdict(size=70)[1] == ["FACE_TOO_SMALL"]
    assert verdict(score=0.7)[1] == ["LOW_DETECTION_CONFIDENCE"]


def test_several_soft_problems_together_are_refused():
    q, blockers = verdict(lap=25, mean=33, yaw=0.3)
    assert q.score < ENROLL_MIN_QUALITY
    assert set(blockers) == {"BLURRY", "TOO_DARK"}


def test_guide_never_matches_while_a_blocker_is_open():
    for code in ("LOW_QUALITY_SCORE", "POSE_NOT_FRONTAL", "BLURRY"):
        matched, nudge = pose_nudge("straight", 0.0, 0.0, 0.0, [code])
        assert not matched and nudge


@pytest.fixture(scope="module")
def client():
    if not (MODELS / "face_recognition_sface_2021dec.onnx").exists():
        pytest.skip("models not downloaded")
    from app.main import app

    with TestClient(app) as c:
        yield c


def jpeg(img):
    return cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()


def load(name):
    return cv2.imdecode(np.frombuffer(fixture_bytes(name), np.uint8), cv2.IMREAD_COLOR)


def guide(client, data, target, **form):
    r = client.post("/v1/enroll/pose", headers=AUTH, files={"image": ("x.jpg", data, "image/jpeg")}, data={"target": target, **form})
    assert r.status_code == 200, r.text
    return r.json()


def embed(client, data, target):
    return client.post("/v1/enroll/embed", headers=AUTH, files={"image": ("x.jpg", data, "image/jpeg")}, data={"target": target})


@pytest.mark.parametrize("name", PEOPLE)
def test_guide_and_enrollment_agree(client, name):
    img = load(name)
    variants = [img, cv2.resize(img, None, fx=0.45, fy=0.45, interpolation=cv2.INTER_AREA)]
    variants += [cv2.GaussianBlur(img, (0, 0), s) for s in (1.5, 3, 6)]
    variants += [np.clip(img * g, 0, 255).astype(np.uint8) for g in (0.15, 0.3, 1.6)]
    seen = set()
    for i, variant in enumerate(variants):
        data = jpeg(variant)
        target = POSE_TARGETS[i % len(POSE_TARGETS)]
        issues = guide(client, data, target)["issues"]
        r = embed(client, data, target)
        seen.add(r.status_code)
        assert (r.status_code == 200) == (issues == [])
        if issues:
            detail = r.json()["detail"]
            assert detail["reasons"] == issues and detail["message"]
    assert seen == {200, 422}


def test_dim_indoor_photo_enrolls(client):
    # Darkened to a mean near 40 with mild blur. The old gate refused it as TOO_DARK.
    img = np.clip(cv2.GaussianBlur(load("person_a_2.jpg"), (0, 0), 1) * 0.35, 0, 255).astype(np.uint8)
    assert embed(client, jpeg(img), "straight").status_code == 200


def test_downscaled_guide_frame_is_judged_in_photo_pixels(client):
    img = load("person_a_1.jpg")
    small = jpeg(cv2.resize(img, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    assert "FACE_TOO_SMALL" in guide(client, small, "straight")["issues"]
    assert "FACE_TOO_SMALL" not in guide(client, small, "straight", sourceWidth=str(img.shape[1]))["issues"]


def test_two_people_and_unknown_pose_are_refused(client):
    a, b = load("person_a_2.jpg"), load("person_b_1.jpg")
    b = cv2.resize(b, (int(b.shape[1] * a.shape[0] / b.shape[0]), a.shape[0]))
    r = embed(client, jpeg(np.hstack([a, b])), "straight")
    assert r.status_code == 422 and r.json()["detail"]["reasons"] == ["MULTIPLE_FACES"]
    assert embed(client, jpeg(a), "sideways").status_code == 400


def close_up(name, engine, width=1080):
    """The face cropped to fill the guide and saved at phone resolution."""
    img = load(name)
    x, y, w, h = engine.detect(img)[0].bbox
    crop = img[max(0, y - int(0.12 * h)):y + int(1.1 * h), max(0, x - int(0.1 * w)):x + int(1.1 * w)]
    return cv2.resize(crop, (width, int(width * crop.shape[0] / crop.shape[1])), interpolation=cv2.INTER_CUBIC)


@pytest.mark.parametrize("name", PEOPLE)
def test_face_filling_the_guide_enrolls(client, engine, name):
    # At full size the detector scored these 0.60-0.69 and the clear photo was refused.
    img = close_up(name, engine)
    r = embed(client, jpeg(img), "straight")
    assert r.status_code == 200, r.text
    assert r.json()["quality"]["detectionScore"] >= 0.9
    small = cv2.resize(img, None, fx=0.45, fy=0.45, interpolation=cv2.INTER_AREA)
    assert guide(client, jpeg(small), "straight", sourceWidth=str(img.shape[1]))["matched"]


def test_close_up_still_tells_people_apart(client, engine):
    a1, a2, b = (np.array(embed(client, jpeg(close_up(n, engine)), "straight").json()["embedding"]) for n in PEOPLE)
    assert a1 @ a2 > 0.7
    assert max(a1 @ b, a2 @ b) < 0.28


def test_plant_pot_does_not_enroll(client):
    assert embed(client, fixture_bytes("plant_pot.png"), "straight").status_code == 422
