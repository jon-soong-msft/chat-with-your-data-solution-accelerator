---
title: Set up authentication
description: Sign users in to Chat with Your Data with Microsoft Entra ID through Azure Container Apps built-in authentication.
ms.date: 2026-11-11
ms.topic: how-to
---

[Back to *Chat with your data* README](../README.md)

![Supporting documentation](images/supportingDocuments.png)

# Set Up Authentication in Azure Container Apps

Microsoft Entra ID sign-in (Container Apps built-in authentication, also
known as Easy Auth) is configured automatically as part of `azd up`. A
single `postprovision` hook ([`infra/scripts/post-provision/configure_easy_auth.ps1`](../infra/scripts/post-provision/configure_easy_auth.ps1)
/ `.sh`) creates (or reuses) one Microsoft Entra ID app registration and
wires it to the **frontend** Container App (`ca-frontend-<suffix>`, the
public web UI): unauthenticated browser requests are redirected to the
Microsoft login page.

## The backend API is not directly reachable

The backend Container App (`ca-backend-<suffix>`) has **internal-only
ingress** — it has no public endpoint at all, so there is no URL for
anyone to call directly, login or no login. The browser only ever talks
to the frontend's own origin; the frontend's ASGI app (`src/frontend/frontend_app.py`,
`proxy_backend`) reverse-proxies every `/api/*` call to the backend over
the Container Apps environment's internal network. Concretely:

- `GET /config` always reports an empty backend URL, so the SPA's API
  clients (`src/frontend/src/api/*.tsx`) build same-origin relative
  paths (`/api/...`) instead of an absolute cross-origin URL.
- Those relative calls land on the frontend Container App, which sits
  behind the same Easy Auth gate as the rest of the SPA — an
  unauthenticated request never reaches the proxy handler at all.
- The proxy forwards the request (method, headers, query string, and a
  streamed body/response — this is what keeps the chat SSE stream and
  large document uploads/downloads working) to the backend's internal
  FQDN. The `x-ms-client-principal*` identity headers pass through only
  while the frontend's `EASY_AUTH_ENABLED` setting is `true`: with Easy
  Auth on, the platform sets them after sign-in and discards any copy a
  browser sends. With it off, the proxy drops them, so a browser can't
  claim another user's identity or the Admin role.

No bearer tokens, token store, or extra storage account needed to achieve
this — an alternative design based on the Container Apps token store was
considered, but it needs a SAS URL, which several tenants (including
Microsoft's own sandbox tenants) block via a "no shared-key storage
access" policy. The reverse-proxy approach sidesteps that entirely.

## The API requires a signed-in identity

As defense in depth, the backend rejects any call to the chat,
history, files, speech and admin APIs that doesn't carry a signed-in
identity (a valid `x-ms-client-principal-id` header) with `401`, before
the request reaches the handler. `/api/health` stays open as a liveness
probe. The backend's `AZURE_REQUIRE_ADMIN_AUTH` setting controls this
check:

- Bicep sets it from `ENABLE_EASY_AUTH`, and the `postprovision` hook
  re-syncs it with the live sign-in setting, together with the frontend's
  `EASY_AUTH_ENABLED`.
- With sign-in off, the check is off too, so the shared default user can
  still chat.
- The Microsoft 365 agent sends the Teams user's Microsoft Entra object
  id, so its requests pass the check.
- Local and Docker Compose runs have no sign-in, so `.env.sample` and
  `docker/docker-compose.dev.yml` set it to `false`.

## Signing out

Once signed in, the account avatar in the top-right of the header opens a
menu with a **Sign out** item, which clears the Easy Auth session and
returns to the Microsoft login page. The avatar has no menu (nothing to
sign out of) when no identity provider is configured, matching local
development and any deployment with `ENABLE_EASY_AUTH=false`.

## Admin role

Anyone in your tenant can sign in and chat. The admin pages (**Ingest
data**, **Data set**, and **Configuration**, which includes the agent
instructions) and the `/api/admin` API behind them are limited to users
who hold the **Admin** app role on the sign-in app registration:

- The backend checks the role on every admin request, using the identity
  Easy Auth passes along. A request without a signed-in user gets `401`,
  and a signed-in user without the role gets `403`.
- The web app shows the **Admin** button only to admins. Anyone else who
  opens an admin link sees an "Admin access required" message instead.

The `postprovision` hook adds the **Admin** role to the app registration
and assigns it to the account that runs `azd up`, so the deployment
starts with one admin. Assigning app roles needs the Application
Administrator, Cloud Application Administrator, or Global Administrator
role (or ownership of the enterprise app). If the account running `azd up`
has none of these, the hook still adds the role but warns that it couldn't
assign it, and the admin pages stay closed until someone who has one of
those roles assigns the first admin as described below.

### Give someone admin access

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), go
   to **Enterprise applications** and open the app used for sign-in
   (`cwyd-easyauth-<suffix>`, unless you wired your own).
2. Select **Users and groups** > **Add user/group**.
3. Pick the users or groups, select the **Admin** role, and select
   **Assign**.
