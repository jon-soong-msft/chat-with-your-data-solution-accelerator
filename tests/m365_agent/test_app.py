"""Tests for `m365_agent.app`."""

from collections.abc import Iterator, Sequence
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from m365_agent.agent import CwydTurnHandler
from m365_agent.app import create_app
from m365_agent.backend_client import CwydBackendClient
from m365_agent.settings import get_m365_agent_settings

_SDK_PREFIX = "CONNECTIONS__SERVICE_CONNECTION__SETTINGS__"


def _configure_agent_env(monkeypatch: pytest.MonkeyPatch) -> None:
    get_m365_agent_settings.cache_clear()
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://backend.test")
    monkeypatch.setenv(f"{_SDK_PREFIX}AUTHTYPE", "UserManagedIdentity")
    monkeypatch.setenv(f"{_SDK_PREFIX}CLIENTID", "00000000-0000-0000-0000-0000000000aa")
    monkeypatch.setenv(f"{_SDK_PREFIX}TENANTID", "00000000-0000-0000-0000-0000000000bb")


def _capture_handler_wiring(
    monkeypatch: pytest.MonkeyPatch,
) -> list[tuple[str, str | None]]:
    """Record `(backend base url, document base url)` for each handler built."""
    captured: list[tuple[str, str | None]] = []

    class _RecordingHandler(CwydTurnHandler):
        def __init__(
            self,
            client: CwydBackendClient,
            allowed_tenant_ids: Sequence[str] = (),
            document_base_url: str | None = None,
        ) -> None:
            http = cast(Any, client)._http  # test-only peek at the shared httpx client
            captured.append((str(http.base_url).rstrip("/"), document_base_url))
            super().__init__(
                client, allowed_tenant_ids, document_base_url=document_base_url
            )

    monkeypatch.setattr("m365_agent.app.CwydTurnHandler", _RecordingHandler)
    return captured


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    _configure_agent_env(monkeypatch)
    with TestClient(create_app()) as test_client:
        yield test_client
    get_m365_agent_settings.cache_clear()


def test_health_is_unauthenticated(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_messages_requires_bot_framework_token(client: TestClient) -> None:
    response = client.post(
        "/api/messages",
        json={"type": "message", "text": "hi", "channelId": "msteams"},
    )

    assert response.status_code == 401


def test_messages_rejects_invalid_token(client: TestClient) -> None:
    response = client.post(
        "/api/messages",
        json={"type": "message", "text": "hi", "channelId": "msteams"},
        headers={"Authorization": "Bearer not-a-jwt"},
    )

    assert response.status_code == 401


def test_agent_configuration_uses_managed_identity(client: TestClient) -> None:
    config = client.app.state.agent_configuration  # type: ignore[attr-defined]

    assert config.CLIENT_ID == "00000000-0000-0000-0000-0000000000aa"
    assert config.AUTH_TYPE == "UserManagedIdentity"


def test_citation_links_use_document_base_url_while_calls_use_backend_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _configure_agent_env(monkeypatch)
    monkeypatch.setenv("CWYD_M365_AGENT_DOCUMENT_BASE_URL", "https://frontend.test")
    captured = _capture_handler_wiring(monkeypatch)

    with TestClient(create_app()):
        pass
    get_m365_agent_settings.cache_clear()

    assert captured == [("https://backend.test", "https://frontend.test")]


def test_citation_links_fall_back_to_backend_url_when_document_base_url_unset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _configure_agent_env(monkeypatch)
    monkeypatch.delenv("CWYD_M365_AGENT_DOCUMENT_BASE_URL", raising=False)
    captured = _capture_handler_wiring(monkeypatch)

    with TestClient(create_app()):
        pass
    get_m365_agent_settings.cache_clear()

    assert captured == [("https://backend.test", "https://backend.test")]
