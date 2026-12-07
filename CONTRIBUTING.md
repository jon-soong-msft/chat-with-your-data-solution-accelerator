# Contributing

Contributions and suggestions are welcome. This is a community project built on Microsoft's
[Chat with your data solution accelerator](https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator);
it is not an official Microsoft product. By submitting a contribution, you agree that it is licensed
under this repository's [MIT License](LICENSE.md).

Everyone taking part is expected to follow the [code of conduct](.github/CODE_OF_CONDUCT.md).

- [Report a bug or request a feature](#report-a-bug-or-request-a-feature)
- [Set up a development environment](#set-up-a-development-environment)
- [Engineering conventions](#engineering-conventions)
- [Submit a pull request](#submit-a-pull-request)

## Report a bug or request a feature

Search the [issues](https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/issues)
first. If your bug or idea isn't there, open a new issue and include:

- **Overview** - what happened, with the full error or stack trace;
- **Version** - the release shown in the app footer, or the commit you deployed;
- **Deployment settings** - the azd settings you changed, for example `DATABASE_TYPE` or
  `ENABLE_APP_GATEWAY` (never paste subscription IDs, tenant IDs, resource names or secrets);
- **Steps to reproduce** - an unambiguous list of steps;
- **Suggested fix** - if you can point to the cause.

For a larger feature, open an issue with your proposal before you start, so the approach can be
agreed first. Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Set up a development environment

Prerequisites: [uv](https://docs.astral.sh/uv/), Node.js 22 or later, and Docker for the local stack.
The [dev container](.devcontainer/) has everything installed.

```bash
uv sync --group dev          # Python environment from pyproject.toml / uv.lock
npm ci                       # web app and its test workspace
```

As upstream does, Python and npm packages resolve from Microsoft's public package mirrors, configured
by the `[[tool.uv.index]]` entry in `pyproject.toml` and by `.npmrc`; the lockfiles record those
sources.

Run the checks that CI runs before you open a pull request:

```bash
uv run pytest                # backend, functions, infra and shared gate tests
make lint                    # black --check and flake8
make typecheck               # pyright, strict over backend, functions core and M365 agent
npm test -- --run            # web app tests (vitest)
```

On Node.js 25 or later, set `NODE_OPTIONS=--no-experimental-webstorage` before `npm test`, so the
tests use the browser-like `localStorage` of their test environment instead of Node's own.

`make typecheck` must report zero errors. Where a third-party SDK's type information is incomplete,
suppress the specific rule on the line pyright reports (`# pyright: ignore[<rule>]`) with a comment
that names the SDK boundary.

To run the whole stack locally with Docker Compose, see
[docs/LocalDevelopmentSetup.md](docs/LocalDevelopmentSetup.md). Python packages are managed with
`uv` (`uv add <package>`), and web app packages with `npm` workspaces.

## Engineering conventions

The numbered engineering rules ("Hard Rules") that code comments cite, such as the provider
registry, the typed SSE channels, managed identity instead of secrets, and no environment-specific
values in tracked files, are defined in
[.github/copilot-instructions.md](.github/copilot-instructions.md). The tests under `tests/shared/`
enforce several of them.

Code comments also cite the upstream project's design records (for example "ADR 0007" or
`v2/docs/exception_handling_policy.md`). Those documents are published on the upstream
[`dev-v2` branch](https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator/tree/dev-v2/v2/docs).

Branding and copy belong in a persona package, not in code; see [personas/README.md](personas/README.md).

## Submit a pull request

1. Fork the repository and create a branch from `main`.
2. Make your change with tests, and run the checks above.
3. Name the pull request following [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/),
   for example `feat: add a persona field for the footer text`. The types are `feat`, `fix`, `docs`,
   `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`; add `!` after the type
   for a breaking change, for example `feat!`.
4. Describe the change and how you tested it in the pull request template.
5. Address review comments by pushing new commits to the same branch.

## Sync with upstream (maintainers)

```bash
git remote add upstream https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator.git
git fetch upstream
git merge upstream/main      # resolve conflicts, then run the checks above
```

Merge rather than rebase or squash, so the next sync starts from the last merged upstream commit.
Regenerate generated files instead of hand-merging them: `uv lock`,
`npm install --package-lock-only`, `az bicep build` for the compiled `main.json` templates, and
`npx tsc -b` in `src/frontend` for `tsconfig.tsbuildinfo`. Keep this accelerator's sign-in design
(Easy Auth on the web app and an internal backend; see
[docs/authentication_setup.md](docs/authentication_setup.md)) when upstream changes authentication,
and record each sync in [CHANGELOG.md](CHANGELOG.md).

Thank you for your contribution!
