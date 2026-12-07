"""Tests for `m365_agent.agent`."""

from collections.abc import AsyncIterator
from typing import Any, cast

import httpx
import pytest
from microsoft_agents.activity import Activity
from microsoft_agents.hosting.core import Citation as CopilotCitation
from microsoft_agents.hosting.core import TurnContext, TurnState

from backend.core.types import (
    ChatMessage,
    ChatRole,
    OrchestratorChannel,
    OrchestratorEvent,
)
from m365_agent.agent import (
    BACKEND_UNAVAILABLE_TEXT,
    KB_TOOL_TEXT,
    NO_ANSWER_TEXT,
    RESET_TEXT,
    TENANT_NOT_ALLOWED_TEXT,
    WELCOME_TEXT,
    WORKING_TEXT,
    CwydTurnHandler,
)
from m365_agent.backend_client import BackendStreamItem, ConversationResolved


class _RecordingStream:
    def __init__(self) -> None:
        self.informative: list[str] = []
        self.chunks: list[str] = []
        self.citations: list[CopilotCitation] = []
        self.ended = False
        self.ai_label = False
        self.is_streaming_channel = True

    def set_generated_by_ai_label(self, enabled: bool) -> None:
        self.ai_label = enabled

    def queue_informative_update(self, text: str) -> None:
        self.informative.append(text)

    def queue_text_chunk(self, text: str) -> None:
        self.chunks.append(text)

    def set_citations(self, citations: list[CopilotCitation]) -> None:
        self.citations = citations

    async def end_stream(self) -> None:
        self.ended = True


class _FakeContext:
    def __init__(self, activity: Activity) -> None:
        self.activity = activity
        self.streaming_response = _RecordingStream()
        self.sent: list[str] = []

    async def send_activity(self, text: str) -> None:
        self.sent.append(text)


class _FakeClient:
    def __init__(
        self,
        items: list[BackendStreamItem] | None = None,
        *,
        thread: list[ChatMessage] | None = None,
        stream_error: Exception | None = None,
        thread_error: Exception | None = None,
    ) -> None:
        self.items = items or []
        self.thread = thread
        self.stream_error = stream_error
        self.thread_error = thread_error
        self.stream_calls: list[dict[str, Any]] = []
        self.thread_calls: list[str] = []

    async def stream_conversation(
        self,
        messages: list[ChatMessage],
        *,
        user_id: str | None,
        conversation_id: str | None,
    ) -> AsyncIterator[BackendStreamItem]:
        self.stream_calls.append(
            {
                "messages": messages,
                "user_id": user_id,
                "conversation_id": conversation_id,
            }
        )
        if self.stream_error is not None:
            raise self.stream_error
        for item in self.items:
            yield item

    async def get_thread(
        self, conversation_id: str, *, user_id: str | None
    ) -> list[ChatMessage] | None:
        self.thread_calls.append(conversation_id)
        if self.thread_error is not None:
            raise self.thread_error
        return self.thread


def _message(
    text: str, conversation: str = "m365-conv-1", tenant: str = "tenant-a"
) -> _FakeContext:
    return _FakeContext(
        Activity.model_validate(
            {
                "type": "message",
                "text": text,
                "channelId": "msteams",
                "from": {"id": "29:user", "aadObjectId": "oid-1"},
                "recipient": {"id": "28:bot"},
                "conversation": {"id": conversation, "tenantId": tenant},
            }
        )
    )


def _ev(
    channel: OrchestratorChannel, content: str = "", **metadata: Any
) -> OrchestratorEvent:
    return OrchestratorEvent(channel=channel, content=content, metadata=metadata)


async def _run(handler: CwydTurnHandler, ctx: _FakeContext) -> None:
    await handler.on_message(cast(TurnContext, ctx), cast(TurnState, None))


def _handler(client: _FakeClient) -> CwydTurnHandler:
    return CwydTurnHandler(cast(Any, client))


