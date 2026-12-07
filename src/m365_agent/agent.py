"""Turn handlers that bridge Microsoft 365 Copilot to the CWYD backend.

Each user message becomes one CWYD `POST /api/conversation` SSE turn:

* `reasoning` placeholders and `tool` calls surface as Copilot informative
  updates ("Searching the knowledge base…") while the backend works;
* the `answer` text and `citation` frames are buffered, aligned so inline
  `[docN]` markers index the Copilot citation list, then sent as one final
  message (the backend already delivers the grounded answer as a single
  block after its post-prompt check);
* `error` frames (e.g. a content-safety block) are shown to the user;
* the terminal `conversation` frame links the Copilot conversation to the
  CWYD conversation so follow-ups keep context and appear in CWYD history.

The Copilot → CWYD conversation map is held in process memory; the CWYD
history store remains the durable record of every turn.
"""

import logging
import time
from collections.abc import Sequence

import httpx
from microsoft_agents.hosting.core import AgentApplication, TurnContext, TurnState

from backend.core.types import (
    ChatMessage,
    ChatRole,
    Citation,
    OrchestratorChannel,
    OrchestratorEvent,
)
from m365_agent.backend_client import ConversationResolved, CwydBackendClient
from m365_agent.citations import CopilotAnswer, align_citations, to_copilot_citation

logger = logging.getLogger(__name__)

RESET_COMMAND = "/new"
WELCOME_TEXT = (
    "Hi! I answer questions grounded in your organization's indexed documents "
    "and cite the sources I used. Type /new to start a fresh conversation."
)
RESET_TEXT = "Started a new conversation. What would you like to ask?"
WORKING_TEXT = "Working on your question…"
REASONING_TEXT = "Reasoning over the retrieved sources…"
KB_TOOL_NAME = "knowledge_base_retrieve"
KB_TOOL_TEXT = "Retrieving passages from the knowledge base…"
NO_ANSWER_TEXT = "I couldn't find an answer to that in the indexed documents."
BACKEND_UNAVAILABLE_TEXT = (
    "Sorry, the knowledge service is unavailable right now. Please try again "
    "in a moment."
)
TENANT_NOT_ALLOWED_TEXT = "Sorry, this assistant isn't available for your organization."


class CwydTurnHandler:
    """Stateless-per-turn bridge with an in-memory conversation id map.

    When `allowed_tenant_ids` is non-empty, users from any other Entra tenant
    get a refusal and their message never reaches the backend: the bot id is
    public in the app manifest, so anyone could otherwise sideload it.
    """

    def __init__(
        self,
        client: CwydBackendClient,
        allowed_tenant_ids: Sequence[str] = (),
        document_base_url: str | None = None,
    ) -> None:
        self._client = client
        self._conversations: dict[str, str] = {}
        self._allowed_tenants = frozenset(t.lower() for t in allowed_tenant_ids)
        self._document_base_url = document_base_url

    def cwyd_conversation_id(self, m365_conversation_id: str) -> str | None:
        """Return the CWYD conversation linked to a Copilot conversation."""
        return self._conversations.get(m365_conversation_id)

    def is_tenant_allowed(self, context: TurnContext) -> bool:
        """Return whether the caller's tenant may use the agent."""
        if not self._allowed_tenants:
            return True
        tenant_id = _tenant_id(context)
        return tenant_id is not None and tenant_id.lower() in self._allowed_tenants

    async def on_members_added(self, context: TurnContext, _state: TurnState) -> None:
        if not self.is_tenant_allowed(context):
            return
        recipient_id = (
            context.activity.recipient.id if context.activity.recipient else None
        )
        for member in context.activity.members_added or []:
            if member.id != recipient_id:
                await context.send_activity(WELCOME_TEXT)
                return

    async def on_reset(self, context: TurnContext, _state: TurnState) -> None:
        if not await self._ensure_tenant_allowed(context):
            return
        self._conversations.pop(_m365_conversation_id(context), None)
        await context.send_activity(RESET_TEXT)

    async def on_message(self, context: TurnContext, _state: TurnState) -> None:
        question = (context.activity.text or "").strip()
        if not question or not await self._ensure_tenant_allowed(context):
            return

        m365_conversation_id = _m365_conversation_id(context)
        user_id = _user_id(context)
        started = time.perf_counter()
        stream = context.streaming_response
        stream.set_generated_by_ai_label(True)
        stream.queue_informative_update(WORKING_TEXT)

        cwyd_conversation_id = self._conversations.get(m365_conversation_id)
        history = await self._load_history(cwyd_conversation_id, user_id)
        if history is None:
            self._conversations.pop(m365_conversation_id, None)
            cwyd_conversation_id = None
            history = []
        messages = [*history, ChatMessage(role=ChatRole.USER, content=question)]

        turn = _TurnAccumulator()
        try:
            async for item in self._client.stream_conversation(
                messages,
                user_id=user_id,
                conversation_id=cwyd_conversation_id,
            ):
                if isinstance(item, ConversationResolved):
                    self._conversations[m365_conversation_id] = item.conversation_id
                    continue
                update = turn.consume(item)
                if update is not None:
                    stream.queue_informative_update(update)
        except httpx.HTTPError:
            logger.exception(
                "CWYD turn failed; replying with an unavailable notice",
                extra={
                    "operation": "on_message",
                    "provider": "cwyd_backend",
                    "m365_conversation_id": m365_conversation_id,
                },
            )
            stream.queue_text_chunk(BACKEND_UNAVAILABLE_TEXT)
            await stream.end_stream()
            return

        answer = turn.final_answer()
        stream.queue_text_chunk(answer.text)
        stream.set_citations(
            [to_copilot_citation(c, self._document_base_url) for c in answer.citations]
        )
        await stream.end_stream()
        logger.info(
            "turn completed channel=%s streaming=%s citations=%d elapsed_ms=%d",
            context.activity.channel_id,
            stream.is_streaming_channel,
            len(answer.citations),
            (time.perf_counter() - started) * 1000,
        )

    async def _ensure_tenant_allowed(self, context: TurnContext) -> bool:
        if self.is_tenant_allowed(context):
            return True
        logger.warning(
            "Rejected activity from a tenant outside the allow-list",
            extra={"operation": "tenant_check", "tenant_id": _tenant_id(context)},
        )
        await context.send_activity(TENANT_NOT_ALLOWED_TEXT)
        return False

    async def _load_history(
        self, cwyd_conversation_id: str | None, user_id: str | None
    ) -> list[ChatMessage] | None:
        if cwyd_conversation_id is None:
            return []
        try:
            return await self._client.get_thread(cwyd_conversation_id, user_id=user_id)
        except httpx.HTTPError:
            logger.warning(
                "Could not load CWYD history; starting a fresh thread",
                extra={
                    "operation": "load_history",
                    "conversation_id": cwyd_conversation_id,
                },
            )
            return None


