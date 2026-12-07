# Persona packages

A **persona package** is one folder that holds everything user-facing about a
deployment of this accelerator: the assistant's name and identity, the web
app's branding, the starter questions, the AI Office cast and signage, the
Microsoft 365 / Teams app branding, and the deployment settings the persona
owns. To rebrand the accelerator for an organization you change one folder,
not the code.

```text
personas/
  README.md              this guide
  default/               the out-of-the-box accelerator persona
    persona.json         every name, colour, line of copy and setting
    assets/
      logo.svg           header logo, favicon, office wall sign
      assistant.svg      picture above the empty chat
      m365/color.png     Teams app icon, 192 x 192, full colour
      m365/outline.png   Teams app icon, 32 x 32, white on transparent
```

`CWYD_PERSONA` selects the folder (default `default`).

## Use a persona

| Where | How |
| --- | --- |
| Azure (`azd up`) | `azd env set CWYD_PERSONA <id>`, then `azd up` (or `azd provision`, which rebuilds the images). |
| Local web app | `CWYD_PERSONA=<id> npm run dev` (the Vite dev server reads it at start). |
| Local backend | Set `CWYD_PERSONA=<id>` in `.env` or the shell before starting uvicorn. |
| Docker Compose | `CWYD_PERSONA=<id> docker compose -f docker/docker-compose.dev.yml up --build` |

The persona is **baked in at build time**: the web app bundles the selected
`persona.json` and copies its `assets/` to `/persona/assets/`, and the
container images carry the `personas/` folder with `CWYD_PERSONA` set. Changing
the persona therefore needs a rebuild: `azd up` (or `azd provision`) builds
new images in Azure Container Registry and rolls them out.

## Create a persona

1. Copy `personas/default` to `personas/<id>`. The id uses lowercase letters,
   digits and hyphens, for example `contoso-hr`.
2. Edit `personas/<id>/persona.json` (field reference below) and replace the
   files in `assets/`.
3. Validate it. Every persona folder in the repository is checked by the test
   suites, so a typo fails here instead of in production:

   ```bash
   npm test                                         # web app: every section
   uv run pytest tests/backend/core/test_persona.py # backend: prompt, M365, deployment
   ```

4. Select it with `CWYD_PERSONA=<id>` (see above) and deploy.

Keep everything organization-specific inside the persona folder. A deployment
for one organization then differs from `main` only by its `personas/<id>/`
folder (and its azd environment), so improvements made for it merge back to
`main` without organization-specific content.

> **Do not put secrets, tenant or subscription ids, resource names, or other
> environment-specific values in a persona.** `persona.json` is a tracked file;
> environment-specific values belong in the azd environment
> (`.azure/<env>/.env`). Keep confidential documents out of the repository too
> (`data/private/` and `docs/engagements/` are git-ignored).

## Tokens

Any text may use two tokens, filled in once when the persona loads:

| Token | Replaced by |
| --- | --- |
| `{assistant}` | `assistant.name` |
| `{organization}` | `organization.name` |

So renaming the assistant in one field renames it in the prompt, the chat, the
office and the Teams app.

## Field reference

All fields are required; an empty string `""` turns off the optional ones
noted below. Asset paths are relative to the persona folder and must start with
`assets/`. Colours are `#RRGGBB`.

### `description`, `organization`

| Field | Used for |
| --- | --- |
| `description` | What this persona is for (documentation only). |
| `organization.name` | The `{organization}` token: office signs, phone lines and anything else you word with it. |

### `assistant`

| Field | Used for |
| --- | --- |
| `name` | The assistant's short name everywhere (`{assistant}`), the office name tag, "Visit *name*'s office". |
| `title` | Role shown beside the name in the office, e.g. "Knowledge Assistant". |
| `tagline` | One-line promise on the assistant's office info card. |
| `profile` | Prompt lines that replace the `{persona_profile}` line of the default answering prompt (`src/backend/core/agents/assistant_presets.json`): who the assistant is and any domain rules, as markdown bullets. The fixed safety guardrail is always appended in code. |

The admin console can still override the whole answering prompt at runtime
(Configuration → assistant instructions); the persona sets the default it starts
from and "reset" returns to.

### `branding`

| Field | Used for |
| --- | --- |
| `appTitle` | Browser tab title. |
| `headerTitle`, `headerSubtitle` | Header text, shown as "title \| subtitle"; an empty subtitle hides it. |
| `logo` | Header logo (28 px square) and the office wall sign. SVG or PNG. |
| `favicon` | Browser tab icon. |
| `brandColors` | A 16-stop Fluent UI brand ramp (`"10"` darkest to `"160"` lightest) behind buttons, links, focus rings and chat bubbles in light and dark mode. Stop `80` is the primary button colour and must keep white text at WCAG AA 4.5:1 contrast. Fluent UI's theme designer generates a ramp from one colour. |

