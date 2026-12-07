"""HTTP client for the CWYD backend used by the Microsoft 365 custom engine agent.

The agent never runs orchestration itself: every turn is delegated to the
backend `POST /api/conversation` SSE stream, so the content-safety guard,
post-prompt validator, grounding prompt, `[docN]` citation contract, and
chat-history persistence stay owned by the backend. Wire shapes are the
backend's own models, imported rather than re-declared.
"""

import json
import logging
from collections.abc import AsyncIterator
from http import HTTPStatus

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from backend.core.types import ChatMessage, OrchestratorChannel, OrchestratorEvent
from backend.models.conversation import ConversationRequest
from backend.models.history import ConversationDetail

logger = logging.getLogger(__name__)

CONVERSATION_PATH = "/api/conversation"
HISTORY_CONVERSATION_PATH = "/api/history/conversations/{conversation_id}"
PRINCIPAL_ID_HEADER = "x-ms-client-principal-id"
SSE_MEDIA_TYPE = "text/event-stream"
CONVERSATION_CONTROL_EVENT = "conversation"


class ConversationResolved(BaseModel):
    """Terminal control frame carrying the persisted CWYD conversation id."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    conversation_id: str


BackendStreamItem = OrchestratorEvent | ConversationResolved


class CwydBackendClient:
    """Async client over one shared `httpx.AsyncClient`.

    The caller owns the `httpx.AsyncClient` lifecycle (base URL, timeouts,
    closing on shutdown); this class only shapes requests and parses
    responses.
    """

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    async def stream_conversation(
        self,
        messages: list[ChatMessage],
        *,
        user_id: str | None,
        conversation_id: str | None,
    ) -> AsyncIterator[BackendStreamItem]:
        """Run one chat turn and yield the backend's SSE frames as typed items.

        Orchestrator channels become `OrchestratorEvent`s; the terminal
        `conversation` control frame becomes `ConversationResolved`.
        Unknown event types are skipped so a newer backend cannot break an
        older agent.
        """
        body = ConversationRequest(messages=messages, conversation_id=conversation_id)
        headers = self._headers(user_id, accept=SSE_MEDIA_TYPE)
        try:
            async with self._http.stream(
                "POST",
                CONVERSATION_PATH,
                json=body.model_dump(mode="json", exclude_none=True),
                headers=headers,
            ) as response:
                if response.is_error:
                    await response.aread()
                    response.raise_for_status()
                async for item in _parse_sse(response.aiter_lines()):
                    yield item
        except httpx.HTTPError:
            logger.exception(
                "CWYD backend conversation stream failed",
                extra={
                    "operation": "stream_conversation",
                    "provider": "cwyd_backend",
                    "conversation_id": conversation_id,
                },
            )
            raise

    async def get_thread(
        self, conversation_id: str, *, user_id: str | None
    ) -> list[ChatMessage] | None:
        """Return the stored user/assistant turns of a conversation.

        Returns `None` when the backend reports the conversation as missing
        (404) so the caller can start a fresh thread.
        """
        try:
            response = await self._http.get(
                HISTORY_CONVERSATION_PATH.format(conversation_id=conversation_id),
                headers=self._headers(user_id, accept="application/json"),
            )
            if response.status_code == HTTPStatus.NOT_FOUND:
                return None
            response.raise_for_status()
        except httpx.HTTPError:
            logger.exception(
                "CWYD backend history fetch failed",
                extra={
                    "operation": "get_thread",
                    "provider": "cwyd_backend",
                    "conversation_id": conversation_id,
                },
            )
            raise
        detail = ConversationDetail.model_validate_json(response.content)
        return [
            ChatMessage(role=record.role, content=record.content)
            for record in detail.messages
        ]

    @staticmethod
    def _headers(user_id: str | None, *, accept: str) -> httpx.Headers:
        headers = httpx.Headers({"Accept": accept})
        if user_id:
            headers[PRINCIPAL_ID_HEADER] = user_id
        return headers


async def _parse_sse(lines: AsyncIterator[str]) -> AsyncIterator[BackendStreamItem]:
    """Decode `event:` / `data:` SSE frames into typed stream items."""
    event_type = ""
    data_lines: list[str] = []
    async for line in lines:
        if line == "":
            if event_type and data_lines:
                item = _decode_frame(event_type, "\n".join(data_lines))
                if item is not None:
                    yield item
            event_type, data_lines = "", []
        elif line.startswith("event:"):
            event_type = line[len("event:") :].strip()
        elif line.startswith("data:"):
            data_lines.append(line[len("data:") :].lstrip())
    if event_type and data_lines:
        item = _decode_frame(event_type, "\n".join(data_lines))
        if item is not None:
            yield item


def _decode_frame(event_type: str, data: str) -> BackendStreamItem | None:
    try:
        if event_type == CONVERSATION_CONTROL_EVENT:
            return ConversationResolved.model_validate_json(data)
        if event_type in set(OrchestratorChannel):
            payload = json.loads(data)
            return OrchestratorEvent.model_validate({"channel": event_type, **payload})
    except (ValidationError, json.JSONDecodeError, TypeError):
        logger.warning(
            "Skipping malformed SSE frame from CWYD backend",
            extra={"operation": "parse_sse", "event_type": event_type},
        )
        return None
    logger.debug(
        "Skipping unknown SSE event type",
        extra={"operation": "parse_sse", "event_type": event_type},
    )
    return None
