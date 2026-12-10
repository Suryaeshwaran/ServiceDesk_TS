import pytest

from security import (
    MAX_PASSWORD_LENGTH,
    MIN_PASSWORD_LENGTH,
    generate_session_token,
    hash_password,
    hash_session_token,
    needs_rehash,
    password_problem,
    verify_dummy,
    verify_password,
)


def test_hash_is_argon2id_and_not_the_password():
    hashed = hash_password("correct horse battery")
    assert hashed.startswith("$argon2id$")
    assert "correct horse battery" not in hashed


def test_same_password_gives_different_hashes():
    assert hash_password("same password") != hash_password("same password")


def test_verify_accepts_the_right_password():
    hashed = hash_password("right password")
    assert verify_password(hashed, "right password") is True


@pytest.mark.parametrize("attempt", ["wrong password", "Right password", "right password ", ""])
def test_verify_rejects_a_wrong_password(attempt):
    hashed = hash_password("right password")
    assert verify_password(hashed, attempt) is False


@pytest.mark.parametrize("bad_hash", ["", "not-a-hash", "$argon2id$broken"])
def test_verify_returns_false_for_a_damaged_hash(bad_hash):
    assert verify_password(bad_hash, "anything") is False


def test_fresh_hash_does_not_need_rehash():
    assert needs_rehash(hash_password("a password")) is False


def test_verify_dummy_never_raises_and_returns_nothing():
    assert verify_dummy("anything") is None
    assert verify_dummy("") is None


def test_session_tokens_are_long_and_unique():
    tokens = {generate_session_token() for _ in range(50)}
    assert len(tokens) == 50
    assert all(len(t) >= 40 for t in tokens)


def test_session_token_hash_is_stable_hex_and_differs_from_token():
    token = generate_session_token()
    digest = hash_session_token(token)
    assert digest == hash_session_token(token)
    assert digest != token
    assert len(digest) == 64
    int(digest, 16)  # valid hex


def test_different_tokens_have_different_hashes():
    assert hash_session_token("token-a") != hash_session_token("token-b")


def test_password_length_limits_are_8_and_128():
    assert MIN_PASSWORD_LENGTH == 8
    assert MAX_PASSWORD_LENGTH == 128


@pytest.mark.parametrize("length", [MIN_PASSWORD_LENGTH, 20, MAX_PASSWORD_LENGTH])
def test_password_problem_accepts_lengths_in_range(length):
    assert password_problem("x" * length) is None


@pytest.mark.parametrize("length", [0, 1, MIN_PASSWORD_LENGTH - 1])
def test_password_problem_rejects_short_passwords(length):
    message = password_problem("x" * length)
    assert message is not None
    assert "at least 8" in message


def test_password_problem_rejects_long_passwords():
    message = password_problem("x" * (MAX_PASSWORD_LENGTH + 1))
    assert message is not None
    assert "at most 128" in message
