# Security policy

## Reporting a vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions or pull
requests.

Report them privately through GitHub's
[private vulnerability reporting](https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/security/advisories/new)
(the **Security** tab, then **Report a vulnerability**). Include:

- the type of issue, for example injection, broken access control or exposed credentials;
- the affected files, endpoints or deployment settings;
- the steps or a proof of concept to reproduce it;
- the impact, as you understand it.

You'll get an acknowledgement, and the fix is coordinated with you before details are made public.

Vulnerabilities in the Microsoft products and services this accelerator uses (Azure services, SDKs
and tools), rather than in this repository's code, should be reported to the
[Microsoft Security Response Center](https://msrc.microsoft.com/create-report).

## Supported versions

Security fixes are made on the `main` branch. Deploy from the latest `main` to receive them.

## Deployment guidance

The accelerator authenticates to Azure with a user-assigned managed identity and Azure RBAC, and
stores no application secrets. Review [docs/managed_identity.md](docs/managed_identity.md),
[docs/authentication_setup.md](docs/authentication_setup.md) and
[docs/app_gateway_waf.md](docs/app_gateway_waf.md) before you expose a deployment, and keep
environment-specific values in your azd environment (`.azure/<env>/.env`, which is git-ignored),
never in tracked files.
