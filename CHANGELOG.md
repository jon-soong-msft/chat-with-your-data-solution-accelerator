# Changelog

All notable changes to this accelerator are documented in this file. It builds on the upstream
[Chat with your data solution accelerator](https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator)
and is kept in sync with upstream `main`, most recently at upstream commit `f54ac8f` (upstream pull request
#2410, 2026-12-01); everything listed below is in addition to upstream.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). The release number shown in the app footer comes from the
`version` field of [src/frontend/package.json](src/frontend/package.json); keep it in sync with the latest entry below.

## [Unreleased]

## [2.1.0] - 2026-12-07

Synced with upstream `main` at `f54ac8f`.

### Changed

- Dependencies follow upstream: newer Python security floors (urllib3, certifi, oauthlib, PyJWT, anyio, langgraph-sdk) and OpenTelemetry pins, npm security overrides (js-yaml, brace-expansion, nanoid, postcss), and Vite 8.2.4.
- Python and npm packages resolve from Microsoft's public package mirrors, as upstream does: the `[[tool.uv.index]]` in `pyproject.toml`, `.npmrc`, and the container images.
- The container images and CI build the web app on Node.js 22, and the GitHub Actions in the workflows are pinned to commit SHAs.
- CI also runs the pyright type check (`make typecheck`), and formatting follows black 26.
- The post-deployment step installs only the `provision` dependency group and gives the deploying user the Container Apps Contributor role on the resource group.
- The jumpbox VM in the private-networking topology is no longer pinned to availability zone 1.

### Fixed

- PostgreSQL deployments no longer fail on the PostgreSQL module's Advanced Threat Protection setting.
- The quota-check CI helper checks the models this accelerator deploys (`gpt-5.6-sol` and `text-embedding-3-small`).

### Security

- While sign-in is on, the backend rejects chat, history, files, speech and admin API calls that don't carry a signed-in identity (`AZURE_REQUIRE_ADMIN_AUTH`, set from `ENABLE_EASY_AUTH`). Local runs keep it off: the dev Docker Compose stack and `.env.sample` set it to `false`; add `AZURE_REQUIRE_ADMIN_AUTH=false` to an existing `.env`.
- Without `BACKEND_CORS_ORIGINS`, the backend no longer accepts cross-origin requests from any site while that check is on.
- Web pages ingested by URL are stored with a base URL pointing at the source and a policy that blocks their scripts, so opening a citation can't run a page's scripts in the app's origin.

## [2.0.0] - 2026-12-07

First public release of the accelerator baseline, built on upstream commit `b5848ec` (upstream pull request #2349).

### Added

- **Persona packages.** One folder, `personas/<id>/`, holds everything user-facing: the assistant's name and identity in the prompt, the web app's title, logo, favicon and brand colours, the empty-chat greeting and starter questions, the AI Office's cast, signage, colours and lines, the Microsoft 365 / Teams app's names, descriptions, accent colour and icons, and the azd settings the persona owns. Select one with `azd env set CWYD_PERSONA <id>` (default `default`); text can use `{assistant}` and `{organization}` tokens. The test suites validate every persona in the repository. See [personas/README.md](personas/README.md).
- **AI Office view.** A playful view of the chat page (header button "Office view", or `?view=office`) shows the assistant acting out each answer in an isometric office: it reads the question, pulls a book from the library for each knowledge-base search, types at the research-corner laptop for web searches, writes the answer while pinning numbered sources, and hands it over. A spotlight follows it while it works, safety blocks bring in the Compliance & Risk colleague, a "Today at the office" board counts the day's activity in the browser only, and the chat stays beside it in a resizable drawer. The office narrates progress for screen readers, works with the keyboard, has a night theme and respects reduced motion.
- **Live ingestion pipeline.** Uploads and URL ingestion show an animated, collapsible card per document that follows it through upload, parsing, chunking, embedding and indexing.
- **Microsoft 365 Copilot and Teams.** An optional Microsoft 365 Agents SDK custom engine agent (`src/m365_agent/`, `ENABLE_M365_AGENT`) brings the same grounded, cited answers into Microsoft 365 Copilot Chat and Teams. `azd up` can publish it to the tenant's Teams app catalog and install it for the signed-in admin. See [docs/m365_copilot_agent.md](docs/m365_copilot_agent.md).
- **Sign-in.** Microsoft Entra ID sign-in (Container Apps Easy Auth) is configured by `azd up` (`ENABLE_EASY_AUTH`, on by default), with a sign-out menu on the account avatar. See [docs/authentication_setup.md](docs/authentication_setup.md).
- **Admin role and activity log.** The admin console is limited to users with the Entra **Admin** app role, which `azd up` gives to the deploying account. An **Activity log** page lists who changed the configuration or ingested, reprocessed or deleted documents, and when; user audit records cover deleted chats and messages blocked by a safety guard.
- **Application Gateway WAF v2 edge.** Optional (`ENABLE_APP_GATEWAY`): every request from the internet is checked against the Microsoft Default Rule Set and Bot Manager rules, plain HTTP redirects to HTTPS, and the Container Apps stay private. Without your own certificate, `azd up` creates a self-signed one. `APP_GATEWAY_MIN_CAPACITY` (default 1) sets the reserved capacity. See [docs/app_gateway_waf.md](docs/app_gateway_waf.md).
- **Domain-restricted web search** for the `agent_framework` orchestrator (`CWYD_WEB_SEARCH_ALLOWED_DOMAINS`), with the allowed domains shown on the admin Data set page.
- **Chat experience.** Inline citation superscripts that open the citation panel; "Show traces" on answers that used tools, an animated timeline of each step with the end-to-end latency; "Try these next" starter cards; multi-line message input (Enter to send); the deployed release version in the app footer.
- **Deployment automation.** The `azd` postprovision hook configures sign-in, builds the images in Azure Container Registry, rolls out new revisions and runs the post-deployment setup. `LOG_ANALYTICS_RETENTION_DAYS` (default 365) sets how long logs are kept.
- A bill of materials ([docs/bom.md](docs/bom.md)) and an architecture overview of what this accelerator adds ([docs/fork_changes.md](docs/fork_changes.md)).

### Changed

- Defaults use Cosmos DB, monitoring and the `gpt-5.6-sol` model. The per-file upload limit is 200 MiB.
- The default answering prompt takes the assistant's identity from the persona, and asks clarifying questions about pasted correspondence or drafts instead of rewriting them.
- The answer disclaimer reads "AI-generated response. Please verify against the cited sources before use."
- `azd up` turns on sign-in before it rolls out new app images, and keeps an existing sign-in app registration's redirect URIs.

### Fixed

- Out-of-memory failures on large PDFs: raw bytes are sent to Document Intelligence.
- The backend now sends requests, errors and log messages to Application Insights, and writes informational logs at `AZURE_LOG_LEVEL`.
- The ingestion worker no longer logs its own uploads to Application Insights in an endless loop.

### Removed

- The ingestion Function app's unused, unauthenticated HTTP endpoints (`/api/add_url`, `/api/batch_start`, `/api/search_skill`, `/api/health`). Admin URL ingestion and Reprocess run in the backend.

### Security

- The backend API is not reachable from the internet: its ingress is internal-only and the web app reverse-proxies API calls. The ingestion Function app is internal and queue-only.
- The admin API rejects requests without the Admin role in deployed environments (401 when not signed in, 403 without the role).
- The web app forwards the signed-in identity to the API only while sign-in is on, so a browser can't claim another user's identity or the Admin role.
- With the Application Gateway on, no Container App is reachable from the internet directly, and the gateway never sets the identity headers the backend trusts.
