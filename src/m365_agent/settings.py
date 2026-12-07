"""Typed runtime configuration for the Microsoft 365 custom engine agent.

Only adapter-owned values live here. The Microsoft 365 Agents SDK reads its
own service-connection configuration (`CONNECTIONS__SERVICE_CONNECTION__
SETTINGS__*`: auth type, managed-identity client id, tenant id) directly from
the environment, so those keys are deliberately not re-declared.

No secrets: the Bot Service connection authenticates with a user-assigned
managed identity and the CWYD backend is reached over HTTPS.
"""

from functools import lru_cache
from typing import Annotated, cast
from urllib.parse import urlparse

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def _normalize_origin(field: str, value: str) -> str:
    stripped = value.strip()
    parsed = urlparse(stripped)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"{field} must be an absolute http(s) URL, got {value!r}")
    return stripped.rstrip("/")


class M365AgentSettings(BaseSettings):
    """Settings for the custom engine agent container.

    Reads: CWYD_M365_AGENT_BACKEND_URL, CWYD_M365_AGENT_DOCUMENT_BASE_URL,
    CWYD_M365_AGENT_REQUEST_TIMEOUT_SECONDS, CWYD_M365_AGENT_ALLOWED_TENANT_IDS.
    """

    model_config = SettingsConfigDict(env_prefix="CWYD_M365_AGENT_", extra="ignore")

    backend_url: str = Field(
        description=(
            "Base URL the agent calls the CWYD backend on (scheme + host, no "
            "path), e.g. https://ca-backend-<SUFFIX>.internal.<ACA_ENV_DOMAIN>. "
            "Server-to-server only: the backend ingress can be internal to the "
            "Container Apps environment, so a user's browser may not reach it."
        ),
    )
    document_base_url: str | None = Field(
        default=None,
        description=(
            "Browser-reachable origin (scheme + host, no path) used for "
            "citation links to ingested files, e.g. "
            "https://ca-frontend-<SUFFIX>.<ACA_ENV_DOMAIN>, whose /api/* "
            "reverse proxy serves GET /api/files/{filename}. Empty falls back "
            "to backend_url, which is only correct when the backend ingress "
            "is public."
        ),
    )
    request_timeout_seconds: float = Field(
        default=120.0,
        gt=0,
        description="Read timeout for one streamed /api/conversation call.",
    )
    allowed_tenant_ids: Annotated[list[str], NoDecode] = Field(
        default_factory=list,
        description=(
            "Comma-separated Entra tenant ids whose users may use the agent. "
            "Empty allows any tenant (local testing only)."
        ),
    )

    @field_validator("allowed_tenant_ids", mode="before")
    @classmethod
    def _split_tenant_ids(cls, raw: object) -> list[str]:
        if raw is None:
            return []
        if isinstance(raw, str):
            return [item.strip().lower() for item in raw.split(",") if item.strip()]
        if isinstance(raw, list):
            return [
                str(item).strip().lower()
                for item in cast(list[object], raw)
                if str(item).strip()
            ]
        raise ValueError("allowed_tenant_ids must be a comma-separated string")

    @field_validator("backend_url")
    @classmethod
    def _normalize_backend_url(cls, value: str) -> str:
        return _normalize_origin("backend_url", value)

    @field_validator("document_base_url")
    @classmethod
    def _normalize_document_base_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return _normalize_origin("document_base_url", value)

    @property
    def resolved_document_base_url(self) -> str:
        """Origin a user's browser opens for citation links to ingested files."""
        return self.document_base_url or self.backend_url


@lru_cache(maxsize=1)
def get_m365_agent_settings() -> M365AgentSettings:
    """Return the process-wide settings singleton (cache-clearable in tests)."""
    return (
        M365AgentSettings()
    )  # pyright: ignore[reportCallIssue]  # pydantic-settings SDK boundary: required fields are populated from env
