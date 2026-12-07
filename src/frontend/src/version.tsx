/**
 * Single source of truth for the release number shown in the app footer:
 * the `version` field of the frontend `package.json`. Bump it there (and add
 * a matching entry to the root CHANGELOG.md) when cutting a release.
 */
// package.json sits outside src/, so the '@/' alias cannot reach it.
// eslint-disable-next-line no-restricted-imports
import { version } from "../package.json";

export const APP_VERSION: string = version;
