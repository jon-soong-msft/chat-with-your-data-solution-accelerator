"""Tests for `m365_agent.settings`."""

from collections.abc import Iterator

import pytest
from pydantic import ValidationError

from m365_agent.settings import M365AgentSettings, get_m365_agent_settings


@pytest.fixture(autouse=True)
def _clear_settings_cache() -> Iterator[None]:
    get_m365_agent_settings.cache_clear()
    yield
    get_m365_agent_settings.cache_clear()


def test_reads_prefixed_env_and_strips_trailing_slash(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://backend.example.com/")
    monkeypatch.setenv("CWYD_M365_AGENT_REQUEST_TIMEOUT_SECONDS", "45")

    settings = get_m365_agent_settings()

    assert settings.backend_url == "https://backend.example.com"
    assert settings.request_timeout_seconds == 45.0


def test_timeout_defaults_when_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "http://localhost:8000")
    monkeypatch.delenv("CWYD_M365_AGENT_REQUEST_TIMEOUT_SECONDS", raising=False)

    assert get_m365_agent_settings().request_timeout_seconds == 120.0


def test_backend_url_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CWYD_M365_AGENT_BACKEND_URL", raising=False)

    with pytest.raises(ValidationError):
        get_m365_agent_settings()


@pytest.mark.parametrize("bad_url", ["backend.example.com", "ftp://x", "https://"])
def test_rejects_non_http_or_relative_backend_url(bad_url: str) -> None:
    with pytest.raises(ValidationError):
        M365AgentSettings(backend_url=bad_url)


def test_rejects_non_positive_timeout() -> None:
    with pytest.raises(ValidationError):
        M365AgentSettings(backend_url="https://x", request_timeout_seconds=0)


def test_document_base_url_reads_prefixed_env_and_strips_trailing_slash(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://backend.internal.test")
    monkeypatch.setenv(
        "CWYD_M365_AGENT_DOCUMENT_BASE_URL", " https://frontend.example.com/ "
    )

    settings = get_m365_agent_settings()

    assert settings.document_base_url == "https://frontend.example.com"
    assert settings.backend_url == "https://backend.internal.test"


def test_resolved_document_base_url_prefers_document_base_url() -> None:
    settings = M365AgentSettings(
        backend_url="https://backend.internal.test",
        document_base_url="https://frontend.example.com",
    )

    assert settings.resolved_document_base_url == "https://frontend.example.com"


@pytest.mark.parametrize("blank", [None, "", "   "])
def test_resolved_document_base_url_falls_back_to_backend_url(
    blank: str | None,
) -> None:
    settings = M365AgentSettings(
        backend_url="https://backend.example.com/", document_base_url=blank
    )

    assert settings.document_base_url is None
    assert settings.resolved_document_base_url == "https://backend.example.com"


def test_blank_document_base_url_env_falls_back_to_backend_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://backend.example.com")
    monkeypatch.setenv("CWYD_M365_AGENT_DOCUMENT_BASE_URL", "")

    assert get_m365_agent_settings().resolved_document_base_url == (
        "https://backend.example.com"
    )


@pytest.mark.parametrize("bad_url", ["frontend.example.com", "ftp://x", "https://"])
def test_rejects_non_http_or_relative_document_base_url(bad_url: str) -> None:
    with pytest.raises(ValidationError):
        M365AgentSettings(backend_url="https://x", document_base_url=bad_url)


def test_ignores_agents_sdk_connection_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://x")
    monkeypatch.setenv(
        "CONNECTIONS__SERVICE_CONNECTION__SETTINGS__AUTHTYPE", "UserManagedIdentity"
    )

    settings = get_m365_agent_settings()

    assert set(settings.model_dump()) == {
        "backend_url",
        "document_base_url",
        "request_timeout_seconds",
        "allowed_tenant_ids",
    }


def test_allowed_tenant_ids_parse_comma_separated_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://x")
    monkeypatch.setenv("CWYD_M365_AGENT_ALLOWED_TENANT_IDS", " A-1 , ,b-2 ")

    assert get_m365_agent_settings().allowed_tenant_ids == ["a-1", "b-2"]


def test_allowed_tenant_ids_default_empty(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CWYD_M365_AGENT_BACKEND_URL", "https://x")
    monkeypatch.delenv("CWYD_M365_AGENT_ALLOWED_TENANT_IDS", raising=False)

    assert get_m365_agent_settings().allowed_tenant_ids == []
