"""Publish the Microsoft 365 app package to the Teams org catalog and install it.

Run by the ``azd`` postprovision hook after the agent infrastructure exists.
It signs in as the deploying admin (delegated, interactive; no stored
secrets), then:

1. removes any copy of the app the user uploaded by hand (``sideloaded``),
   which the catalog version replaces;
2. publishes the package to the tenant's Teams app catalog -- creating the
   catalog entry on first run, adding a new app definition when the names or
   descriptions changed, and doing nothing when the catalog is current;
3. installs the catalog app for the signed-in user, or upgrades their install
   to the latest definition.

The catalog entry is visible to other users only as far as the tenant's
Teams app-permission policies allow; nothing is pushed to anyone else.

Usage::

    python -m m365_agent.publish --bot-app-id <BOT_APP_ID> --tenant-id <TENANT_ID>

Every option falls back to the matching ``azd`` env value (see ``main``).
"""

import argparse
import json
import logging
import os
import sys
import time
from collections.abc import Callable
from enum import StrEnum
from pathlib import Path
from typing import Any, TypeVar, cast

import httpx
from azure.core.credentials import TokenCredential
from azure.identity import (
    AuthenticationRecord,
    DeviceCodeCredential,
    InteractiveBrowserCredential,
    TokenCachePersistenceOptions,
)
from pydantic import BaseModel, ConfigDict, Field

from m365_agent.manifest import (
    BOT_APP_ID_ENV,
    PackageOptions,
    build_app_package,
    render_manifest,
)

logger = logging.getLogger(__name__)

GRAPH_URL = "https://graph.microsoft.com/v1.0"
# "Microsoft Graph Command Line Tools": Microsoft's first-party public client,
# the same one Microsoft Graph PowerShell signs in with.
GRAPH_CLI_CLIENT_ID = "14d82eec-204b-4c2f-b7e8-296a70dab67e"
GRAPH_SCOPES = (
    "https://graph.microsoft.com/AppCatalog.ReadWrite.All",
    "https://graph.microsoft.com/TeamsAppInstallation.ReadWriteSelfForUser",
)
DEFAULT_VERSION = "1.0.0"
DEFAULT_OUTPUT = Path("dist") / "m365_agent" / "m365-agent-catalog.zip"
TOKEN_CACHE_NAME = "cwyd-m365-publish"
AUTH_RECORD_NAME = "m365-publish-auth.json"
INSTALL_ATTEMPTS = 4
INSTALL_RETRY_SECONDS = 10.0

_ModelT = TypeVar("_ModelT", bound=BaseModel)


class DistributionMethod(StrEnum):
    """How a Teams app reached the tenant (Graph ``teamsApp.distributionMethod``)."""

    ORGANIZATION = "organization"
    SIDELOADED = "sideloaded"
    STORE = "store"


class PublishingState(StrEnum):
    """Graph ``teamsAppDefinition.publishingState``."""

    PUBLISHED = "published"
    SUBMITTED = "submitted"
    REJECTED = "rejected"


class PublishAction(StrEnum):
    """What happened to the org catalog entry."""

    CREATED = "created"
    UPDATED = "updated"
    UNCHANGED = "unchanged"
    SUBMITTED_FOR_REVIEW = "submitted_for_review"


class InstallAction(StrEnum):
    """What happened to the signed-in user's install."""

    INSTALLED = "installed"
    UPGRADED = "upgraded"
    CURRENT = "current"
    SKIPPED = "skipped"


class AppDefinition(BaseModel):
    """One published version of a catalog app (Graph ``teamsAppDefinition``)."""

    model_config = ConfigDict(frozen=True, extra="ignore", populate_by_name=True)

    version: str
    display_name: str | None = Field(default=None, alias="displayName")
    short_description: str | None = Field(default=None, alias="shortDescription")
    description: str | None = None
    publishing_state: str | None = Field(default=None, alias="publishingState")


class CatalogApp(BaseModel):
    """A Teams app known to the tenant (Graph ``teamsApp``)."""

    model_config = ConfigDict(frozen=True, extra="ignore", populate_by_name=True)

    id: str
    external_id: str | None = Field(default=None, alias="externalId")
    distribution_method: str | None = Field(default=None, alias="distributionMethod")
    app_definitions: list[AppDefinition] = Field(
        default_factory=list[AppDefinition], alias="appDefinitions"
    )

    def latest(self) -> AppDefinition | None:
        """The highest-versioned definition, if any."""
        if not self.app_definitions:
            return None
        return max(self.app_definitions, key=lambda d: parse_version(d.version))


