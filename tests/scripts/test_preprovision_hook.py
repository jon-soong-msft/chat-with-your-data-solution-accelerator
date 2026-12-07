"""Guard: `azd provision` / `azd up` prepare the Application Gateway certificate.

The azd ``preprovision`` hook runs ``azd_preprovision.ps1`` / ``.sh``. When
``ENABLE_APP_GATEWAY`` is true they run ``ensure_app_gateway_certificate``,
which saves the gateway hostname and a PKCS#12 listener certificate to the azd
environment with ``azd env set``. The functional tests run both certificate
scripts against a stub ``azd`` that records those calls, then open the PFX the
way a TLS server would.
"""

import base64
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

import pytest
import yaml
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import ExtendedKeyUsageOID

_REPO_ROOT = Path(__file__).resolve().parents[2]
_HOOK_DIR = _REPO_ROOT / "infra" / "scripts" / "pre-provision"
_ORCHESTRATORS = {
    "pwsh": _HOOK_DIR / "azd_preprovision.ps1",
    "bash": _HOOK_DIR / "azd_preprovision.sh",
}
_CERTIFICATE_SCRIPTS = {
    "pwsh": _HOOK_DIR / "ensure_app_gateway_certificate.ps1",
    "bash": _HOOK_DIR / "ensure_app_gateway_certificate.sh",
}
# azd environment values the certificate scripts read or write.
_ENV_CONTRACT = (
    "APP_GATEWAY_HOSTNAME",
    "APP_GATEWAY_DNS_LABEL",
    "APP_GATEWAY_CERT_PFX_PATH",
    "APP_GATEWAY_CERT_PFX_BASE64",
    "APP_GATEWAY_CERT_PASSWORD",
    "APP_GATEWAY_CERT_SELF_SIGNED",
    "APP_GATEWAY_CERT_HOSTNAME",
    "AZURE_LOCATION",
    "AZURE_SOLUTION_SUFFIX",
    "AZURE_ENV_NAME",
)
_PWSH_STUB = 'Add-Content -LiteralPath $env:CWYD_TEST_AZD_LOG -Value ($args -join "`t")\nexit 0\n'
_BASH_STUB = (
    "#!/usr/bin/env bash\n"
    'printf \'%s\\t\' "$@" >> "$CWYD_TEST_AZD_LOG"\n'
    "printf '\\n' >> \"$CWYD_TEST_AZD_LOG\"\n"
)
_BASE_ENV = {
    "AZURE_ENV_NAME": "unit-test",
    "AZURE_LOCATION": "japaneast",
    "AZURE_SOLUTION_SUFFIX": "cwyd001",
}
_EXPECTED_HOST = "cwyd001.japaneast.cloudapp.azure.com"


class _ScriptRun(NamedTuple):
    returncode: int
    output: str
    saved: dict[str, str]


def _bash() -> str | None:
    """Return a bash that shares this process's environment and has openssl."""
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
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            probe = subprocess.run(
                [candidate, "-c", "command -v openssl"],
                capture_output=True,
                text=True,
                timeout=60,
            )
            if probe.returncode == 0:
                return candidate
    return None


def _command(shell: str, script: Path) -> list[str]:
    if shell == "pwsh":
        pwsh = shutil.which("pwsh")
        if pwsh is None:
            pytest.skip("pwsh is not installed")
        return [pwsh, "-NoProfile", "-NonInteractive", "-File", str(script)]
    bash = _bash()
    if bash is None:
        pytest.skip("bash with openssl is not available")
    return [bash, script.as_posix()]


def _run(shell: str, workdir: Path, values: dict[str, str]) -> _ScriptRun:
    """Run the certificate script with ``values`` as its azd environment."""
    workdir.mkdir(parents=True)
    log = workdir / "azd.log"
    if shell == "pwsh":
        (workdir / "azd.ps1").write_text(_PWSH_STUB, encoding="utf-8")
    else:
        stub = workdir / "azd"
        stub.write_text(_BASH_STUB, encoding="utf-8", newline="\n")
        stub.chmod(0o755)
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.upper().startswith(("APP_GATEWAY_", "AZURE_", "ENABLE_"))
    }
    env.update(values)
    env["CWYD_TEST_AZD_LOG"] = log.as_posix()
    env["PATH"] = str(workdir) + os.pathsep + env.get("PATH", "")
    result = subprocess.run(
        _command(shell, _CERTIFICATE_SCRIPTS[shell]),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=180,
    )
    saved: dict[str, str] = {}
    if log.exists():
        for line in log.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            assert parts[:2] == ["env", "set"], line
            assert parts[4:6] == ["--environment", values["AZURE_ENV_NAME"]], line
            saved[parts[2]] = parts[3]
    return _ScriptRun(result.returncode, result.stdout + result.stderr, saved)