### `chat`

| Field | Used for |
| --- | --- |
| `heroImage`, `heroImageAlt` | Picture and its alternative text above the empty chat; `""` shows no picture. |
| `emptyStateTitle`, `emptyStateSubtitle` | Greeting and tagline on the empty chat; an empty subtitle hides it. |
| `suggestedQuestions` | "Try these next" starter questions (three show until "Show more"); `[]` hides them. Word them for the documents the deployment indexes. |

### `office`

The AI Office view (header button "Office view", or `?view=office`). Its floor
plan and animation are code; the persona supplies the words, colours and cast.

| Field | Used for |
| --- | --- |
| `name` | Sign on the office wall and the scene's accessible name. |
| `badge` | Short text (about 2 to 4 characters) on the assistant's chest badge. |
| `libraryName` | Sign above the library shelves. |
| `receptionTitle`, `receptionSubtitle` | Two lines on the reception counter. |
| `mascotName` | The office cat's name ("*organization* *mascotName*" for screen readers). |
| `palette` | `primary`, `primaryDark`, `primaryLight`, `accent`: walls, desks, trims and signage. |
| `assistantLook` | How the assistant robot is drawn (see *Looks*). |
| `colleagues` | The five "joining soon" colleagues, keyed by seat: `hr`, `ops`, `cl`, `cr` (pod desks) and `cs` (reception). Each has `name` (name tag), `title`, `pitch` (info card line), `deskLabel` (sign on the pod desk; ignored for `cs`) and `look`. `cr` steps in when a safety check blocks an answer. |
| `shelves` | Exactly three library shelves (A, B, C, searched in that order): `letter`, `label` (on the shelf), `fullName` (on the search note) and `bookColor`. |
| `lines` | What the cast says: `greetings` (assistant clicked), `receive` (question arrives), `deliver` (answer handed over), `pantryBreak` (assistant's break), `pantryReady` (pantry machine clicked), `phone` (customer service calls), `banter` (pairs of lines two colleagues trade in the pantry), `cat` (cat petted), `employeeOfTheMonth` (the frame clicked). Each list needs at least one entry. |

**Looks.** `vest`, `trim`, `ear` and `shoe` are colours. `accessory` is one of
`antenna`, `cap`, `heart_antenna`, `pencil`, `glasses`, `helmet`, `headset`; `emblem` one of
`star`, `lanyard`, `folder`, `scales`, `shield`, `smile`; `heldProp` one of
`tablet`, `clipboard`, `folder`, `scroll` or `""` for empty hands; `deskPose` a
character pose such as `think`, `write`, `stamp`, `read`, `inspect` or `phone`.

### `m365`

Branding of the Microsoft 365 Copilot / Teams app package built by
`python -m m365_agent.manifest` and published by the `azd` postprovision hook
(see [docs/m365_copilot_agent.md](../docs/m365_copilot_agent.md)).

| Field | Used for |
| --- | --- |
| `shortName` (max 30), `fullName` (max 100) | App name in Teams and Copilot. |
| `shortDescription` (max 80), `fullDescription` (max 4000) | App descriptions. |
| `accentColor` | Background behind the colour icon. |
| `developerName` (max 32) | Publisher shown in the app details. |
| `colorIcon`, `outlineIcon` | The 192 x 192 colour icon and the 32 x 32 white-on-transparent outline icon. |

`M365_AGENT_SHORT_NAME`, `M365_AGENT_FULL_NAME` and `M365_AGENT_ICON_DIR` still
override the names and icons for one environment. The Azure Bot resource's
display name comes from `M365_AGENT_DISPLAY_NAME`; pin it in `deployment.env`
to keep it with the persona.

### `deployment`

`deployment.env` lists azd environment values the persona **owns**, for
example:

```json
"deployment": {
  "env": {
    "ENABLE_M365_AGENT": "true",
    "M365_AGENT_DISPLAY_NAME": "Contoso Knowledge Assistant",
    "CWYD_WEB_SEARCH_ALLOWED_DOMAINS": "learn.microsoft.com,www.contoso.com"
  }
}
```

Before every `azd provision` / `azd up`, the preprovision hook
(`infra/scripts/pre-provision/apply_persona.py`) writes these values into the
azd environment with `azd env set`. A persona-owned value replaces a different
value already in the azd environment (the hook reports it), so the persona stays
the one place to change it; remove a key from the persona to manage it per
environment with `azd env set` again. Keys the persona does not list keep their
azd value or the template default. Any parameter in
[docs/customizing_azd_parameters.md](../docs/customizing_azd_parameters.md) can
be listed. Values are strings; never list secrets.

The `default` persona owns no settings, so the accelerator's defaults apply.
