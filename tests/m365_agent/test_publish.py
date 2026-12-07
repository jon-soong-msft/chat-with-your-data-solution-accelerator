"""Tests for src/m365_agent/publish.py (Graph calls via httpx.MockTransport)."""

import io
import json
import logging
import zipfile
from pathlib import Path

import httpx
import pytest

from m365_agent.manifest import PackageOptions
from m365_agent.publish import (
    GRAPH_URL,
    AppDefinition,
    CatalogApp,
    GraphClient,
    InstallAction,
    ManifestSummary,
    PublishAction,
    PublishResult,
    choose_version,
    needs_publish,
    publish_and_install,
    summarize_manifest,
)

_BOT_ID = "11111111-2222-3333-4444-555555555555"
_CATALOG_ID = "cat-app-1"
_OPTIONS = PackageOptions(
    bot_app_id=_BOT_ID,
    short_name="Northwind Assistant",
    full_name="Northwind Knowledge Assistant",
)


class FakeGraph:
    """Minimal in-memory model of the Graph Teams app endpoints."""

    def __init__(
        self,
        *,
        catalog_versions: list[tuple[str, str]] | None = None,
        installed_version: str | None = None,
        sideloaded: bool = False,
        submit_for_review: bool = False,
        install_not_ready: int = 0,
    ) -> None:
        self.catalog: list[dict[str, str]] = [
            {
                "version": v,
                "displayName": name,
                "shortDescription": "s",
                "description": "d",
            }
            for v, name in (catalog_versions or [])
        ]
        self.catalog_exists = catalog_versions is not None
        self.installed_version = installed_version
        self.sideloaded = sideloaded
        self.submit_for_review = submit_for_review
        self.install_not_ready = install_not_ready
        self.calls: list[str] = []
        self.published_versions: list[str] = []

    def _installed(self) -> list[dict[str, object]]:
        apps: list[dict[str, object]] = [
            {
                "id": "inst-other",
                "teamsApp": {
                    "id": "other",
                    "externalId": "x",
                    "distributionMethod": "store",
                },
            }
        ]
        if self.sideloaded:
            apps.append(
                {
                    "id": "inst-side",
                    "teamsApp": {
                        "id": "side-app",
                        "externalId": _BOT_ID,
                        "distributionMethod": "sideloaded",
                    },
                    "teamsAppDefinition": {"version": "1.0.3"},
                }
            )
        if self.installed_version is not None:
            apps.append(
                {
                    "id": "inst-cat",
                    "teamsApp": {
                        "id": _CATALOG_ID,
                        "externalId": _BOT_ID,
                        "distributionMethod": "organization",
                    },
                    "teamsAppDefinition": {"version": self.installed_version},
                }
            )
        return apps

    @staticmethod
    def _version_in(request: httpx.Request) -> str:
        with zipfile.ZipFile(io.BytesIO(request.content)) as archive:
            return json.loads(archive.read("manifest.json"))["version"]

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/v1.0")
        self.calls.append(f"{request.method} {path}")
        if request.method == "GET" and path == "/me/teamwork/installedApps":
            assert request.url.params["$expand"] == "teamsApp,teamsAppDefinition"
            return httpx.Response(200, json={"value": self._installed()})
        if (
            request.method == "DELETE"
            and path == "/me/teamwork/installedApps/inst-side"
        ):
            self.sideloaded = False
            return httpx.Response(204)
        if request.method == "GET" and path == "/appCatalogs/teamsApps":
            assert f"externalId eq '{_BOT_ID}'" in request.url.params["$filter"]
            assert (
                "distributionMethod eq 'organization'" in request.url.params["$filter"]
            )
            if not self.catalog_exists:
                return httpx.Response(200, json={"value": []})
            return httpx.Response(
                200,
                json={
                    "value": [
                        {
                            "id": _CATALOG_ID,
                            "externalId": _BOT_ID,
                            "distributionMethod": "organization",
                            "appDefinitions": self.catalog,
                        }
                    ]
                },
            )
        if request.method == "POST" and path == "/appCatalogs/teamsApps":
            assert request.headers["Content-Type"] == "application/zip"
            self.published_versions.append(self._version_in(request))
            self.catalog_exists = True
            return httpx.Response(
                201,
                json={
                    "id": _CATALOG_ID,
                    "externalId": _BOT_ID,
                    "distributionMethod": "organization",
                },
            )
        if (
            request.method == "POST"
            and path == f"/appCatalogs/teamsApps/{_CATALOG_ID}/appDefinitions"
        ):
            self.published_versions.append(self._version_in(request))
            if self.submit_for_review:
                return httpx.Response(
                    201,
                    json={
                        "version": self.published_versions[-1],
                        "publishingState": "submitted",
                    },
                )
            return httpx.Response(204)
        if request.method == "POST" and path == "/me/teamwork/installedApps":
            if self.install_not_ready:
                self.install_not_ready -= 1
                return httpx.Response(404, json={"error": {"code": "NotFound"}})
            body = json.loads(request.content)
            assert body == {
                "teamsApp@odata.bind": f"{GRAPH_URL}/appCatalogs/teamsApps/{_CATALOG_ID}"
            }
            return httpx.Response(201)
        if (
            request.method == "POST"
            and path == "/me/teamwork/installedApps/inst-cat/upgrade"
        ):
            return httpx.Response(204)
        return httpx.Response(
            500, json={"error": {"code": "Unexpected", "message": path}}
        )


def _graph(fake: FakeGraph) -> GraphClient:
    return GraphClient(
        httpx.Client(base_url=GRAPH_URL, transport=httpx.MockTransport(fake.handler))
    )