async def test_streams_grounded_answer_with_aligned_citations() -> None:
    client = _FakeClient(
        [
            _ev(
                OrchestratorChannel.REASONING,
                "Searching the knowledge base…",
                placeholder=True,
            ),
            _ev(OrchestratorChannel.TOOL, "knowledge_base_retrieve"),
            _ev(OrchestratorChannel.TOOL, "knowledge_base_retrieve"),
            _ev(OrchestratorChannel.ANSWER, "Annual leave is 18 days [doc3]."),
            _ev(OrchestratorChannel.CITATION, id="[doc1]", title="Unused"),
            _ev(
                OrchestratorChannel.CITATION,
                id="[doc3]",
                title="Leave Policy",
                url="https://example.test/leave.pdf",
                snippet="Annual leave…",
            ),
            ConversationResolved(conversation_id="cwyd-1"),
        ]
    )
    handler = _handler(client)
    ctx = _message("How much annual leave do I get?")

    await _run(handler, ctx)

    stream = ctx.streaming_response
    assert stream.ai_label is True
    assert stream.informative == [
        WORKING_TEXT,
        "Searching the knowledge base…",
        KB_TOOL_TEXT,
    ]
    assert stream.chunks == ["Annual leave is 18 days [doc1]."]
    assert [c.title for c in stream.citations] == ["Leave Policy"]
    assert stream.citations[0].url == "https://example.test/leave.pdf"
    assert stream.ended is True

    call = client.stream_calls[0]
    assert call["user_id"] == "oid-1"
    assert call["conversation_id"] is None
    assert call["messages"] == [
        ChatMessage(role=ChatRole.USER, content="How much annual leave do I get?")
    ]
    assert handler.cwyd_conversation_id("m365-conv-1") == "cwyd-1"


async def test_follow_up_replays_cwyd_history_and_reuses_conversation() -> None:
    history = [
        ChatMessage(role=ChatRole.USER, content="Q1"),
        ChatMessage(role=ChatRole.ASSISTANT, content="A1"),
    ]
    client = _FakeClient(
        [
            _ev(OrchestratorChannel.ANSWER, "A1"),
            ConversationResolved(conversation_id="cwyd-1"),
        ],
        thread=history,
    )
    handler = _handler(client)
    await _run(handler, _message("Q1"))

    client.items = [_ev(OrchestratorChannel.ANSWER, "A2")]
    await _run(handler, _message("Q2"))

    assert client.thread_calls == ["cwyd-1"]
    second = client.stream_calls[1]
    assert second["conversation_id"] == "cwyd-1"
    assert second["messages"] == [
        *history,
        ChatMessage(role=ChatRole.USER, content="Q2"),
    ]


async def test_missing_history_starts_fresh_thread() -> None:
    client = _FakeClient(
        [
            ConversationResolved(conversation_id="cwyd-1"),
            _ev(OrchestratorChannel.ANSWER, "x"),
        ],
        thread=None,
    )
    handler = _handler(client)
    await _run(handler, _message("Q1"))

    client.items = [_ev(OrchestratorChannel.ANSWER, "y")]
    await _run(handler, _message("Q2"))

    assert client.stream_calls[1]["conversation_id"] is None
    assert handler.cwyd_conversation_id("m365-conv-1") is None


async def test_history_error_falls_back_to_fresh_thread() -> None:
    client = _FakeClient(
        [
            ConversationResolved(conversation_id="cwyd-1"),
            _ev(OrchestratorChannel.ANSWER, "x"),
        ],
        thread_error=httpx.ConnectError("down"),
    )
    handler = _handler(client)
    await _run(handler, _message("Q1"))
    await _run(handler, _message("Q2"))

    assert client.stream_calls[1]["conversation_id"] is None
    assert client.stream_calls[1]["messages"] == [
        ChatMessage(role=ChatRole.USER, content="Q2")
    ]


async def test_error_frame_is_shown_when_there_is_no_answer() -> None:
    client = _FakeClient(
        [
            _ev(
                OrchestratorChannel.ERROR,
                "Input was blocked by the RAI safety classifier.",
            )
        ]
    )
    ctx = _message("bad prompt")

    await _run(_handler(client), ctx)

    assert ctx.streaming_response.chunks == [
        "Input was blocked by the RAI safety classifier."
    ]
    assert ctx.streaming_response.citations == []


async def test_empty_answer_uses_fallback_text() -> None:
    ctx = _message("anything")

    await _run(_handler(_FakeClient([])), ctx)

    assert ctx.streaming_response.chunks == [NO_ANSWER_TEXT]


async def test_backend_failure_replies_with_unavailable_notice(
    caplog: pytest.LogCaptureFixture,
) -> None:
    client = _FakeClient(stream_error=httpx.ConnectError("refused"))
    ctx = _message("hi")

    await _run(_handler(client), ctx)

    assert ctx.streaming_response.chunks == [BACKEND_UNAVAILABLE_TEXT]
    assert ctx.streaming_response.ended is True
    record = next(r for r in caplog.records if "CWYD turn failed" in r.getMessage())
    assert record.__dict__["operation"] == "on_message"


