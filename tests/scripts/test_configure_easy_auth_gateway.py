"""Guard: the Easy Auth hook keeps sign-in working behind the Application Gateway.

``configure_easy_auth.ps1`` / ``.sh`` run against stub ``az`` and ``azd``
commands that record every call. Behaviors that matter for sign-in:

* A recreated frontend Container App (no identity provider wired yet) is wired
  to the registration saved in ``AZURE_EASY_AUTH_CLIENT_ID`` rather than one
  found by display name, and the client ID in use is saved back to azd.
* With ``AZURE_APP_GATEWAY_ENABLED`` true, Easy Auth builds its redirect URLs
  from the ``X-Original-Host`` / ``X-Forwarded-Proto`` headers the gateway
  adds; without the gateway it ignores forwarded headers.
* The backend's ``AZURE_REQUIRE_ADMIN_AUTH`` API identity check follows
  whether Easy Auth is on.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[2]
_SCRIPTS = {
    "pwsh": _REPO_ROOT
    / "infra"
    / "scripts"
    / "post-provision"
    / "configure_easy_auth.ps1",
    "bash": _REPO_ROOT
    / "infra"
    / "scripts"
    / "post-provision"
    / "configure_easy_auth.sh",
}
_SAVED_APP_ID = "3f0c8a51-6f2e-4b7d-9a43-0c5d2e8b7a11"
_NAMED_APP_ID = "9b7e2c40-1d3a-4e8f-b6a5-7c2d1e0f9a22"
_GATEWAY_URL = "https://cwyd001.japaneast.cloudapp.azure.com"
_REGISTERED_URI = "https://ca-frontend-cwyd001.example.japaneast.azurecontainerapps.io/.auth/login/aad/callback"

# One stub implementation behind thin `az` / `azd` shims: it logs each call as
# tab-separated arguments and answers the queries the hook makes.
_STUB = r"""
import os
import sys

tool, args = sys.argv[1], sys.argv[2:]
# Answer with LF line endings, as az does on Linux and macOS where the bash
# hook runs.
sys.stdout.reconfigure(newline="\n")
with open(os.environ["CWYD_TEST_CALL_LOG"], "a", encoding="utf-8", newline="\n") as log:
    log.write("\t".join([tool, *args]) + "\n")


def answer() -> str:
    env = os.environ
    if tool != "az":
        return ""
    if args[:4] == ["containerapp", "auth", "microsoft", "show"]:
        return env.get("STUB_WIRED_CLIENT_ID", "")
    if args[:3] == ["ad", "app", "show"] and "appId" in args:
        app_id = args[args.index("--id") + 1]
        return app_id if app_id in env.get("STUB_APP_IDS", "").split(",") else ""
    if args[:3] == ["ad", "app", "show"] and "web.redirectUris" in args:
        return env["STUB_REGISTERED_URI"]
    if args[:3] == ["ad", "app", "show"]:
        return "91d15b4e-848d-44f3-9e24-27fff5d80036"
    if args[:3] == ["ad", "app", "list"]:
        return env.get("STUB_NAMED_APP_ID", "")
    if args[:4] == ["ad", "app", "credential", "reset"]:
        return "stub-secret"
    if args[:3] == ["containerapp", "auth", "show"]:
        if "platform.enabled" in args:
            return env.get("STUB_AUTH_ENABLED", "true")
        return "microsoft-provider-authentication-secret"
    if args[:3] == ["containerapp", "secret", "list"]:
        return "1"
    if args[:3] == ["ad", "sp", "show"]:
        return "11111111-1111-1111-1111-111111111111"
    if args[:2] == ["ad", "signed-in-user"]:
        return "22222222-2222-2222-2222-222222222222"
    if args[:3] == ["rest", "--method", "get"]:
        return "1"
    if args[:2] == ["containerapp", "show"]:
        if args[args.index("--name") + 1] == env.get("AZURE_BACKEND_APP_NAME"):
            return env.get("STUB_BACKEND_FLAG", "true")
        return "true"
    return ""


