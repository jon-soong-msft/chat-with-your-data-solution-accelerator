# Getting support

This is a community project. It is **not** an official Microsoft product and is not supported by
Microsoft or by Microsoft support channels.

## Ask a question or report a bug

Search the [issues](https://github.com/jon-soong-msft/chat-with-your-data-solution-accelerator/issues)
first, then open a new one with the steps to reproduce, the deployment settings you changed, and any
error messages (remove subscription IDs, tenant IDs, resource names and other environment-specific
values before you paste them). See [CONTRIBUTING.md](CONTRIBUTING.md#report-a-bug-or-request-a-feature).

Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Troubleshoot a deployment

- [Troubleshooting steps](docs/TroubleShootingSteps.md) cover common deployment and runtime errors.
- With monitoring on (`ENABLE_MONITORING`, the default), the backend and the ingestion worker send
  requests, traces and exceptions to Application Insights, and container logs go to the
  Log Analytics workspace in your resource group.
- `azd env get-values` lists the settings and endpoints of your deployment.

## Upstream project

This accelerator builds on Microsoft's
[Chat with your data solution accelerator](https://github.com/Azure-Samples/chat-with-your-data-solution-accelerator).
Report issues that also occur in the upstream project there.
