import pytest

from ticket_rules import (
    ACTIVE_STATUSES,
    ALLOWED_STATUS_TRANSITIONS,
    PRIORITIES,
    STATUSES,
)


def test_statuses_and_priorities_are_the_documented_lists():
    assert STATUSES == ("Open", "In Progress", "Pending", "Resolved", "Closed")
    assert PRIORITIES == ("Low", "Medium", "High", "Critical")


def test_every_status_has_a_transition_entry():
    assert set(ALLOWED_STATUS_TRANSITIONS) == set(STATUSES)


def test_transitions_only_lead_to_known_statuses_and_never_to_themselves():
    for source, targets in ALLOWED_STATUS_TRANSITIONS.items():
        for target in targets:
            assert target in STATUSES
            assert target != source


def test_closed_is_final():
    assert ALLOWED_STATUS_TRANSITIONS["Closed"] == ()


def test_active_statuses_are_the_ones_before_resolution():
    assert set(ACTIVE_STATUSES) == {"Open", "In Progress", "Pending"}
    assert set(ACTIVE_STATUSES) <= set(STATUSES)


@pytest.mark.parametrize(
    "source, target",
    [
        ("Open", "In Progress"),
        ("Open", "Pending"),
        ("Open", "Resolved"),
        ("In Progress", "Pending"),
        ("In Progress", "Resolved"),
        ("In Progress", "Open"),
        ("Pending", "In Progress"),
        ("Pending", "Resolved"),
        ("Resolved", "Closed"),
        ("Resolved", "In Progress"),  # reopen
    ],
)
def test_allowed_transitions(source, target):
    assert target in ALLOWED_STATUS_TRANSITIONS[source]


@pytest.mark.parametrize(
    "source, target",
    [
        ("Open", "Closed"),  # must be resolved first
        ("Open", "Open"),
        ("In Progress", "Closed"),
        ("Pending", "Open"),
        ("Pending", "Closed"),
        ("Resolved", "Open"),
        ("Resolved", "Pending"),
        ("Closed", "Open"),
        ("Closed", "In Progress"),
        ("Closed", "Resolved"),
    ],
)
def test_blocked_transitions(source, target):
    assert target not in ALLOWED_STATUS_TRANSITIONS[source]


def test_only_resolved_can_reach_closed():
    sources = [s for s, targets in ALLOWED_STATUS_TRANSITIONS.items() if "Closed" in targets]
    assert sources == ["Resolved"]
