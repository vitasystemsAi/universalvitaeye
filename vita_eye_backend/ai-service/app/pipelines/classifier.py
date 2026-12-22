"""Single-observation classification against the enrolled gallery."""
from __future__ import annotations

import math
from typing import Optional

from app.models.schemas import Policy


def required_margin(policy: Policy, person_count: int) -> float:
    """Lead the best person must have over the next person.

    The configured margin is the floor. It widens with gallery size so a lookalike is not
    named once thousands of people are enrolled: +0 at 10 people, about +0.06 at 10,000.
    """
    # Mild growth only: PG / hostel galleries of ~100 peers must not push the margin so high
    # that every genuine door match collapses to Uncertain.
    extra = 0.012 * math.log10(max(int(person_count), 10) / 10.0)
    return max(policy.match_margin, min(0.16, policy.match_margin + extra))


def classify(
    quality_ok: bool,
    best_similarity: Optional[float],
    second_similarity: Optional[float],
    policy: Policy,
    person_count: int = 1,
) -> str:
    """Classify one face observation.

    * LOW_QUALITY - unusable face; never counted as unknown.
    * KNOWN       - similarity >= known threshold AND clearly better than any other person (margin).
    * UNKNOWN     - similarity below the unknown threshold (or empty gallery).
    * UNCERTAIN   - everything in between, including ambiguous matches between two people.
    """
    if not quality_ok:
        return "LOW_QUALITY"
    if best_similarity is None:
        return "UNKNOWN"
    if best_similarity >= policy.known_threshold:
        margin = required_margin(policy, person_count)
        if second_similarity is None or (best_similarity - second_similarity) >= margin:
            return "KNOWN"
        return "UNCERTAIN"
    if best_similarity < policy.unknown_threshold:
        return "UNKNOWN"
    return "UNCERTAIN"


def resolve_uncertain(
    person_id: Optional[str],
    best_similarity: Optional[float],
    second_similarity: Optional[float],
    policy: Policy,
    person_count: int = 1,
) -> tuple[str, Optional[str], Optional[float]]:
    """Second gallery pass for an Uncertain track.

    A clear enrolled hit becomes KNOWN. Anything that is still not a clear named match becomes
    UNKNOWN (unrecognized) so alerts do not sit in the Uncertain list.
    """
    if best_similarity is None or person_id is None:
        return "UNKNOWN", None, best_similarity
    if best_similarity >= policy.known_threshold:
        # Confirmation pass: allow a slightly softer margin so a genuine resident is not stuck
        # Uncertain when a lookalike is close, but refuse to name when scores are nearly tied.
        margin = max(0.03, required_margin(policy, person_count) * 0.7)
        if second_similarity is None or (best_similarity - second_similarity) >= margin:
            return "KNOWN", person_id, best_similarity
    return "UNKNOWN", None, best_similarity
