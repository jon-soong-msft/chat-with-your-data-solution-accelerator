"""Tests for `m365_agent.manifest`."""

import json
import re
import zipfile
from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.core.persona import active_persona, load_persona
from m365_agent.manifest import (
    IconSet,
    PackageOptions,
    build_app_package,
    main,
    render_manifest,
)

_BOT_ID = "11111111-2222-3333-4444-555555555555"


def _persona_copy(tmp_path: Path, **m365: str) -> Path:
    """A copy of the active persona with some `m365` fields replaced."""
    source = active_persona().directory
    target = tmp_path / "personas" / "northwind"
    (target / "assets" / "m365").mkdir(parents=True)
    raw = json.loads((source / "persona.json").read_text(encoding="utf-8"))
    raw["m365"].update(m365)
    (target / "persona.json").write_text(json.dumps(raw), encoding="utf-8")
    for icon in ("color.png", "outline.png"):
        (target / "assets" / "m365" / icon).write_bytes(icon.encode())
    return target.parent


def test_package_contains_manifest_and_icons_with_bot_id(tmp_path: Path) -> None:
    out = build_app_package(
        PackageOptions(
            bot_app_id=_BOT_ID, short_name="Contoso Helper", version="1.0.3"
        ),
        tmp_path / "pkg.zip",
    )

    with zipfile.ZipFile(out) as archive:
        assert sorted(archive.namelist()) == [
            "color.png",
            "manifest.json",
            "outline.png",
        ]
        manifest = json.loads(archive.read("manifest.json"))

    assert manifest["id"] == _BOT_ID
    assert manifest["version"] == "1.0.3"
    assert manifest["name"]["short"] == "Contoso Helper"
    assert manifest["bots"][0]["botId"] == _BOT_ID
    assert manifest["bots"][0]["scopes"] == ["personal"]
    assert manifest["copilotAgents"]["customEngineAgents"] == [
        {"id": _BOT_ID, "type": "bot"}
    ]


def test_template_carries_no_real_ids() -> None:
    template = (
        Path(__file__).parents[2]
        / "src"
        / "m365_agent"
        / "app_package"
        / "manifest.template.json"
    ).read_text(encoding="utf-8")

    guids = set(
        re.findall(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", template)
    )
    assert guids == {"00000000-0000-0000-0000-000000000000"}


def test_rendered_manifest_respects_schema_length_limits() -> None:
    manifest = json.loads(render_manifest(PackageOptions(bot_app_id=_BOT_ID)))

    assert len(manifest["developer"]["name"]) <= 32
    assert len(manifest["name"]["short"]) <= 30
    assert len(manifest["name"]["full"]) <= 100
    assert len(manifest["description"]["short"]) <= 80
    assert len(manifest["description"]["full"]) <= 4000


@pytest.mark.parametrize(
    "kwargs",
    [
        {"bot_app_id": "not-a-guid"},
        {"bot_app_id": _BOT_ID, "version": "1.0"},
        {"bot_app_id": _BOT_ID, "short_name": "x" * 31},
    ],
)
def test_rejects_invalid_options(kwargs: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        PackageOptions(**kwargs)  # type: ignore[arg-type]


def test_cli_reads_bot_id_from_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AZURE_M365_AGENT_BOT_APP_ID", _BOT_ID)
    out = tmp_path / "cli.zip"

    assert main(["--out", str(out)]) == 0

    with zipfile.ZipFile(out) as archive:
        assert json.loads(archive.read("manifest.json"))["id"] == _BOT_ID


def test_persona_icons_are_packaged_by_default(tmp_path: Path) -> None:
    icons = IconSet.from_persona(active_persona())
    out = build_app_package(PackageOptions(bot_app_id=_BOT_ID), tmp_path / "pkg.zip")

    with zipfile.ZipFile(out) as archive:
        assert archive.read("color.png") == icons.color.read_bytes()
        assert archive.read("outline.png") == icons.outline.read_bytes()


def test_icon_dir_overrides_the_persona_icons(tmp_path: Path) -> None:
    (tmp_path / "color.png").write_bytes(b"color")
    (tmp_path / "outline.png").write_bytes(b"outline")
    out = build_app_package(
        PackageOptions(bot_app_id=_BOT_ID), tmp_path / "pkg.zip", icon_dir=tmp_path
    )

    with zipfile.ZipFile(out) as archive:
        assert archive.read("color.png") == b"color"
        assert archive.read("outline.png") == b"outline"


def test_manifest_branding_comes_from_the_persona(tmp_path: Path) -> None:
    root = _persona_copy(
        tmp_path,
        shortName="{organization} Helper",
        fullName="Northwind Knowledge Helper",
        shortDescription="Answers from Northwind documents.",
        fullDescription="Ask about Northwind policies.",
        accentColor="#112233",
        developerName="Northwind IT",
    )
    persona = load_persona("northwind", root)
    manifest = json.loads(render_manifest(PackageOptions(bot_app_id=_BOT_ID), persona))

    organization = persona.persona.organization.name
    assert manifest["name"] == {
        "short": f"{organization} Helper",
        "full": "Northwind Knowledge Helper",
    }
    assert manifest["description"] == {
        "short": "Answers from Northwind documents.",
        "full": "Ask about Northwind policies.",
    }
    assert manifest["accentColor"] == "#112233"
    assert manifest["developer"]["name"] == "Northwind IT"


def test_options_override_the_persona_names() -> None:
    manifest = json.loads(
        render_manifest(
            PackageOptions(
                bot_app_id=_BOT_ID,
                short_name="Knowledge Assistant",
                full_name="Contoso Knowledge Assistant",
            )
        )
    )

    assert manifest["name"] == {
        "short": "Knowledge Assistant",
        "full": "Contoso Knowledge Assistant",
    }


def test_default_manifest_uses_the_active_persona_names() -> None:
    m365 = active_persona().persona.m365
    manifest = json.loads(render_manifest(PackageOptions(bot_app_id=_BOT_ID)))

    assert manifest["name"] == {"short": m365.short_name, "full": m365.full_name}


def test_missing_icons_fail_fast(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError, match="outline.png"):
        (tmp_path / "color.png").write_bytes(b"x")
        build_app_package(
            PackageOptions(bot_app_id=_BOT_ID), tmp_path / "x.zip", icon_dir=tmp_path
        )


def test_a_long_full_name_is_too_long_for_the_short_name() -> None:
    with pytest.raises(ValidationError):
        PackageOptions(bot_app_id=_BOT_ID, short_name="Contoso Knowledge Assistant Pro")
