"""Guard: `azd up` runs the post-provision orchestration, including the Teams publish.

The azd ``postprovision`` hook must point at the orchestrator scripts on both
shells, and both scripts must honour the same opt-outs and invoke the
``m365_agent.publish`` module only when the agent is enabled.
"""

from pathlib import Path

import pytest
import yaml

_REPO_ROOT = Path(__file__).resolve().parents[2]
_HOOK_DIR = _REPO_ROOT / "infra" / "scripts" / "post-provision"
_PS1 = _HOOK_DIR / "azd_postprovision.ps1"
_SH = _HOOK_DIR / "azd_postprovision.sh"


def _hooks() -> dict[str, dict[str, str]]:
    cfg = yaml.safe_load((_REPO_ROOT / "azure.yaml").read_text(encoding="utf-8"))
    return cfg["hooks"]["postprovision"]


def test_postprovision_hook_runs_the_orchestrators_on_both_shells() -> None:
    hooks = _hooks()
    assert hooks["windows"]["run"].endswith("azd_postprovision.ps1")
    assert hooks["windows"]["shell"] == "pwsh"
    assert hooks["posix"]["run"].endswith("azd_postprovision.sh")
    for shell in ("windows", "posix"):
        assert hooks[shell]["interactive"] is True
        assert hooks[shell]["continueOnError"] is False


def test_no_instruction_only_postdeploy_hook_remains() -> None:
    cfg = yaml.safe_load((_REPO_ROOT / "azure.yaml").read_text(encoding="utf-8"))
    assert "postdeploy" not in cfg["hooks"]


@pytest.mark.parametrize("script", [_PS1, _SH], ids=["pwsh", "bash"])
def test_orchestrator_runs_every_step_and_honours_opt_outs(script: Path) -> None:
    text = script.read_text(encoding="utf-8")
    for needle in (
        "acr_build_push_update",
        "post_deployment_setup",
        "m365_agent.publish",
        "CWYD_SKIP_POSTPROVISION",
        "M365_AGENT_AUTO_PUBLISH",
        "ENABLE_M365_AGENT",
        "AZURE_M365_AGENT_BOT_APP_ID",
        "GITHUB_ACTIONS",
        "AZURE_SUBSCRIPTION_ID",
    ):
        assert needle in text, f"{script.name} is missing {needle}"
    # Images roll out before the data-plane setup, and Teams publish comes last.
    assert (
        text.index("acr_build_push_update")
        < text.index("post_deployment_setup")
        < text.index("m365_agent.publish")
    )