async def test_blank_message_is_ignored() -> None:
    client = _FakeClient([])
    ctx = _message("   ")

    await _run(_handler(client), ctx)

    assert client.stream_calls == []
    assert ctx.streaming_response.informative == []


async def test_reset_unlinks_conversation() -> None:
    client = _FakeClient([ConversationResolved(conversation_id="cwyd-1")])
    handler = _handler(client)
    await _run(handler, _message("Q1"))
    ctx = _message("/new")

    await handler.on_reset(cast(TurnContext, ctx), cast(TurnState, None))

    assert handler.cwyd_conversation_id("m365-conv-1") is None
    assert ctx.sent == [RESET_TEXT]


async def test_citation_links_resolve_through_backend_file_route() -> None:
    client = _FakeClient(
        [
            _ev(OrchestratorChannel.ANSWER, "See [doc1]."),
            _ev(
                OrchestratorChannel.CITATION,
                id="[doc1]",
                title="benefits_handbook_2nd_edition-ENG.pdf",
            ),
        ]
    )
    handler = CwydTurnHandler(
        cast(Any, client), document_base_url="https://backend.example.com"
    )
    ctx = _message("q")

    await _run(handler, ctx)

    assert ctx.streaming_response.citations[0].url == (
        "https://backend.example.com/api/files/benefits_handbook_2nd_edition-ENG.pdf"
    )


async def test_welcome_sent_once_for_user_not_bot() -> None:
    ctx = _FakeContext(
        Activity.model_validate(
            {
                "type": "conversationUpdate",
                "channelId": "msteams",
                "recipient": {"id": "28:bot"},
                "conversation": {"id": "c"},
                "membersAdded": [{"id": "28:bot"}, {"id": "29:user"}],
            }
        )
    )

    await _handler(_FakeClient()).on_members_added(
        cast(TurnContext, ctx), cast(TurnState, None)
    )

    assert ctx.sent == [WELCOME_TEXT]


async def test_other_tenant_is_refused_without_calling_backend(
    caplog: pytest.LogCaptureFixture,
) -> None:
    client = _FakeClient([_ev(OrchestratorChannel.ANSWER, "secret")])
    handler = CwydTurnHandler(cast(Any, client), ["TENANT-A"])
    ctx = _message("How much annual leave do I get?", tenant="tenant-b")

    await _run(handler, ctx)

    assert client.stream_calls == []
    assert ctx.sent == [TENANT_NOT_ALLOWED_TEXT]
    assert ctx.streaming_response.chunks == []
    record = next(r for r in caplog.records if "allow-list" in r.getMessage())
    assert record.__dict__["tenant_id"] == "tenant-b"


async def test_allowed_tenant_matches_case_insensitively() -> None:
    client = _FakeClient([_ev(OrchestratorChannel.ANSWER, "ok")])
    handler = CwydTurnHandler(cast(Any, client), ["TENANT-A"])
    ctx = _message("hi", tenant="tenant-a")

    await _run(handler, ctx)

    assert ctx.streaming_response.chunks == ["ok"]


async def test_missing_tenant_is_refused_when_allow_list_set() -> None:
    client = _FakeClient([])
    handler = CwydTurnHandler(cast(Any, client), ["tenant-a"])
    ctx = _FakeContext(
        Activity.model_validate(
            {
                "type": "message",
                "text": "hi",
                "channelId": "msteams",
                "recipient": {"id": "28:bot"},
                "conversation": {"id": "c"},
            }
        )
    )

    await _run(handler, ctx)

    assert ctx.sent == [TENANT_NOT_ALLOWED_TEXT]
    assert client.stream_calls == []


async def test_no_welcome_for_other_tenant() -> None:
    ctx = _FakeContext(
        Activity.model_validate(
            {
                "type": "conversationUpdate",
                "channelId": "msteams",
                "recipient": {"id": "28:bot"},
                "conversation": {"id": "c", "tenantId": "tenant-b"},
                "membersAdded": [{"id": "29:user"}],
            }
        )
    )

    await CwydTurnHandler(cast(Any, _FakeClient()), ["tenant-a"]).on_members_added(
        cast(TurnContext, ctx), cast(TurnState, None)
    )

    assert ctx.sent == []
