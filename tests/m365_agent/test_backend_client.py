"""Tests for `m365_agent.backend_client`."""

import json

import httpx
import pytest

from backend.core.types import ChatMessage, ChatRole, OrchestratorChannel
from m365_agent.backend_client import (
    PRINCIPAL_ID_HEADER,
    ConversationResolved,
    CwydBackendClient,
)


def _sse(*frames: tuple[str, dict[str, object]]) -> bytes:
    return "".join(
        f"event: {name}\ndata: {json.dumps(payload)}\n\n" for name, payload in frames
    ).encode("utf-8")


def _client(handler: httpx.MockTransport) -> CwydBackendClient:
    return CwydBackendClient(
        httpx.AsyncClient(transport=handler, base_url="https://backend.test")
    )


async def test_stream_conversation_parses_channels_and_control_frame() -> None:
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["path"] = request.url.path
        captured["headers"] = dict(request.headers)
        captured["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=_sse(
                (
                    "reasoning",
                    {"content": "Searching…", "metadata": {"placeholder": True}},
                ),
                ("tool", {"content": "knowledge_base_retrieve", "metadata": {}}),
                (
                    "answer",
                    {"content": "Annual leave is 18 days [doc1].", "metadata": {}},
                ),
                (
                    "citation",
                    {"content": "", "metadata": {"id": "[doc1]", "title": "Policy"}},
                ),
                ("conversation", {"conversation_id": "conv-42"}),
            ),
        )

    client = _client(httpx.MockTransport(handler))
    items = [
        item
        async for item in client.stream_conversation(
            [
                ChatMessage(
                    role=ChatRole.USER, content="How much annual leave do I get?"
                )
            ],
            user_id="oid-1",
            conversation_id=None,
        )
    ]

    assert captured["path"] == "/api/conversation"
    headers = captured["headers"]
    assert isinstance(headers, dict)
    assert headers["accept"] == "text/event-stream"
    assert headers[PRINCIPAL_ID_HEADER] == "oid-1"
    assert captured["body"] == {
        "messages": [
            {
                "role": "user",
                "content": "How much annual leave do I get?",
                "metadata": {},
            },
        ]
    }

    channels = [getattr(i, "channel", None) for i in items[:-1]]
    assert channels == [
        OrchestratorChannel.REASONING,
        OrchestratorChannel.TOOL,
        OrchestratorChannel.ANSWER,
        OrchestratorChannel.CITATION,
    ]
    assert items[0].metadata == {"placeholder": True}  # type: ignore[union-attr]
    assert items[3].metadata["id"] == "[doc1]"  # type: ignore[union-attr]
    assert items[-1] == ConversationResolved(conversation_id="conv-42")


async def test_stream_conversation_forwards_conversation_id_and_omits_anon_header() -> (
    None
):
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        seen["has_principal"] = PRINCIPAL_ID_HEADER in request.headers
        return httpx.Response(200, content=b"")

    client = _client(httpx.MockTransport(handler))
    items = [
        i
        async for i in client.stream_conversation(
            [ChatMessage(role=ChatRole.USER, content="hi")],
            user_id=None,
            conversation_id="conv-1",
        )
    ]

    assert items == []
    assert seen["has_principal"] is False
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["conversation_id"] == "conv-1"


async def test_stream_conversation_skips_unknown_and_malformed_frames() -> None:
    raw = (
        b"event: future_channel\ndata: {}\n\n"
        b"event: answer\ndata: not-json\n\n"
        b": comment line\n"
        b'event: answer\ndata: {"content": "ok", "metadata": {}}'
    )

    client = _client(httpx.MockTransport(lambda _: httpx.Response(200, content=raw)))
    items = [
        i
        async for i in client.stream_conversation(
            [ChatMessage(role=ChatRole.USER, content="hi")],
            user_id=None,
            conversation_id=None,
        )
    ]

    assert len(items) == 1
    assert items[0].content == "ok"  # type: ignore[union-attr]


async def test_stream_conversation_raises_on_http_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    client = _client(
        httpx.MockTransport(lambda _: httpx.Response(502, content=b"bad gateway"))
    )

    with pytest.raises(httpx.HTTPStatusError):
        async for _ in client.stream_conversation(
            [ChatMessage(role=ChatRole.USER, content="hi")],
            user_id=None,
            conversation_id="conv-9",
        ):
            pass

    record = next(r for r in caplog.records if "stream failed" in r.getMessage())
    assert record.__dict__["operation"] == "stream_conversation"
    assert record.__dict__["conversation_id"] == "conv-9"


async def test_get_thread_returns_user_and_assistant_turns() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/history/conversations/conv-1"
        assert request.headers[PRINCIPAL_ID_HEADER] == "oid-1"
        return httpx.Response(
            200,
            json={
                "conversation": {"id": "conv-1", "user_id": "oid-1", "title": "t"},
                "messages": [
                    {
                        "id": "m1",
                        "conversation_id": "conv-1",
                        "role": "user",
                        "content": "Q1",
                    },
                    {
                        "id": "m2",
                        "conversation_id": "conv-1",
                        "role": "assistant",
                        "content": "A1",
                    },
                ],
            },
        )

    thread = await _client(httpx.MockTransport(handler)).get_thread(
        "conv-1", user_id="oid-1"
    )

    assert thread == [
        ChatMessage(role=ChatRole.USER, content="Q1"),
        ChatMessage(role=ChatRole.ASSISTANT, content="A1"),
    ]


async def test_get_thread_returns_none_on_404() -> None:
    client = _client(httpx.MockTransport(lambda _: httpx.Response(404)))

    assert await client.get_thread("missing", user_id=None) is None


async def test_get_thread_raises_on_server_error() -> None:
    client = _client(httpx.MockTransport(lambda _: httpx.Response(500)))

    with pytest.raises(httpx.HTTPStatusError):
        await client.get_thread("conv-1", user_id=None)
