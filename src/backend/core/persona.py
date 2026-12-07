"""Persona packages: the customer-facing identity of a deployment.

A persona package is a folder ``personas/<id>/`` holding ``persona.json`` and
the ``assets/`` it references. It is the one place that names the assistant
and the organization, brands the web app and the Microsoft 365 agent, words
the starter questions and the AI Office, and pins the azd settings the
persona owns. ``CWYD_PERSONA`` selects the folder (default ``default``) and
``CWYD_PERSONAS_DIR`` moves the folder root (the container images set it);
see ``personas/README.md``.

Python reads the sections it consumes: the assistant's prompt ``profile``
(spliced into the default answering prompt by
:mod:`backend.core.agents.presets`), the ``m365`` app branding (read by
:mod:`m365_agent.manifest`) and the ``deployment`` settings. The web app
validates every section at build time (``src/frontend/src/persona/persona.tsx``).
Text may use the ``{assistant}`` and ``{organization}`` tokens; they are
filled once at load.
"""

import json
import re
from enum import StrEnum
from functools import lru_cache
from pathlib import Path
from typing import Annotated, cast

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from backend.core.settings import PersonaSettings

PERSONA_FILE = "persona.json"
#: Where persona folders live in a source checkout (``<repo>/personas``).
REPO_PERSONAS_DIR = Path(__file__).resolve().parents[3] / "personas"

_ASSET_PREFIX = "assets/"
_COLOR_PATTERN = r"^#[0-9a-fA-F]{6}$"
#: An azd environment variable name, e.g. ``ENABLE_M365_AGENT``.
EnvName = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]*$")]
_PERSONA_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")


class PersonaToken(StrEnum):
    """Placeholders persona text may use; each is filled once at load."""

    ASSISTANT = "{assistant}"
    ORGANIZATION = "{organization}"


class PersonaNotFoundError(FileNotFoundError):
    """The selected persona folder has no ``persona.json``."""


def _check_asset_path(value: str) -> str:
    if not value.startswith(_ASSET_PREFIX) or ".." in value or "\\" in value:
        raise ValueError(
            f"must be a path inside the persona's assets/ folder, not {value!r}"
        )
    return value


class PersonaOrganization(BaseModel):
    """The ``organization`` section."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str = Field(min_length=1)


class PersonaAssistant(BaseModel):
    """The ``assistant`` section; ``title`` and ``tagline`` are shown by the web app."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str = Field(min_length=1)
    title: str = Field(min_length=1)
    tagline: str = Field(min_length=1)
    profile: tuple[str, ...] = Field(min_length=1)


class PersonaM365(BaseModel):
    """The ``m365`` section: Microsoft 365 / Teams app branding.

    Lengths follow the Teams app manifest limits, so a persona that would
    produce an invalid app package fails at load instead of at upload.
    """

    model_config = ConfigDict(frozen=True, extra="forbid", populate_by_name=True)

    short_name: str = Field(alias="shortName", min_length=1, max_length=30)
    full_name: str = Field(alias="fullName", min_length=1, max_length=100)
    short_description: str = Field(
        alias="shortDescription", min_length=1, max_length=80
    )
    full_description: str = Field(
        alias="fullDescription", min_length=1, max_length=4000
    )
    accent_color: str = Field(alias="accentColor", pattern=_COLOR_PATTERN)
    developer_name: str = Field(alias="developerName", min_length=1, max_length=32)
    color_icon: str = Field(alias="colorIcon")
    outline_icon: str = Field(alias="outlineIcon")

    @field_validator("color_icon", "outline_icon")
    @classmethod
    def _inside_assets(cls, value: str) -> str:
        return _check_asset_path(value)


class PersonaDeployment(BaseModel):
    """The ``deployment`` section: azd environment values the persona owns."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    env: dict[EnvName, str] = Field(default_factory=dict[EnvName, str])


class Persona(BaseModel):
    """The sections of ``persona.json`` that Python consumes.

    ``description``, ``branding``, ``chat`` and ``office`` belong to the web
    app, which validates them at build time, so they are ignored here.
    """

    model_config = ConfigDict(frozen=True, extra="ignore")

    organization: PersonaOrganization
    assistant: PersonaAssistant
    m365: PersonaM365
    deployment: PersonaDeployment


class PersonaPackage(BaseModel):
    """A loaded persona: its id, folder and validated content."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    id: str
    directory: Path
    persona: Persona

    def asset(self, relative: str) -> Path:
        """Absolute path of a file inside the package's ``assets/`` folder."""
        path = (self.directory / _check_asset_path(relative)).resolve()
        if not path.is_relative_to(self.directory.resolve()):
            raise ValueError(f"{relative!r} resolves outside {self.directory}")
        return path


class _AssistantName(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1)


class _NamesOnly(BaseModel):
    """Just the names the tokens are filled with."""

    model_config = ConfigDict(extra="ignore")

    organization: PersonaOrganization
    assistant: _AssistantName


def fill_tokens(text: str, *, assistant: str, organization: str) -> str:
    """Replace the ``{assistant}`` and ``{organization}`` tokens in ``text``."""
    return text.replace(PersonaToken.ASSISTANT, assistant).replace(
        PersonaToken.ORGANIZATION, organization
    )


def _fill_all(value: object, *, assistant: str, organization: str) -> object:
    """Fill tokens in every string of a decoded JSON document."""
    if isinstance(value, str):
        return fill_tokens(value, assistant=assistant, organization=organization)
    # Decoded-JSON boundary: `json.loads` yields untyped lists and dicts.
    if isinstance(value, list):
        return [
            _fill_all(item, assistant=assistant, organization=organization)
            for item in cast(list[object], value)
        ]
    if isinstance(value, dict):
        return {
            key: _fill_all(item, assistant=assistant, organization=organization)
            for key, item in cast(dict[str, object], value).items()
        }
    return value


def resolve_persona_location(
    persona_id: str | None = None, personas_dir: Path | None = None
) -> tuple[str, Path]:
    """Return the persona id and its folder, from arguments or the environment."""
    settings = PersonaSettings()
    chosen = persona_id if persona_id is not None else settings.persona
    if not _PERSONA_ID_RE.match(chosen):
        raise ValueError(
            f"Persona id {chosen!r} must use lowercase letters, digits and hyphens only."
        )
    root = personas_dir or settings.personas_dir or REPO_PERSONAS_DIR
    return chosen, root / chosen


def load_persona(
    persona_id: str | None = None, personas_dir: Path | None = None
) -> PersonaPackage:
    """Load and validate a persona package.

    Defaults come from ``CWYD_PERSONA`` / ``CWYD_PERSONAS_DIR``.

    Raises:
        PersonaNotFoundError: the folder has no ``persona.json``.
        pydantic.ValidationError: a consumed section does not fit.
    """
    chosen, directory = resolve_persona_location(persona_id, personas_dir)
    file = directory / PERSONA_FILE
    if not file.is_file():
        raise PersonaNotFoundError(
            f"Persona {chosen!r} not found: {file} does not exist. "
            "Set CWYD_PERSONA to a folder under the personas directory."
        )
    raw: object = json.loads(file.read_text(encoding="utf-8"))
    names = _NamesOnly.model_validate(raw)
    filled = _fill_all(
        raw, assistant=names.assistant.name, organization=names.organization.name
    )
    return PersonaPackage(
        id=chosen, directory=directory, persona=Persona.model_validate(filled)
    )


@lru_cache(maxsize=1)
def active_persona() -> PersonaPackage:
    """The persona selected by ``CWYD_PERSONA``, loaded once per process."""
    return load_persona()
