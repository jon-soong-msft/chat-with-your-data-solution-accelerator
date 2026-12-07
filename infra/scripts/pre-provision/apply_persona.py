"""Apply a persona package's deployment settings to the azd environment.

Run by the azd preprovision hook (``azd_preprovision.ps1`` / ``.sh``) before
every ``azd provision`` / ``azd up``. Reads
``personas/<CWYD_PERSONA>/persona.json`` (``CWYD_PERSONA`` defaults to
``default``; ``CWYD_PERSONAS_DIR`` moves the personas folder) and writes each
``deployment.env`` entry into the azd environment with ``azd env set``, so the
persona package is the one place those settings live:

* an entry the azd environment already holds with the same value is left
  alone;
* a missing entry is added, and a differing value is replaced and reported,
  because persona-owned settings are managed in the persona package;
* settings the persona does not list keep their azd value or template
  default.

``--emit sh`` / ``--emit json`` print the persona's settings on stdout so the
calling hook can export them for its remaining steps (progress messages go to
stderr). Standard library only, so it runs on any Python 3.11+.

Usage::

    python infra/scripts/pre-provision/apply_persona.py [--dry-run] [--emit sh|json]
"""

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import NamedTuple

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_PERSONA_ID = "default"
PERSONA_FILE = "persona.json"
_PERSONA_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
_ENV_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]*$")

Runner = Callable[[Sequence[str]], int]


class PersonaSettingError(ValueError):
    """The persona package or its ``deployment.env`` section is invalid."""


class Change(NamedTuple):
    """One azd environment value the persona sets or replaces."""

    key: str
    value: str
    previous: str | None


def persona_id(environ: Mapping[str, str]) -> str:
    """The selected persona id (``CWYD_PERSONA``, default ``default``)."""
    chosen = environ.get("CWYD_PERSONA", "").strip() or DEFAULT_PERSONA_ID
    if not _PERSONA_ID_RE.match(chosen):
        raise PersonaSettingError(
            f"CWYD_PERSONA {chosen!r} must use lowercase letters, digits and hyphens only."
        )
    return chosen


def persona_file(environ: Mapping[str, str]) -> Path:
    """Path of the selected persona's ``persona.json``."""
    root = environ.get("CWYD_PERSONAS_DIR", "").strip()
    personas_dir = Path(root) if root else REPO_ROOT / "personas"
    return personas_dir / persona_id(environ) / PERSONA_FILE


def deployment_env(path: Path) -> dict[str, str]:
    """The ``deployment.env`` section of a persona file, validated."""
    if not path.is_file():
        raise PersonaSettingError(
            f"Persona file {path} does not exist. Set CWYD_PERSONA to a folder under personas/."
        )
    document: object = json.loads(path.read_text(encoding="utf-8"))
    deployment = document.get("deployment") if isinstance(document, dict) else None
    env = deployment.get("env") if isinstance(deployment, dict) else None
    if not isinstance(env, dict):
        raise PersonaSettingError(f"{path}: deployment.env must be an object.")
    settings: dict[str, str] = {}
    for key, value in env.items():
        if not isinstance(key, str) or not _ENV_KEY_RE.match(key):
            raise PersonaSettingError(
                f"{path}: deployment.env key {key!r} must be an UPPER_SNAKE_CASE name."
            )
        if not isinstance(value, str):
            raise PersonaSettingError(
                f"{path}: deployment.env.{key} must be a string, not {type(value).__name__}."
            )
        settings[key] = value
    return settings


def plan(settings: Mapping[str, str], environ: Mapping[str, str]) -> list[Change]:
    """The azd values to set so the environment matches the persona."""
    return [
        Change(key, value, environ.get(key))
        for key, value in sorted(settings.items())
        if environ.get(key) != value
    ]


def _azd_env_set(args: Sequence[str]) -> int:
    return subprocess.run(["azd", "env", "set", *args], check=False).returncode


def apply(changes: Sequence[Change], persona: str, run: Runner = _azd_env_set) -> None:
    """Set each change in the azd environment and report it on stderr."""
    for change in changes:
        if run([change.key, change.value]) != 0:
            raise RuntimeError(f"azd env set {change.key} failed.")
        if change.previous is None:
            detail = f"set to {change.value!r}"
        else:
            detail = (
                f"changed from {change.previous!r} to {change.value!r} "
                f"(persona-owned; edit personas/{persona}/persona.json to change it)"
            )
        print(f"  {change.key} {detail}", file=sys.stderr)


def emit(settings: Mapping[str, str], fmt: str) -> str:
    """The persona settings as `export` lines (sh) or a JSON object."""
    if fmt == "json":
        return json.dumps(dict(settings))
    return "".join(
        f"export {key}={shlex.quote(value)}\n" for key, value in sorted(settings.items())
    )


def main(
    argv: list[str] | None = None,
    environ: Mapping[str, str] | None = None,
    run: Runner = _azd_env_set,
) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="Report without azd env set.")
    parser.add_argument(
        "--emit",
        choices=("none", "sh", "json"),
        default="none",
        help="Print the persona's settings on stdout for the calling shell.",
    )
    args = parser.parse_args(argv)
    env = os.environ if environ is None else environ

    try:
        persona = persona_id(env)
        settings = deployment_env(persona_file(env))
    except (PersonaSettingError, json.JSONDecodeError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1

    changes = plan(settings, env)
    print(
        f"Persona '{persona}': {len(settings)} persona-owned deployment setting(s), "
        f"{len(changes)} to apply.",
        file=sys.stderr,
    )
    if args.dry_run:
        for change in changes:
            print(f"  would set {change.key}={change.value!r}", file=sys.stderr)
    else:
        try:
            apply(changes, persona, run)
        except RuntimeError as error:
            print(f"ERROR: {error}", file=sys.stderr)
            return 1
    if args.emit != "none":
        sys.stdout.write(emit(settings, args.emit))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