def _run(fake: FakeGraph, tmp_path: Path, *, force: bool = False) -> PublishResult:
    return publish_and_install(
        _graph(fake),
        _OPTIONS,
        output=tmp_path / "pkg.zip",
        force=force,
        sleep=lambda _s: None,
    )


def _current_summary() -> ManifestSummary:
    return summarize_manifest(_OPTIONS)


def test_first_run_replaces_sideloaded_copy_publishes_and_installs(
    tmp_path: Path,
) -> None:
    fake = FakeGraph(sideloaded=True)

    result = _run(fake, tmp_path)

    assert result.publish is PublishAction.CREATED
    assert result.install is InstallAction.INSTALLED
    assert result.removed_sideloaded == 1
    assert fake.published_versions == ["1.0.0"]
    assert fake.calls.index(
        "DELETE /me/teamwork/installedApps/inst-side"
    ) < fake.calls.index("POST /appCatalogs/teamsApps")


def test_unchanged_catalog_and_current_install_make_no_writes(tmp_path: Path) -> None:
    summary = _current_summary()
    fake = FakeGraph(
        catalog_versions=[("1.0.4", summary.display_name)], installed_version="1.0.4"
    )
    fake.catalog[0].update(
        shortDescription=summary.short_description, description=summary.description
    )

    result = _run(fake, tmp_path)

    assert result.publish is PublishAction.UNCHANGED
    assert result.install is InstallAction.CURRENT
    assert result.version == "1.0.4"
    assert [c for c in fake.calls if not c.startswith("GET")] == []


def test_renamed_app_publishes_next_patch_and_upgrades_install(tmp_path: Path) -> None:
    fake = FakeGraph(
        catalog_versions=[("1.0.2", "Old Name"), ("1.0.4", "Old Name")],
        installed_version="1.0.4",
    )

    result = _run(fake, tmp_path)

    assert result.publish is PublishAction.UPDATED
    assert result.install is InstallAction.UPGRADED
    assert fake.published_versions == ["1.0.5"]
    assert "POST /me/teamwork/installedApps/inst-cat/upgrade" in fake.calls


def test_definition_awaiting_review_skips_install(tmp_path: Path) -> None:
    fake = FakeGraph(catalog_versions=[("1.0.0", "Old Name")], submit_for_review=True)

    result = _run(fake, tmp_path)

    assert result.publish is PublishAction.SUBMITTED_FOR_REVIEW
    assert result.install is InstallAction.SKIPPED
    assert not any(c.startswith("POST /me/") for c in fake.calls)


def test_install_retries_while_new_catalog_app_propagates(tmp_path: Path) -> None:
    fake = FakeGraph(install_not_ready=2)

    result = _run(fake, tmp_path)

    assert result.install is InstallAction.INSTALLED
    assert fake.calls.count("POST /me/teamwork/installedApps") == 3


def test_force_republishes_identical_package(tmp_path: Path) -> None:
    summary = _current_summary()
    fake = FakeGraph(
        catalog_versions=[("2.1.0", summary.display_name)], installed_version="2.1.0"
    )
    fake.catalog[0].update(
        shortDescription=summary.short_description, description=summary.description
    )

    result = _run(fake, tmp_path, force=True)

    assert fake.published_versions == ["2.1.1"]
    assert result.install is InstallAction.UPGRADED


def test_graph_errors_are_logged_with_the_graph_payload_and_reraised(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    def failing(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            403, json={"error": {"code": "Forbidden", "message": "no admin"}}
        )

    graph = GraphClient(
        httpx.Client(base_url=GRAPH_URL, transport=httpx.MockTransport(failing))
    )
    caplog.set_level(logging.ERROR, logger="m365_agent.publish")

    with pytest.raises(httpx.HTTPStatusError):
        publish_and_install(graph, _OPTIONS, output=tmp_path / "pkg.zip")

    (record,) = caplog.records
    assert record.operation == "list_installed"  # type: ignore[attr-defined]
    assert record.status_code == 403  # type: ignore[attr-defined]
    assert "no admin" in record.graph_error  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    ("latest", "requested", "expected"),
    [
        (None, None, "1.0.0"),
        (None, "1.2.0", "1.2.0"),
        ("1.0.4", None, "1.0.5"),
        ("1.0.4", "1.0.3", "1.0.5"),
        ("1.0.4", "2.0.0", "2.0.0"),
        ("1.2", None, "1.2.1"),
    ],
)
def test_choose_version_always_moves_forward(
    latest: str | None, requested: str | None, expected: str
) -> None:
    assert choose_version(latest, requested) == expected


def test_needs_publish_compares_user_visible_fields() -> None:
    summary = ManifestSummary(display_name="A", short_description="s", description="d")
    same = AppDefinition(
        version="1.0.0", displayName="A", shortDescription="s", description="d"
    )

    assert needs_publish(None, summary, requested_version=None, force=False)
    assert not needs_publish(same, summary, requested_version=None, force=False)
    assert needs_publish(same, summary, requested_version="1.0.1", force=False)
    assert needs_publish(same, summary, requested_version=None, force=True)
    renamed = same.model_copy(update={"display_name": "B"})
    assert needs_publish(renamed, summary, requested_version=None, force=False)


def test_catalog_app_latest_uses_semantic_order() -> None:
    app = CatalogApp.model_validate(
        {"id": "x", "appDefinitions": [{"version": "1.0.9"}, {"version": "1.0.10"}]}
    )
    latest = app.latest()
    assert latest is not None and latest.version == "1.0.10"


def test_summary_reflects_branding_options() -> None:
    summary = _current_summary()
    assert summary.display_name == "Northwind Assistant"
    assert "copilot" not in summary.short_description.lower()
