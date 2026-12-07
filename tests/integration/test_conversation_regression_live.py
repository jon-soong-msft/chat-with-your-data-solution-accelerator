"""Live answer-quality regressions (integration lane).

Guards against the model answering by restating the user's own message
instead of answering it or asking clarifying questions. Covers the three
surfaces users actually hit:

* the starter questions on the empty chat (the active persona's
  ``chat.suggestedQuestions``), read from ``personas/<id>/persona.json`` so
  the test tracks the shipped set;
* a multi-turn exchange whose follow-up only makes sense with the prior
  question/answer history;
* pasted correspondence with no direct question to the assistant, which
  must yield clarifying questions rather than a polished rewrite.

Assertions are behavioral invariants only (Hard Rule #18); they assume the
index holds documents that answer the active persona's starter questions
(the bundled sample data does for the default persona).
"""

import json
import re

import httpx
import pytest

from backend.core.agents.definitions import CWYD_GUARDRAIL
from backend.core.persona import PERSONA_FILE, active_persona, fill_tokens

pytestmark = pytest.mark.integration

_FALLBACK_MARKER = "not available in the retrieved data"

# Share of the answer's content words (len > 3) that also appear in the user
# message. A paraphrased echo of a pasted letter scores well above this; a
# genuine clarifying or grounded answer to the same letter scores well below.
_ECHO_CONTAINMENT_THRESHOLD = 0.6

# A follow-up answer that stays on the prior turn's topic shares at least
# this many content words with the prior answer.
_MIN_SHARED_TOPIC_WORDS = 3

_PASTED_MEMO = (
    '"Following the review of our onboarding process, the Learning and '
    "Development Team (LDT) would like your guidance on how mandatory "
    "training hours should be recorded for employees who join part-way "
    "through a quarter. Several managers have recorded the hours "
    "differently, and new joiners have received conflicting reminders as "
    "a result. A consistent rule will help the team update the onboarding "
    "checklist and brief managers before the next intake in March.\n"
    "We would appreciate the relevant policy references and any exceptions "
    'that apply, so that records stay accurate and fair across departments."'
)


def _load_suggested_questions() -> list[str]:
    """The active persona's starter questions, with tokens filled."""
    package = active_persona()
    raw = json.loads((package.directory / PERSONA_FILE).read_text(encoding="utf-8"))
    names = package.persona
    return [
        fill_tokens(
            question,
            assistant=names.assistant.name,
            organization=names.organization.name,
        )
        for question in raw["chat"]["suggestedQuestions"]
    ]


_SUGGESTED_QUESTIONS = _load_suggested_questions()


def _content_words(text: str) -> list[str]:
    return [word for word in re.findall(r"[a-z0-9]+", text.lower()) if len(word) > 3]


def _echo_containment(user_message: str, answer: str) -> float:
    """Fraction of the answer's content words drawn from the user message."""
    source = set(_content_words(user_message))
    words = _content_words(answer)
    if not words:
        return 0.0
    return sum(word in source for word in words) / len(words)


async def _ask(
    client: httpx.AsyncClient, messages: list[dict[str, str]]
) -> dict[str, object]:
    response = await client.post("/api/conversation", json={"messages": messages})
    assert response.status_code == 200, response.text
    return response.json()


def _first_question() -> str:
    if not _SUGGESTED_QUESTIONS:
        pytest.skip("the active persona has no starter questions")
    return _SUGGESTED_QUESTIONS[0]


# ---------------------------------------------------------------------------
# Offline self-checks (still in the integration lane, but need no Azure).
# ---------------------------------------------------------------------------


def test_suggested_questions_are_loaded_from_the_persona() -> None:
    assert all(question.strip() for question in _SUGGESTED_QUESTIONS)
    assert not any("{" in question for question in _SUGGESTED_QUESTIONS)