class _TurnAccumulator:
    """Collects one backend turn and decides which informative updates to show."""

    def __init__(self) -> None:
        self._answer_parts: list[str] = []
        self._citations: list[Citation] = []
        self._citation_ids: set[str] = set()
        self._errors: list[str] = []
        self._sent_updates: set[str] = set()

    def consume(self, event: OrchestratorEvent) -> str | None:
        """Record `event`; return a new informative update to show, if any."""
        match event.channel:
            case OrchestratorChannel.ANSWER:
                self._answer_parts.append(event.content)
                return None
            case OrchestratorChannel.CITATION:
                self._add_citation(event)
                return None
            case OrchestratorChannel.ERROR:
                if event.content:
                    self._errors.append(event.content)
                return None
            case OrchestratorChannel.REASONING:
                if event.metadata.get("placeholder") and event.content:
                    return self._once(event.content)
                return self._once(REASONING_TEXT)
            case OrchestratorChannel.TOOL:
                if event.content == KB_TOOL_NAME:
                    return self._once(KB_TOOL_TEXT)
                return self._once(f"Using {event.content}…")

    def final_answer(self) -> CopilotAnswer:
        """Return the answer (or error / fallback text) with aligned citations."""
        answer = "".join(self._answer_parts).strip()
        if self._errors and not answer:
            return align_citations(" ".join(self._errors), [])
        return align_citations(answer or NO_ANSWER_TEXT, self._citations)

    def _add_citation(self, event: OrchestratorEvent) -> None:
        citation_id = event.metadata.get("id")
        if not isinstance(citation_id, str) or citation_id in self._citation_ids:
            return
        try:
            citation = Citation.model_validate(event.metadata)
        except ValueError:
            logger.debug(
                "Ignoring malformed citation frame",
                extra={"operation": "add_citation", "citation_id": citation_id},
            )
            return
        self._citation_ids.add(citation_id)
        self._citations.append(citation)

    def _once(self, text: str) -> str | None:
        if self._answer_parts or text in self._sent_updates:
            return None
        self._sent_updates.add(text)
        return text


def _m365_conversation_id(context: TurnContext) -> str:
    conversation = context.activity.conversation
    return conversation.id if conversation else ""


def _tenant_id(context: TurnContext) -> str | None:
    conversation = context.activity.conversation
    return conversation.tenant_id if conversation and conversation.tenant_id else None


def _user_id(context: TurnContext) -> str | None:
    sender = context.activity.from_property
    return sender.aad_object_id if sender and sender.aad_object_id else None


def register_handlers(
    app: AgentApplication[TurnState], handler: CwydTurnHandler
) -> None:
    """Wire the handler onto the Agents SDK routes (most specific first)."""
    # Agents SDK boundary: the route registrars declare an untyped `**kwargs`.
    app.conversation_update("membersAdded")(  # pyright: ignore[reportUnknownMemberType]
        handler.on_members_added
    )
    app.message(RESET_COMMAND)(  # pyright: ignore[reportUnknownMemberType]
        handler.on_reset
    )
    app.activity("message")(  # pyright: ignore[reportUnknownMemberType]
        handler.on_message
    )
