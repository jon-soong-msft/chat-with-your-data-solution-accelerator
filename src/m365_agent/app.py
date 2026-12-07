"""FastAPI host for the Microsoft 365 Copilot custom engine agent.

Exposes the Bot Framework activity endpoint (`POST /api/messages`, JWT
validated by the Agents SDK against the Azure Bot's managed identity) and an
unauthenticated liveness probe (`GET /health`). Run with
`uvicorn m365_agent.app:create_app --factory`.
"""

import logging
import os
import time
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Any, cast

import httpx
from fastapi import FastAPI, Request, Response
from microsoft_agents.activity import Activity
from microsoft_agents.activity import (
    load_configuration_from_env,  # pyright: ignore[reportUnknownVariableType]  # Agents SDK boundary: returns an untyped dict
)
from microsoft_agents.authentication.msal import MsalConnectionManager
from microsoft_agents.hosting.core import AgentApplication, MemoryStorage, TurnState
from microsoft_agents.hosting.fastapi import CloudAdapter
from microsoft_agents.hosting.fastapi import (
    jwt_authorization_decorator,  # pyright: ignore[reportUnknownVariableType]  # Agents SDK boundary: untyped decorator
)
from microsoft_agents.hosting.fastapi import (
    start_agent_process,  # pyright: ignore[reportUnknownVariableType]  # Agents SDK boundary: AgentApplication generic left unbound
)
from pydantic import BaseModel, ConfigDict

from m365_agent.agent import CwydTurnHandler, register_handlers
from m365_agent.backend_client import CwydBackendClient
from m365_agent.settings import get_m365_agent_settings

MESSAGES_PATH = "/api/messages"
HEALTH_PATH = "/health"
CONNECT_TIMEOUT_SECONDS = 10.0
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"

logger = logging.getLogger(__name__)

Endpoint = Callable[[Request], Awaitable[Response]]
_require_bot_token = cast(Callable[[Endpoint], Endpoint], jwt_authorization_decorator)


class HealthStatus(BaseModel):
    """`GET /health` response body."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    status: str


def create_app() -> FastAPI:
    """Build the agent host from environment configuration."""
    # Root handler so `m365_agent` diagnostics and Agents SDK warnings reach
    # the container log stream (uvicorn configures only its own loggers).
    logging.basicConfig(level=logging.INFO, format=LOG_FORMAT)
    settings = get_m365_agent_settings()
    # Agents SDK boundary: the `CONNECTIONS__*` / `AGENTAPPLICATION__*` env
    # tree is returned as an untyped dict and splatted back into SDK ctors.
    sdk_config = cast(dict[str, Any], load_configuration_from_env(os.environ))

    connection_manager = MsalConnectionManager(**sdk_config)
    adapter = CloudAdapter(connection_manager=connection_manager)
    agent_app = AgentApplication[TurnState](
        storage=MemoryStorage(), connection_manager=connection_manager, **sdk_config
    )

    http = httpx.AsyncClient(
        base_url=settings.backend_url,
        timeout=httpx.Timeout(
            settings.request_timeout_seconds, connect=CONNECT_TIMEOUT_SECONDS
        ),
    )
    register_handlers(
        agent_app,
        CwydTurnHandler(
            CwydBackendClient(http),
            settings.allowed_tenant_ids,
            document_base_url=settings.resolved_document_base_url,
        ),
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        try:
            yield
        finally:
            await http.aclose()

    async def messages(request: Request) -> Response:
        started = time.perf_counter()
        activity = Activity.model_validate(await request.json())
        conversation = activity.conversation
        logger.info(
            "activity received type=%s channel=%s conversation_type=%s "
            "tenant=%s delivery_mode=%s",
            activity.type,
            activity.channel_id,
            conversation.conversation_type if conversation else None,
            conversation.tenant_id if conversation else None,
            activity.delivery_mode,
        )
        response = await start_agent_process(request, agent_app, adapter)
        result = response if response is not None else Response(status_code=202)
        logger.info(
            "activity handled type=%s status=%s elapsed_ms=%d",
            activity.type,
            result.status_code,
            (time.perf_counter() - started) * 1000,
        )
        return result

    async def health() -> HealthStatus:
        return HealthStatus(status="ok")

    app = FastAPI(title="CWYD Microsoft 365 agent", lifespan=lifespan)
    app.state.agent_configuration = (
        connection_manager.get_default_connection_configuration()
    )
    app.add_api_route(
        MESSAGES_PATH,
        _require_bot_token(messages),
        methods=["POST"],
        include_in_schema=False,
    )
    app.add_api_route(HEALTH_PATH, health, methods=["GET"], response_model=HealthStatus)
    return app