4. Ask them to sign out and sign in again. Roles are read at sign-in, so
   adding or removing the role takes effect at the next sign-in.

> [!NOTE]
> Assigning groups to an app requires Microsoft Entra ID P1 or P2. Without
> it, assign users directly.

### When the check applies

- The check runs only in deployed environments (the backend's
  `AZURE_ENVIRONMENT` is `production`). Local and Docker Compose runs have
  no sign-in, so the admin pages stay open there.
- With sign-in turned off (`ENABLE_EASY_AUTH=false`), nobody can pass the
  check, so the admin pages and API are closed in deployed environments.
  Turn sign-in back on to manage documents and settings.
- The frontend forwards identities to the API only while its
  `EASY_AUTH_ENABLED` setting is `true`. Bicep sets it from
  `ENABLE_EASY_AUTH`, and the `postprovision` hook re-syncs it with the
  live sign-in setting. If you turn Easy Auth on or off by hand in the
  Azure portal, set `EASY_AUTH_ENABLED` on the frontend Container App and
  `AZURE_REQUIRE_ADMIN_AUTH` on the backend Container App to match (`true`
  only while Easy Auth is on), or run `azd provision`.

> [!IMPORTANT]
> The backend trusts the identity headers it receives from the frontend
> proxy. Keep the backend's ingress internal (the default), and don't route
> a gateway or any other client straight to it.

## Behind the Application Gateway

With `ENABLE_APP_GATEWAY=true` (see [Application Gateway WAF edge](app_gateway_waf.md)),
users reach the frontend through the gateway, and the hook adjusts sign-in
to match:

- It registers the gateway's redirect URI
  (`https://<gateway host>/.auth/login/aad/callback`, from
  `AZURE_FRONTEND_URL`). Redirect URIs already on the app registration stay.
- Easy Auth builds its sign-in and sign-out redirects from the
  `X-Original-Host` and `X-Forwarded-Proto` headers the gateway adds
  (`--proxy-convention Custom`), so users return to the gateway's address,
  not the Container App's private one.
- When the frontend Container App is recreated (for example, when the
  gateway is turned on for an existing deployment), the hook wires it to the
  registration saved in `AZURE_EASY_AUTH_CLIENT_ID`, so Admin role holders
  keep their access. The new frontend gets a newly minted client secret.

The gateway forwards requests only to the frontend (and to the Microsoft
365 agent's `/api/messages`), never to the backend, and it never sets or
rewrites the identity headers.

## Opting out

Authentication is **on by default**. To skip it (for example, if your
tenant restricts self-service app registration, or you want to configure
it by hand), set the flag before `azd up` / `azd provision`:

```shell
azd env set ENABLE_EASY_AUTH false
```

Flipping the flag back and forth is safe to re-run: the hook enables or
disables sign-in on the frontend Container App, and the backend's API
identity check, to match, without touching the underlying app
registration. The backend's ingress stays internal either way — the two
concerns are independent. While sign-in is off, the admin pages and API
are closed in deployed environments (see [Admin role](#admin-role)).

## Troubleshooting / manual configuration

If the automatic step logs a warning (most commonly because the signed-in
principal isn't allowed to create app registrations in the tenant), `azd up`
still completes — the frontend is reachable without sign-in until you
configure it (the backend stays unreachable from the public internet
regardless). You can either ask a tenant admin to grant that permission
and re-run `azd provision`, or configure it by hand with the steps below.

### Prerequisites

- Access to **Microsoft Entra ID**
- Necessary permissions to create and manage **App Registrations**

### Add Authentication in the frontend Container App

1. Open the frontend Container App (`ca-frontend-<suffix>`) and click on `Authentication` from the left menu.

  ![Authentication](images/AppAuthentication.png)

2. Click on `+ Add identity provider` to see a list of identity providers.

  ![Authentication Identity](images/AppAuthenticationIdentity.png)

3. Click on `Identity Provider` dropdown to see a list of identity providers.

  ![Add Provider](images/AppAuthIdentityProvider.png)

4. Select the first option `Microsoft Entra Id` from the drop-down list and select `client secret expiration` under App registration.
> NOTE: If `Create new app registration` is disabled, then go to [Create new app registration](create_new_app_registration.md) and come back to this step to complete the app authentication.

 ![Add Provider](images/AppAuthIdentityProviderAdd.png)

5. Accept the default values and click on `Add` button to go back to the previous page with the identity provider added.

 ![Add Provider](images/AppAuthIdentityProviderAdded.png)

6. You have successfully added app authentication, and now required to log in to access the application. The backend Container App needs no equivalent configuration — its ingress is internal-only, so it was never reachable from outside Azure in the first place.
7. Set the frontend Container App's `EASY_AUTH_ENABLED` environment variable to `true` (for example, `az containerapp update --name <frontend-app> --resource-group <resource-group> --set-env-vars EASY_AUTH_ENABLED=true`), so the frontend passes the signed-in identity to the API.
8. In the app registration, open **App roles** > **Create app role** and create a role with display name **Admin**, allowed member types **Users/Groups**, and value `Admin`. Then assign admins as described in [Give someone admin access](#give-someone-admin-access).