def _assert_listener_certificate(saved: dict[str, str], host: str) -> None:
    key, certificate, _ = pkcs12.load_key_and_certificates(
        base64.b64decode(saved["APP_GATEWAY_CERT_PFX_BASE64"]),
        saved["APP_GATEWAY_CERT_PASSWORD"].encode(),
    )
    assert isinstance(key, rsa.RSAPrivateKey)
    assert key.key_size == 2048
    assert certificate is not None
    assert (
        certificate.public_key().public_numbers() == key.public_key().public_numbers()
    )
    san = certificate.extensions.get_extension_for_class(
        x509.SubjectAlternativeName
    ).value
    assert san.get_values_for_type(x509.DNSName) == [host]
    assert (
        ExtendedKeyUsageOID.SERVER_AUTH
        in certificate.extensions.get_extension_for_class(x509.ExtendedKeyUsage).value
    )
    assert (
        certificate.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
        is False
    )
    assert len(saved["APP_GATEWAY_CERT_PASSWORD"]) >= 24
    assert saved["APP_GATEWAY_CERT_SELF_SIGNED"] == "true"
    assert saved["APP_GATEWAY_CERT_HOSTNAME"] == host


def test_preprovision_hook_runs_the_orchestrators_on_both_shells() -> None:
    cfg = yaml.safe_load((_REPO_ROOT / "azure.yaml").read_text(encoding="utf-8"))
    hooks = cfg["hooks"]["preprovision"]
    assert hooks["windows"]["shell"] == "pwsh"
    assert hooks["windows"]["run"].endswith("pre-provision/azd_preprovision.ps1")
    assert hooks["posix"]["run"].endswith("pre-provision/azd_preprovision.sh")
    for shell in ("windows", "posix"):
        assert hooks[shell]["interactive"] is True
        assert hooks[shell]["continueOnError"] is False


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_orchestrator_runs_the_certificate_step_only_for_the_gateway(
    shell: str,
) -> None:
    text = _ORCHESTRATORS[shell].read_text(encoding="utf-8")
    for needle in (
        "ENABLE_APP_GATEWAY",
        "DEPLOYMENT_FLAVOR",
        "ENABLE_PRIVATE_NETWORKING",
        "ensure_app_gateway_certificate",
    ):
        assert needle in text, f"{_ORCHESTRATORS[shell].name} is missing {needle}"
    assert text.index("ENABLE_APP_GATEWAY") < text.index(
        "ensure_app_gateway_certificate"
    )


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_certificate_scripts_share_the_environment_contract(shell: str) -> None:
    text = _CERTIFICATE_SCRIPTS[shell].read_text(encoding="utf-8")
    for name in _ENV_CONTRACT:
        assert name in text, f"{_CERTIFICATE_SCRIPTS[shell].name} is missing {name}"


@pytest.mark.parametrize("name", ["main.parameters.json", "main.waf.parameters.json"])
def test_parameter_files_pass_the_saved_values_to_bicep(name: str) -> None:
    parameters = json.loads((_REPO_ROOT / "infra" / name).read_text(encoding="utf-8"))[
        "parameters"
    ]
    for parameter, variable in (
        ("enableAppGateway", "ENABLE_APP_GATEWAY=false"),
        ("appGatewayHostName", "APP_GATEWAY_HOSTNAME="),
        ("appGatewayDnsLabel", "APP_GATEWAY_DNS_LABEL="),
        ("appGatewayCertificateData", "APP_GATEWAY_CERT_PFX_BASE64="),
        ("appGatewayCertificatePassword", "APP_GATEWAY_CERT_PASSWORD="),
    ):
        assert parameters[parameter]["value"] == "${" + variable + "}", (
            name,
            parameter,
        )


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_generates_a_self_signed_listener_certificate_for_the_gateway_hostname(
    shell: str, tmp_path: Path
) -> None:
    run = _run(shell, tmp_path / "first", _BASE_ENV)

    assert run.returncode == 0, run.output
    assert run.saved["APP_GATEWAY_DNS_LABEL"] == "cwyd001"
    _assert_listener_certificate(run.saved, _EXPECTED_HOST)
    assert run.saved["APP_GATEWAY_CERT_PASSWORD"] not in run.output
    assert run.saved["APP_GATEWAY_CERT_PFX_BASE64"] not in run.output


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_keeps_a_valid_certificate_and_renews_it_when_the_hostname_changes(
    shell: str, tmp_path: Path
) -> None:
    first = _run(shell, tmp_path / "first", _BASE_ENV)
    assert first.returncode == 0, first.output

    rerun = _run(shell, tmp_path / "rerun", {**_BASE_ENV, **first.saved})
    assert rerun.returncode == 0, rerun.output
    assert rerun.saved == {}

    moved = _run(
        shell,
        tmp_path / "moved",
        {**_BASE_ENV, **first.saved, "AZURE_LOCATION": "southeastasia"},
    )
    assert moved.returncode == 0, moved.output
    _assert_listener_certificate(
        moved.saved, "cwyd001.southeastasia.cloudapp.azure.com"
    )
    assert (
        moved.saved["APP_GATEWAY_CERT_PFX_BASE64"]
        != first.saved["APP_GATEWAY_CERT_PFX_BASE64"]
    )


@pytest.mark.parametrize("shell", ["pwsh", "bash"])
def test_fails_with_guidance_when_the_region_is_missing(
    shell: str, tmp_path: Path
) -> None:
    values = {key: value for key, value in _BASE_ENV.items() if key != "AZURE_LOCATION"}

    run = _run(shell, tmp_path / "no-region", values)

    assert run.returncode != 0
    assert "AZURE_LOCATION" in run.output
    assert run.saved == {}