class InstalledApp(BaseModel):
    """An app installed in a user's personal scope (Graph ``userScopeTeamsAppInstallation``)."""

    model_config = ConfigDict(frozen=True, extra="ignore", populate_by_name=True)

    id: str
    teams_app: CatalogApp = Field(alias="teamsApp")
    teams_app_definition: AppDefinition | None = Field(
        default=None, alias="teamsAppDefinition"
    )


class ManifestSummary(BaseModel):
    """The manifest fields Graph echoes back on an app definition."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    display_name: str
    short_description: str
    description: str


class PublishResult(BaseModel):
    """Outcome of one publish-and-install run."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    app_id: str
    version: str
    publish: PublishAction
    install: InstallAction
    removed_sideloaded: int


def parse_version(version: str) -> tuple[int, int, int]:
    """Parse a Teams ``major.minor.patch`` manifest version."""
    parts = [int(part) for part in version.split(".")]
    padded = (parts + [0, 0, 0])[:3]
    return (padded[0], padded[1], padded[2])


def choose_version(latest: str | None, requested: str | None) -> str:
    """Version for a new definition: the requested one if it moves forward,
    otherwise the latest catalog version with its patch bumped."""
    if latest is None:
        return requested or DEFAULT_VERSION
    if requested and parse_version(requested) > parse_version(latest):
        return requested
    major, minor, patch = parse_version(latest)
    return f"{major}.{minor}.{patch + 1}"


def summarize_manifest(options: PackageOptions) -> ManifestSummary:
    """Read back the user-visible names and descriptions a package carries."""
    manifest = cast(dict[str, Any], json.loads(render_manifest(options)))
    name = cast(dict[str, str], manifest["name"])
    description = cast(dict[str, str], manifest["description"])
    return ManifestSummary(
        display_name=name["short"],
        short_description=description["short"],
        description=description["full"],
    )


def needs_publish(
    latest: AppDefinition | None,
    summary: ManifestSummary,
    *,
    requested_version: str | None,
    force: bool,
) -> bool:
    """Whether the catalog needs a new definition for this package."""
    if latest is None or force:
        return True
    if requested_version and parse_version(requested_version) > parse_version(
        latest.version
    ):
        return True
    return (latest.display_name, latest.short_description, latest.description) != (
        summary.display_name,
        summary.short_description,
        summary.description,
    )


class GraphClient:
    """The handful of Microsoft Graph Teams-app calls the publish flow needs."""

    def __init__(self, http: httpx.Client) -> None:
        self._http = http

    def _request(
        self,
        method: str,
        path: str,
        *,
        operation: str,
        params: httpx.QueryParams | None = None,
        content: bytes | None = None,
        json_body: object = None,
        headers: httpx.Headers | None = None,
    ) -> httpx.Response:
        try:
            response = self._http.request(
                method,
                path,
                params=params,
                content=content,
                json=json_body,
                headers=headers,
            )
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            logger.exception(
                "microsoft graph request failed",
                extra={
                    "operation": operation,
                    "provider": "microsoft_graph",
                    "path": path,
                    "status_code": exc.response.status_code,
                    "graph_error": exc.response.text[:1000],
                },
            )
            raise
        except httpx.HTTPError:
            logger.exception(
                "microsoft graph request failed",
                extra={
                    "operation": operation,
                    "provider": "microsoft_graph",
                    "path": path,
                },
            )
            raise
        return response

    def _list(
        self,
        path: str,
        params: httpx.QueryParams,
        model: type[_ModelT],
        *,
        operation: str,
    ) -> list[_ModelT]:
        items: list[_ModelT] = []
        next_url: str | None = path
        next_params: httpx.QueryParams | None = params
        while next_url is not None:
            page = cast(
                dict[str, Any],
                self._request(
                    "GET", next_url, operation=operation, params=next_params
                ).json(),
            )
            items.extend(
                model.model_validate(raw)
                for raw in cast(list[Any], page.get("value", []))
            )
            next_url = cast(str | None, page.get("@odata.nextLink"))
            next_params = None
        return items

    def find_catalog_app(self, external_id: str) -> CatalogApp | None:
        apps = self._list(
            "/appCatalogs/teamsApps",
            httpx.QueryParams(
                {
                    "$filter": (
                        f"distributionMethod eq '{DistributionMethod.ORGANIZATION}'"
                        f" and externalId eq '{external_id}'"
                    ),
                    "$expand": "appDefinitions",
                }
            ),
            CatalogApp,
            operation="find_catalog_app",
        )
        return apps[0] if apps else None

    def create_catalog_app(self, package: bytes) -> CatalogApp:
        response = self._request(
            "POST",
            "/appCatalogs/teamsApps",
            operation="create_catalog_app",
            content=package,
            headers=httpx.Headers({"Content-Type": "application/zip"}),
        )
        return CatalogApp.model_validate(response.json())

    def add_app_definition(self, app_id: str, package: bytes) -> AppDefinition | None:
        response = self._request(
            "POST",
            f"/appCatalogs/teamsApps/{app_id}/appDefinitions",
            operation="add_app_definition",
            content=package,
            headers=httpx.Headers({"Content-Type": "application/zip"}),
        )
        if response.status_code == 204 or not response.content:
            return None
        return AppDefinition.model_validate(response.json())

    def list_installed(self) -> list[InstalledApp]:
        return self._list(
            "/me/teamwork/installedApps",
            httpx.QueryParams({"$expand": "teamsApp,teamsAppDefinition"}),
            InstalledApp,
            operation="list_installed",
        )

    def install(self, app_id: str) -> None:
        self._request(
            "POST",
            "/me/teamwork/installedApps",
            operation="install",
            json_body={
                "teamsApp@odata.bind": f"{GRAPH_URL}/appCatalogs/teamsApps/{app_id}"
            },
        )

    def upgrade(self, installation_id: str) -> None:
        self._request(
            "POST",
            f"/me/teamwork/installedApps/{installation_id}/upgrade",
            operation="upgrade",
        )

    def uninstall(self, installation_id: str) -> None:
        self._request(
            "DELETE",
            f"/me/teamwork/installedApps/{installation_id}",
            operation="uninstall",
        )


