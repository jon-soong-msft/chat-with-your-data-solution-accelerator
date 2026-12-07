"""Tests for `infra/scripts/pre-provision/apply_persona.py`.

The preprovision hook runs it to write a persona package's `deployment.env`
settings into the azd environment and to export them for the hook's later
steps. `azd env set` is replaced by a recording runner.
"""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[2]
_SCRIPT = _REPO_ROOT / "infra" / "scripts" / "pre-provision" / "apply_persona.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("apply_persona", _SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["apply_persona"] = module
    spec.loader.exec_module(module)
    return module


apply_persona = _load()


def _bash() -> str | None:
    """A bash that runs `-c` scripts locally (Git Bash on Windows, not WSL)."""
    found = shutil.which("bash")
    if sys.platform != "win32":
        return found
    git_bash = (
        Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        / "Git"
        / "bin"
        / "bash.exe"
    )
    candidates = [found] if found and "git" in found.lower() else []
    candidates.append(str(git_bash))
    return next((path for path in candidates if Path(path).is_file()), None)


class Recorder:
    def __init__(self, exit_code: int = 0) -> None:
        self.calls: list[list[str]] = []
        self.exit_code = exit_code

    def __call__(self, args: Sequence[str]) -> int:
        self.calls.append(list(args))
        return self.exit_code


def _persona(
    tmp_path: Path, env: object, persona_id: str = "northwind"
) -> dict[str, str]:
    folder = tmp_path / persona_id
    folder.mkdir()
    raw: dict[str, Any] = json.loads(
        (_REPO_ROOT / "personas" / "default" / "persona.json").read_text(
            encoding="utf-8"
        )
    )
    raw["deployment"]["env"] = env
    (folder / "persona.json").write_text(json.dumps(raw), encoding="utf-8")
    return {"CWYD_PERSONA": persona_id, "CWYD_PERSONAS_DIR": str(tmp_path)}


def test_default_persona_owns_no_settings() -> None:
    recorder = Recorder()
    assert apply_persona.main([], environ={}, run=recorder) == 0
    assert recorder.calls == []


def test_missing_and_differing_values_are_set(tmp_path: Path) -> None:
    environ = _persona(
        tmp_path,
        {"ENABLE_M365_AGENT": "true", "CWYD_WEB_SEARCH_ALLOWED_DOMAINS": "example.org"},
    )
    environ["ENABLE_M365_AGENT"] = "false"
    recorder = Recorder()

    assert apply_persona.main([], environ=environ, run=recorder) == 0

    assert recorder.calls == [
        ["CWYD_WEB_SEARCH_ALLOWED_DOMAINS", "example.org"],
        ["ENABLE_M365_AGENT", "true"],
    ]


def test_matching_values_are_left_alone(tmp_path: Path) -> None:
    environ = _persona(tmp_path, {"ENABLE_EASY_AUTH": "true"})
    environ["ENABLE_EASY_AUTH"] = "true"
    recorder = Recorder()

    assert apply_persona.main([], environ=environ, run=recorder) == 0
    assert recorder.calls == []


def test_empty_values_are_applied(tmp_path: Path) -> None:
    environ = _persona(tmp_path, {"CWYD_WEB_SEARCH_ALLOWED_DOMAINS": ""})
    recorder = Recorder()

    assert apply_persona.main([], environ=environ, run=recorder) == 0
    assert recorder.calls == [["CWYD_WEB_SEARCH_ALLOWED_DOMAINS", ""]]


def test_dry_run_sets_nothing(tmp_path: Path) -> None:
    environ = _persona(tmp_path, {"ENABLE_APP_GATEWAY": "true"})
    recorder = Recorder()

    assert apply_persona.main(["--dry-run"], environ=environ, run=recorder) == 0
    assert recorder.calls == []


def test_emit_json_prints_the_settings(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    environ = _persona(tmp_path, {"ENABLE_APP_GATEWAY": "true"})

    assert apply_persona.main(["--emit", "json"], environ=environ, run=Recorder()) == 0

    assert json.loads(capsys.readouterr().out) == {"ENABLE_APP_GATEWAY": "true"}


def test_emit_sh_quotes_values(tmp_path: Path) -> None:
    exports = apply_persona.emit({"A_B": "it's & $HOME", "C": ""}, "sh")
    assert exports == "export A_B='it'\"'\"'s & $HOME'\nexport C=''\n"
    bash = _bash()
    if bash is None:
        pytest.skip("bash is not available")
    result = subprocess.run(
        [bash, "-c", exports + 'printf "%s|%s" "$A_B" "$C"'],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == "it's & $HOME|"


@pytest.mark.parametrize(
    ("env", "message"),
    [
        ({"enable_thing": "true"}, "UPPER_SNAKE_CASE"),
        ({"ENABLE_THING": True}, "must be a string"),
        (["ENABLE_THING"], "must be an object"),
    ],
)
def test_invalid_settings_fail(
    tmp_path: Path, env: object, message: str, capsys: pytest.CaptureFixture[str]
) -> None:
    environ = _persona(tmp_path, env)
    recorder = Recorder()

    assert apply_persona.main([], environ=environ, run=recorder) == 1
    assert message in capsys.readouterr().err
    assert recorder.calls == []


def test_unknown_persona_fails(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    environ = {"CWYD_PERSONA": "absent", "CWYD_PERSONAS_DIR": str(tmp_path)}
    assert apply_persona.main([], environ=environ, run=Recorder()) == 1
    assert "does not exist" in capsys.readouterr().err


def test_unsafe_persona_id_fails(capsys: pytest.CaptureFixture[str]) -> None:
    assert apply_persona.main([], environ={"CWYD_PERSONA": "../x"}, run=Recorder()) == 1
    assert "lowercase letters" in capsys.readouterr().err


def test_failed_azd_call_fails(tmp_path: Path) -> None:
    environ = _persona(tmp_path, {"ENABLE_APP_GATEWAY": "true"})
    assert apply_persona.main([], environ=environ, run=Recorder(exit_code=1)) == 1


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_hooks_run_the_persona_step(shell: str) -> None:
    hook = _SCRIPT.parent / (
        "azd_preprovision.ps1" if shell == "pwsh" else "azd_preprovision.sh"
    )
    text = hook.read_text(encoding="utf-8")
    assert "apply_persona.py" in text
    assert text.index("apply_persona.py") < text.index("ensure_app_gateway_certificate")
