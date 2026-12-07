"""Build the Microsoft 365 app package (`manifest.json` + icons, zipped).

The tracked template under `app_package/` carries no environment ids; the
bot's Microsoft App ID (the client id of the bot's managed identity, output
by Bicep as `AZURE_M365_AGENT_BOT_APP_ID`) is injected at packaging time.
The app's names, descriptions, accent colour, developer name and icons come
from the active persona package's `m365` section (`personas/<id>/persona.json`,
selected by `CWYD_PERSONA`); `--short-name`, `--full-name` and `--icon-dir`
override them for one package.

Usage::

    python -m m365_agent.manifest --bot-app-id <BOT_APP_ID>
    # or, after `azd provision` with ENABLE_M365_AGENT=true:
    python -m m365_agent.manifest --bot-app-id "$(azd env get-value AZURE_M365_AGENT_BOT_APP_ID)"
"""

import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path
from typing import Any, Self, cast

from pydantic import BaseModel, ConfigDict, Field

from backend.core.persona import PersonaPackage, active_persona

TEMPLATE_DIR = Path(__file__).parent / "app_package"
TEMPLATE_NAME = "manifest.template.json"
ICON_NAMES = ("color.png", "outline.png")
DEFAULT_OUTPUT = Path("dist") / "m365_agent" / "cwyd-m365-agent.zip"
BOT_APP_ID_ENV = "AZURE_M365_AGENT_BOT_APP_ID"
SHORT_NAME_MAX = 30
_GUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")


class PackageOptions(BaseModel):
    """Values substituted into the manifest template."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    bot_app_id: str = Field(pattern=_GUID_RE.pattern)
    short_name: str | None = Field(
        default=None, min_length=1, max_length=SHORT_NAME_MAX
    )
    full_name: str | None = Field(default=None, min_length=1, max_length=100)
    version: str = Field(default="1.0.0", pattern=_VERSION_RE.pattern)


class IconSet(BaseModel):
    """Source files for the package's `color.png` and `outline.png`."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    color: Path
    outline: Path

    @classmethod
    def from_dir(cls, icon_dir: Path) -> Self:
        """The `color.png` and `outline.png` inside `icon_dir`."""
        return cls(color=icon_dir / ICON_NAMES[0], outline=icon_dir / ICON_NAMES[1])

    @classmethod
    def from_persona(cls, persona: PersonaPackage) -> Self:
        """The icons a persona package's `m365` section points at."""
        m365 = persona.persona.m365
        return cls(
            color=persona.asset(m365.color_icon),
            outline=persona.asset(m365.outline_icon),
        )


def render_manifest(
    options: PackageOptions, persona: PersonaPackage | None = None
) -> str:
    """Return the manifest JSON with ids, branding, names, and version filled in.

    Branding comes from `persona` (the active persona when omitted); the
    names in `options` override the persona's names.
    """
    branding = (persona or active_persona()).persona.m365
    # Manifest JSON is an externally-defined (Teams/M365) schema; it is edited
    # as a plain document rather than modeled field-by-field.
    manifest = cast(
        dict[str, Any],
        json.loads((TEMPLATE_DIR / TEMPLATE_NAME).read_text(encoding="utf-8")),
    )
    manifest["id"] = options.bot_app_id
    manifest["version"] = options.version
    manifest["copilotAgents"]["customEngineAgents"][0]["id"] = options.bot_app_id
    manifest["bots"][0]["botId"] = options.bot_app_id
    manifest["developer"]["name"] = branding.developer_name
    manifest["name"]["short"] = options.short_name or branding.short_name
    manifest["name"]["full"] = options.full_name or branding.full_name
    manifest["description"]["short"] = branding.short_description
    manifest["description"]["full"] = branding.full_description
    manifest["accentColor"] = branding.accent_color
    return json.dumps(manifest, indent=2, ensure_ascii=False)


def build_app_package(
    options: PackageOptions,
    output: Path,
    icon_dir: Path | None = None,
    persona: PersonaPackage | None = None,
) -> Path:
    """Write the zipped app package to `output` and return its path.

    Icons come from `icon_dir` when given (it must contain `color.png`,
    192x192 and opaque, and `outline.png`, 32x32 white on transparent),
    otherwise from `persona` (the active persona when omitted).
    """
    package = persona or active_persona()
    icons = IconSet.from_dir(icon_dir) if icon_dir else IconSet.from_persona(package)
    sources = dict(zip(ICON_NAMES, (icons.color, icons.outline), strict=True))
    missing = [str(path) for path in sources.values() if not path.is_file()]
    if missing:
        raise FileNotFoundError(f"Missing app package icon(s): {', '.join(missing)}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", render_manifest(options, package))
        for name, source in sources.items():
            archive.write(source, arcname=name)
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Package the CWYD custom engine agent for Microsoft 365."
    )
    parser.add_argument(
        "--bot-app-id",
        default=os.environ.get(BOT_APP_ID_ENV, ""),
        help=f"Bot Microsoft App ID (defaults to ${BOT_APP_ID_ENV}).",
    )
    parser.add_argument("--short-name", default=None)
    parser.add_argument("--full-name", default=None)
    parser.add_argument("--version", default="1.0.0")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument(
        "--icon-dir",
        type=Path,
        default=None,
        help="Folder with color.png + outline.png (defaults to the persona's icons).",
    )
    args = parser.parse_args(argv)

    options = PackageOptions(
        bot_app_id=str(args.bot_app_id).strip(),
        short_name=cast(str | None, args.short_name),
        full_name=cast(str | None, args.full_name),
        version=str(args.version),
    )
    path = build_app_package(
        options, cast(Path, args.out), icon_dir=cast(Path | None, args.icon_dir)
    )
    sys.stdout.write(f"Wrote {path}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