def _package_bytes(
    options: PackageOptions, *, icon_dir: Path | None, output: Path
) -> bytes:
    return build_app_package(options, output, icon_dir=icon_dir).read_bytes()


def _install_with_retry(
    graph: GraphClient, app_id: str, sleep: Callable[[float], None]
) -> None:
    # A freshly created catalog app can take a few seconds to become installable.
    for attempt in range(1, INSTALL_ATTEMPTS + 1):
        try:
            graph.install(app_id)
            return
        except httpx.HTTPStatusError as exc:
            retryable = exc.response.status_code in (404, 409)
            if not retryable or attempt == INSTALL_ATTEMPTS:
                raise
            logger.warning(
                "catalog app not installable yet; retrying",
                extra={"operation": "install", "attempt": attempt, "app_id": app_id},
            )
            sleep(INSTALL_RETRY_SECONDS)


def publish_and_install(
    graph: GraphClient,
    options: PackageOptions,
    *,
    icon_dir: Path | None = None,
    output: Path = DEFAULT_OUTPUT,
    requested_version: str | None = None,
    force: bool = False,
    sleep: Callable[[float], None] = time.sleep,
) -> PublishResult:
    """Make the org catalog and the signed-in user's install match `options`.

    `options.version` is ignored; the published version is chosen from the
    catalog (see :func:`choose_version`).
    """
    external_id = options.bot_app_id
    installed = graph.list_installed()

    removed = 0
    for install in installed:
        if (
            install.teams_app.external_id == external_id
            and install.teams_app.distribution_method == DistributionMethod.SIDELOADED
        ):
            graph.uninstall(install.id)
            removed += 1

    app = graph.find_catalog_app(external_id)
    latest = app.latest() if app is not None else None
    summary = summarize_manifest(options)

    if needs_publish(latest, summary, requested_version=requested_version, force=force):
        version = choose_version(
            latest.version if latest is not None else None, requested_version
        )
        package = _package_bytes(
            options.model_copy(update={"version": version}),
            icon_dir=icon_dir,
            output=output,
        )
        if app is None:
            app = graph.create_catalog_app(package)
            action = PublishAction.CREATED
        else:
            definition = graph.add_app_definition(app.id, package)
            submitted = (
                definition is not None
                and definition.publishing_state == PublishingState.SUBMITTED
            )
            action = (
                PublishAction.SUBMITTED_FOR_REVIEW
                if submitted
                else PublishAction.UPDATED
            )
    else:
        if app is None or latest is None:
            raise RuntimeError("an unchanged catalog app must already be published")
        version = latest.version
        action = PublishAction.UNCHANGED

    if action == PublishAction.SUBMITTED_FOR_REVIEW:
        return PublishResult(
            app_id=app.id,
            version=version,
            publish=action,
            install=InstallAction.SKIPPED,
            removed_sideloaded=removed,
        )

    current = next(
        (i for i in installed if i.teams_app.id == app.id),
        None,
    )
    if current is None:
        _install_with_retry(graph, app.id, sleep)
        install_action = InstallAction.INSTALLED
    elif current.teams_app_definition is None or parse_version(
        current.teams_app_definition.version
    ) < parse_version(version):
        graph.upgrade(current.id)
        install_action = InstallAction.UPGRADED
    else:
        install_action = InstallAction.CURRENT

    return PublishResult(
        app_id=app.id,
        version=version,
        publish=action,
        install=install_action,
        removed_sideloaded=removed,
    )


