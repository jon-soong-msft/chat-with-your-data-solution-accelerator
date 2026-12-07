"""Tests for `backend.core.persona` (persona package loading)."""

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from backend.core.persona import (
    REPO_PERSONAS_DIR,
    PersonaNotFoundError,
    PersonaToken,
    active_persona,
    fill_tokens,
    load_persona,
    resolve_persona_location,
)
from backend.core.settings import DEFAULT_PERSONA_ID, PersonaSettings


def _default_raw() -> dict[str, Any]:
    text = (REPO_PERSONAS_DIR / DEFAULT_PERSONA_ID / "persona.json").read_text(
        encoding="utf-8"
    )
    return json.loads(text)


def _write(root: Path, persona_id: str, raw: dict[str, Any]) -> Path:
    folder = root / persona_id
    (folder / "assets").mkdir(parents=True)
    (folder / "persona.json").write_text(json.dumps(raw), encoding="utf-8")
    return folder


# ---------------------------------------------------------------------------
# Selection
# ---------------------------------------------------------------------------


def test_settings_default_to_the_default_persona() -> None:
    settings = PersonaSettings()
    assert settings.persona == DEFAULT_PERSONA_ID
    assert settings.personas_dir is None


def test_settings_treat_a_blank_persona_as_the_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CWYD_PERSONA", "  ")
    monkeypatch.setenv("CWYD_PERSONAS_DIR", "")
    settings = PersonaSettings()
    assert settings.persona == DEFAULT_PERSONA_ID
    assert settings.personas_dir is None


def test_settings_reject_an_unsafe_persona_id(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CWYD_PERSONA", "../secrets")
    with pytest.raises(ValidationError):
        PersonaSettings()


def test_location_follows_the_environment(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("CWYD_PERSONA", "northwind")
    monkeypatch.setenv("CWYD_PERSONAS_DIR", str(tmp_path))
    assert resolve_persona_location() == ("northwind", tmp_path / "northwind")


def test_location_defaults_to_the_repository_personas() -> None:
    assert resolve_persona_location() == (
        DEFAULT_PERSONA_ID,
        REPO_PERSONAS_DIR / DEFAULT_PERSONA_ID,
    )


def test_location_rejects_an_unsafe_explicit_id() -> None:
    with pytest.raises(ValueError, match="lowercase letters"):
        resolve_persona_location("Bad/Id")


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


def test_every_repository_persona_loads_with_its_icons() -> None:
    folders = sorted(path.parent for path in REPO_PERSONAS_DIR.glob("*/persona.json"))
    assert REPO_PERSONAS_DIR / DEFAULT_PERSONA_ID in folders
    for folder in folders:
        package = load_persona(folder.name)
        assert package.id == folder.name
        assert package.asset(package.persona.m365.color_icon).is_file()
        assert package.asset(package.persona.m365.outline_icon).is_file()


def test_active_persona_is_the_default_in_tests() -> None:
    assert active_persona().id == DEFAULT_PERSONA_ID


def test_tokens_are_filled_from_the_names(tmp_path: Path) -> None:
    raw = _default_raw()
    raw["assistant"]["name"] = "Zed"
    raw["organization"]["name"] = "Northwind"
    raw["assistant"]["profile"] = ["- You are **{assistant}** of {organization}."]
    raw["m365"]["shortName"] = "{organization} Helper"
    _write(tmp_path, "northwind", raw)

    persona = load_persona("northwind", tmp_path).persona

    assert persona.assistant.profile == ("- You are **Zed** of Northwind.",)
    assert persona.m365.short_name == "Northwind Helper"


def test_fill_tokens_replaces_both_tokens() -> None:
    text = f"{PersonaToken.ASSISTANT} works at {PersonaToken.ORGANIZATION}."
    assert fill_tokens(text, assistant="Ava", organization="Contoso") == (
        "Ava works at Contoso."
    )


def test_missing_persona_raises_not_found(tmp_path: Path) -> None:
    with pytest.raises(PersonaNotFoundError, match="CWYD_PERSONA"):
        load_persona("absent", tmp_path)


def test_web_only_sections_are_not_validated_here(tmp_path: Path) -> None:
    raw = _default_raw()
    raw["office"] = {"anything": "the web app validates this"}
    _write(tmp_path, "loose", raw)
    assert load_persona("loose", tmp_path).persona.organization.name


@pytest.mark.parametrize(
    ("section", "field", "value"),
    [
        ("m365", "shortName", "A name much longer than thirty chars"),
        ("m365", "accentColor", "teal"),
        ("m365", "colorIcon", "../color.png"),
        ("assistant", "profile", []),
        ("deployment", "env", {"enable-thing": "true"}),
    ],
)
def test_invalid_consumed_fields_are_rejected(
    tmp_path: Path, section: str, field: str, value: object
) -> None:
    raw = _default_raw()
    raw[section][field] = value
    _write(tmp_path, "broken", raw)
    with pytest.raises(ValidationError):
        load_persona("broken", tmp_path)


def test_asset_paths_cannot_escape_the_package(tmp_path: Path) -> None:
    _write(tmp_path, "safe", _default_raw())
    package = load_persona("safe", tmp_path)
    with pytest.raises(ValueError):
        package.asset("assets/../persona.json")
    with pytest.raises(ValueError):
        package.asset("persona.json")


def test_deployment_env_keeps_empty_values(tmp_path: Path) -> None:
    raw = _default_raw()
    raw["deployment"]["env"] = {"CWYD_WEB_SEARCH_ALLOWED_DOMAINS": ""}
    _write(tmp_path, "env", raw)
    env = load_persona("env", tmp_path).persona.deployment.env
    assert env == {"CWYD_WEB_SEARCH_ALLOWED_DOMAINS": ""}