reply = answer()
if reply:
    print(reply)
"""


class _HookRun(NamedTuple):
    returncode: int
    output: str
    calls: list[list[str]]


def _git_bash() -> str | None:
    candidates = [shutil.which("bash")]
    if sys.platform == "win32":
        # Only Git Bash inherits Windows environment variables; the WSL
        # launcher in System32 does not.
        candidates = [path for path in candidates if path and "git" in path.lower()]
        candidates.append(
            str(
                Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
                / "Git"
                / "bin"
                / "bash.exe"
            )
        )
    return next((path for path in candidates if path and Path(path).is_file()), None)


def _write_shims(shell: str, workdir: Path) -> None:
    stub = workdir / "stub.py"
    stub.write_text(_STUB, encoding="utf-8")
    python = Path(sys.executable).as_posix()
    for tool in ("az", "azd"):
        if shell == "pwsh":
            (workdir / f"{tool}.ps1").write_text(
                f'& "{python}" "{stub.as_posix()}" {tool} @args\nexit $LASTEXITCODE\n',
                encoding="utf-8",
            )
        else:
            shim = workdir / tool
            shim.write_text(
                f'#!/usr/bin/env bash\nexec "{python}" "{stub.as_posix()}" {tool} "$@"\n',
                encoding="utf-8",
                newline="\n",
            )
            shim.chmod(0o755)


def _run_hook(shell: str, workdir: Path, values: dict[str, str]) -> _HookRun:
    if shell == "pwsh":
        executable = shutil.which("pwsh")
        if executable is None:
            pytest.skip("pwsh is not installed")
        command = [
            executable,
            "-NoProfile",
            "-NonInteractive",
            "-File",
            str(_SCRIPTS[shell]),
            "-ResourceGroupName",
            "rg-cwyd001",
        ]
    else:
        executable = _git_bash()
        if executable is None:
            pytest.skip("bash is not available")
        command = [executable, _SCRIPTS[shell].as_posix(), "rg-cwyd001"]
    workdir.mkdir(parents=True)
    _write_shims(shell, workdir)
    log = workdir / "calls.log"
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.upper().startswith(("APP_GATEWAY_", "AZURE_", "ENABLE_", "STUB_"))
    }
    env.update(
        {
            "AZURE_ENABLE_EASY_AUTH": "true",
            "AZURE_ENV_NAME": "unit-test",
            "AZURE_FRONTEND_APP_NAME": "ca-frontend-cwyd001",
            "AZURE_FRONTEND_URL": _GATEWAY_URL,
            "AZURE_SOLUTION_SUFFIX": "cwyd001",
            "AZURE_TENANT_ID": "00000000-0000-0000-0000-000000000000",
            "STUB_REGISTERED_URI": _REGISTERED_URI,
            "CWYD_TEST_CALL_LOG": log.as_posix(),
            "PATH": str(workdir) + os.pathsep + os.environ.get("PATH", ""),
        }
    )
    env.update(values)
    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=180,
    )
    calls = (
        [
            line.split("\t")
            for line in log.read_bytes().decode("utf-8").split("\n")
            if line
        ]
        if log.exists()
        else []
    )
    return _HookRun(result.returncode, result.stdout + result.stderr, calls)


def _az(run: _HookRun, *prefix: str) -> list[list[str]]:
    return [
        call[1:]
        for call in run.calls
        if call[0] == "az" and call[1 : 1 + len(prefix)] == list(prefix)
    ]


def _option(call: list[str], name: str) -> list[str]:
    """Values that follow ``name`` up to the next ``--option``."""
    start = call.index(name) + 1
    end = next(
        (i for i in range(start, len(call)) if call[i].startswith("--")), len(call)
    )
    return call[start:end]


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_recreated_frontend_behind_the_gateway_reuses_the_saved_registration(
    shell: str, tmp_path: Path
) -> None:
    run = _run_hook(
        shell,
        tmp_path / shell,
        {
            "AZURE_APP_GATEWAY_ENABLED": "true",
            "AZURE_EASY_AUTH_CLIENT_ID": _SAVED_APP_ID,
            "STUB_WIRED_CLIENT_ID": "",
            "STUB_APP_IDS": f"{_SAVED_APP_ID},{_NAMED_APP_ID}",
            "STUB_NAMED_APP_ID": _NAMED_APP_ID,
        },
    )

    assert run.returncode == 0, run.output
    assert not _az(run, "ad", "app", "list"), run.output
    [provider] = _az(run, "containerapp", "auth", "microsoft", "update")
    assert _option(provider, "--client-id") == [_SAVED_APP_ID]
    [registration] = _az(run, "ad", "app", "update")
    assert _option(registration, "--web-redirect-uris") == [
        _REGISTERED_URI,
        f"{_GATEWAY_URL}/.auth/login/aad/callback",
    ]
    [auth] = _az(run, "containerapp", "auth", "update")
    assert _option(auth, "--proxy-convention") == ["Custom"]
    assert _option(auth, "--proxy-custom-host-header") == ["X-Original-Host"]
    assert _option(auth, "--proxy-custom-proto-header") == ["X-Forwarded-Proto"]
    assert not [call for call in run.calls if call[0] == "azd"], run.output


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_without_the_gateway_forwarded_headers_are_ignored_and_the_client_id_is_saved(
    shell: str, tmp_path: Path
) -> None:
    run = _run_hook(
        shell,
        tmp_path / shell,
        {
            "STUB_WIRED_CLIENT_ID": _NAMED_APP_ID,
            "STUB_APP_IDS": _NAMED_APP_ID,
        },
    )

    assert run.returncode == 0, run.output
    assert not _az(
        run, "containerapp", "auth", "microsoft", "update"
    ), "minted a secret for an already wired app"
    [auth] = _az(run, "containerapp", "auth", "update")
    assert _option(auth, "--proxy-convention") == ["NoProxy"]
    assert "--proxy-custom-host-header" not in auth
    assert [call[1:] for call in run.calls if call[0] == "azd"] == [
        [
            "env",
            "set",
            "AZURE_EASY_AUTH_CLIENT_ID",
            _NAMED_APP_ID,
            "--environment",
            "unit-test",
        ]
    ]


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
@pytest.mark.parametrize(
    ("enable_easy_auth", "auth_enabled", "current", "expected"),
    [
        ("true", "true", "false", "AZURE_REQUIRE_ADMIN_AUTH=true"),
        ("false", "false", "true", "AZURE_REQUIRE_ADMIN_AUTH=false"),
        ("true", "true", "true", None),
    ],
    ids=["sign-in-on", "sign-in-off", "already-in-step"],
)
def test_backend_api_identity_check_follows_sign_in(
    shell: str,
    enable_easy_auth: str,
    auth_enabled: str,
    current: str,
    expected: str | None,
    tmp_path: Path,
) -> None:
    backend = "ca-backend-cwyd001"
    run = _run_hook(
        shell,
        tmp_path / shell,
        {
            "AZURE_ENABLE_EASY_AUTH": enable_easy_auth,
            "AZURE_BACKEND_APP_NAME": backend,
            "STUB_AUTH_ENABLED": auth_enabled,
            "STUB_BACKEND_FLAG": current,
            "STUB_WIRED_CLIENT_ID": _NAMED_APP_ID,
            "STUB_APP_IDS": _NAMED_APP_ID,
        },
    )

    assert run.returncode == 0, run.output
    backend_updates = [
        _option(call, "--set-env-vars")
        for call in _az(run, "containerapp", "update")
        if _option(call, "--name") == [backend]
    ]
    assert backend_updates == ([[expected]] if expected else []), run.output