def build_credential(
    tenant_id: str, *, auth_record_path: Path | None, device_code: bool
) -> TokenCredential:
    """Delegated Graph credential for the deploying admin.

    The token cache is persisted under a fixed name and, when
    `auth_record_path` is given, the account is remembered there so later
    runs sign in silently.
    """
    cache = TokenCachePersistenceOptions(name=TOKEN_CACHE_NAME)
    record = (
        AuthenticationRecord.deserialize(auth_record_path.read_text(encoding="utf-8"))
        if auth_record_path is not None and auth_record_path.is_file()
        else None
    )
    credential: InteractiveBrowserCredential | DeviceCodeCredential
    if device_code:
        credential = DeviceCodeCredential(
            client_id=GRAPH_CLI_CLIENT_ID,
            tenant_id=tenant_id,
            cache_persistence_options=cache,
            authentication_record=record,
        )
    else:
        credential = InteractiveBrowserCredential(
            client_id=GRAPH_CLI_CLIENT_ID,
            tenant_id=tenant_id,
            cache_persistence_options=cache,
            authentication_record=record,
        )
    if record is None and auth_record_path is not None:
        new_record = credential.authenticate(scopes=list(GRAPH_SCOPES))
        auth_record_path.parent.mkdir(parents=True, exist_ok=True)
        auth_record_path.write_text(new_record.serialize(), encoding="utf-8")
    return credential


def _env_flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes"}


def _env_value(name: str) -> str | None:
    value = os.environ.get(name, "").strip()
    return value or None


def _auth_record_path() -> Path | None:
    env_name = _env_value("AZURE_ENV_NAME")
    return Path(".azure") / env_name / AUTH_RECORD_NAME if env_name else None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Publish the CWYD Microsoft 365 agent to the Teams org catalog and "
            "install it for the signed-in user."
        )
    )
    parser.add_argument("--bot-app-id", default=_env_value(BOT_APP_ID_ENV) or "")
    parser.add_argument("--tenant-id", default=_env_value("AZURE_TENANT_ID") or "")
    parser.add_argument("--short-name", default=_env_value("M365_AGENT_SHORT_NAME"))
    parser.add_argument("--full-name", default=_env_value("M365_AGENT_FULL_NAME"))
    icon_dir_override = _env_value("M365_AGENT_ICON_DIR")
    parser.add_argument(
        "--icon-dir",
        type=Path,
        default=Path(icon_dir_override) if icon_dir_override else None,
        help="Folder with color.png + outline.png (defaults to the persona's icons).",
    )
    parser.add_argument("--version", default=_env_value("M365_AGENT_APP_VERSION"))
    parser.add_argument(
        "--force",
        action="store_true",
        default=_env_flag("M365_AGENT_FORCE_PUBLISH"),
        help="Publish a new definition even when names/descriptions are unchanged (e.g. new icons).",
    )
    parser.add_argument(
        "--device-code",
        action="store_true",
        default=_env_flag("M365_AGENT_PUBLISH_DEVICE_CODE"),
        help="Sign in with a device code instead of a browser window.",
    )
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args(argv)

    tenant_id = str(args.tenant_id).strip()
    if not tenant_id:
        parser.error("--tenant-id (or AZURE_TENANT_ID) is required")
    options = PackageOptions(
        bot_app_id=str(args.bot_app_id).strip(),
        short_name=cast(str | None, args.short_name),
        full_name=cast(str | None, args.full_name),
    )
    credential = build_credential(
        tenant_id,
        auth_record_path=_auth_record_path(),
        device_code=bool(args.device_code),
    )
    token = credential.get_token(*GRAPH_SCOPES).token
    with httpx.Client(
        base_url=GRAPH_URL,
        headers={"Authorization": f"Bearer {token}"},
        timeout=60.0,
    ) as http:
        result = publish_and_install(
            GraphClient(http),
            options,
            icon_dir=cast(Path | None, args.icon_dir),
            output=cast(Path, args.out),
            requested_version=cast(str | None, args.version),
            force=bool(args.force),
        )
    sys.stdout.write(
        f"Teams app {result.version}: catalog {result.publish}, "
        f"your install {result.install}"
        + (
            f", removed {result.removed_sideloaded} hand-uploaded copy"
            if result.removed_sideloaded
            else ""
        )
        + ".\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