def test_echo_metric_flags_a_paraphrase() -> None:
    """Calibration anchor: a paraphrased rewrite of the memo must trip the
    detector, and a genuine clarifying reply must not."""
    paraphrase = (
        "Mandatory Training Hours for New Joiners. Following the review of the "
        "onboarding process, the Learning and Development Team (LDT) would like "
        "guidance on how mandatory training hours should be recorded for "
        "employees who join part-way through a quarter. Several managers have "
        "recorded the hours differently, and new joiners have received "
        "conflicting reminders as a result. A consistent rule will help the "
        "team update the onboarding checklist and brief managers before the "
        "next intake in March. We would appreciate the relevant policy "
        "references and any exceptions that apply, so records stay accurate "
        "and fair across departments."
    )
    clarifying = (
        "It sounds like you need one approach for logging compulsory courses "
        "when someone starts mid-quarter. Could you tell me which courses "
        "count, whether the time is pro-rated today, and who signs off "
        "exceptions? Do you want me to draft wording, or find where this is "
        "already defined?"
    )
    assert _echo_containment(_PASTED_MEMO, paraphrase) > _ECHO_CONTAINMENT_THRESHOLD
    assert _echo_containment(_PASTED_MEMO, clarifying) < _ECHO_CONTAINMENT_THRESHOLD
    assert _FALLBACK_MARKER in CWYD_GUARDRAIL.lower()


# ---------------------------------------------------------------------------
# Live checks.
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "question",
    _SUGGESTED_QUESTIONS,
    ids=[f"suggested-{i}" for i in range(len(_SUGGESTED_QUESTIONS))],
)
async def test_suggested_question_is_answered_with_citations(
    live_client: httpx.AsyncClient, question: str
) -> None:
    """Every starter question yields a grounded, cited answer -- not the
    fallback and not a restatement of the question."""
    body = await _ask(live_client, [{"role": "user", "content": question}])
    content = str(body.get("content", ""))

    assert content.strip(), "expected a non-empty answer"
    assert _FALLBACK_MARKER not in content.lower(), content
    assert body.get("citations"), f"expected citations for: {question!r}"
    assert _echo_containment(question, content) < _ECHO_CONTAINMENT_THRESHOLD, content


async def test_follow_up_uses_prior_question_history(
    live_client: httpx.AsyncClient,
) -> None:
    """A follow-up that only makes sense with the prior turn stays on that
    turn's topic: it is grounded and shares vocabulary with the first answer."""
    first_question = _first_question()
    first = await _ask(live_client, [{"role": "user", "content": first_question}])
    first_answer = str(first.get("content", ""))
    assert first_answer.strip()

    follow_up = "Can you expand on the first point you mentioned?"
    second = await _ask(
        live_client,
        [
            {"role": "user", "content": first_question},
            {"role": "assistant", "content": first_answer},
            {"role": "user", "content": follow_up},
        ],
    )
    content = str(second.get("content", ""))

    assert content.strip(), "expected a non-empty follow-up answer"
    assert _FALLBACK_MARKER not in content.lower(), content
    shared = set(_content_words(first_answer)) & set(_content_words(content))
    assert (
        len(shared) >= _MIN_SHARED_TOPIC_WORDS
    ), f"follow-up answer lost the prior-turn context: {content}"
    assert _echo_containment(follow_up, content) < _ECHO_CONTAINMENT_THRESHOLD


async def test_pasted_memo_gets_clarification_not_a_rewrite(
    live_client: httpx.AsyncClient,
) -> None:
    """Pasted correspondence with no direct question must not be paraphrased
    back; the assistant engages with it and asks what the user needs."""
    body = await _ask(live_client, [{"role": "user", "content": _PASTED_MEMO}])
    content = str(body.get("content", ""))

    assert content.strip(), "expected a non-empty reply"
    containment = _echo_containment(_PASTED_MEMO, content)
    assert (
        containment < _ECHO_CONTAINMENT_THRESHOLD
    ), f"reply restates the pasted memo (containment={containment:.2f}): {content}"
    assert "?" in content, f"expected at least one clarifying question: {content}"


async def test_pasted_memo_after_history_is_not_rewritten(
    live_client: httpx.AsyncClient,
) -> None:
    """Prior conversation history must not push the model into edit mode for
    a pasted memo either."""
    prior_question = _first_question()
    prior = await _ask(live_client, [{"role": "user", "content": prior_question}])
    body = await _ask(
        live_client,
        [
            {"role": "user", "content": prior_question},
            {"role": "assistant", "content": str(prior.get("content", ""))},
            {"role": "user", "content": _PASTED_MEMO},
        ],
    )
    content = str(body.get("content", ""))

    assert content.strip()
    assert (
        _echo_containment(_PASTED_MEMO, content) < _ECHO_CONTAINMENT_THRESHOLD
    ), content
