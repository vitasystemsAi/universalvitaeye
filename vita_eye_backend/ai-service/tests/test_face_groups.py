import numpy as np

from app.pipelines import face_groups
from app.pipelines.face_groups import KEEP_SEC, MAX_SAMPLES, FaceGroups


def unit(seed: int) -> np.ndarray:
    v = np.random.default_rng(seed).normal(size=128).astype(np.float32)
    return v / np.linalg.norm(v)


def near(face: np.ndarray, similarity: float, seed: int) -> np.ndarray:
    """A unit vector with exactly this cosine similarity to ``face``."""
    other = unit(seed)
    other = other - (other @ face) * face
    other /= np.linalg.norm(other)
    return similarity * face + (1 - similarity**2) ** 0.5 * other


def test_same_person_keeps_one_key_and_others_get_their_own():
    g = FaceGroups()
    a, b = unit(1), unit(2)
    key = g.key_for("o", a, 0.0)
    assert g.key_for("o", near(a, 0.7, 9), 10.0) == key
    assert g.key_for("o", b, 20.0) != key


def test_a_merely_similar_face_is_not_merged():
    g = FaceGroups()
    a = unit(1)
    assert g.key_for("o", near(a, 0.45, 9), 1.0) != g.key_for("o", a, 0.0)


def test_somebody_with_two_groups_does_not_get_a_third():
    g = FaceGroups()
    a = unit(1)
    b = near(a, 0.45, 5)  # a poor first look at the same person
    keys = {g.key_for("o", a, 0.0), g.key_for("o", b, 1.0)}
    assert len(keys) == 2
    assert g.key_for("o", a + b, 2.0) in keys


def test_organizations_never_share():
    g = FaceGroups()
    assert g.key_for("o1", unit(1), 0.0) != g.key_for("o2", unit(1), 0.0)


def test_forgotten_after_a_day_since_the_last_sighting():
    g = FaceGroups()
    a = unit(1)
    key = g.key_for("o", a, 0.0)
    assert g.key_for("o", a, KEEP_SEC - 1) == key
    assert g.key_for("o", a, 2 * KEEP_SEC - 2) == key
    assert g.key_for("o", a, 4 * KEEP_SEC) != key


def test_memory_is_bounded(monkeypatch):
    monkeypatch.setattr(face_groups, "MAX_GROUPS", 5)
    g = FaceGroups()
    for i in range(20):
        g.key_for("o", unit(i), float(i))
    assert len(g._orgs["o"]) == 5


def test_a_group_stops_moving():
    g = FaceGroups()
    a = unit(1)
    key = g.key_for("o", a, 0.0)
    for i in range(MAX_SAMPLES * 2):
        assert g.key_for("o", near(a, 0.8, 100 + i), float(i)) == key
    group = g._orgs["o"][key]
    assert group.samples == MAX_SAMPLES and float(group.face @ a) > 0.9


def test_no_usable_face_has_no_key():
    g = FaceGroups()
    assert g.key_for("o", None) is None
    assert g.key_for("o", np.zeros(128, np.float32)) is None
