/**
 * Build-time persona package selection for the web app.
 *
 * `CWYD_PERSONA` (default `default`) names a folder under `personas/` at the
 * repository root, or under `CWYD_PERSONAS_DIR` when set (the frontend image
 * sets it). The plugin:
 *   - aliases `@persona` to that folder, so `@persona/persona.json` is the
 *     active persona (validated by `src/persona/persona.tsx`);
 *   - serves the folder's `assets/` at `/persona/assets/` in development and
 *     copies them to `dist/persona/assets/` on build;
 *   - writes the persona's browser-tab title and favicon into `index.html`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { searchForWorkspaceRoot, type Plugin } from "vite";

export const DEFAULT_PERSONA_ID = "default";
export const PERSONA_ASSET_BASE = "/persona/";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_PERSONAS_DIR = path.resolve(HERE, "../../personas");
const PERSONA_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const PERSONA_FILE = "persona.json";
const ASSETS_DIR = "assets";
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

export interface PersonaEnv {
  readonly CWYD_PERSONA?: string | undefined;
  readonly CWYD_PERSONAS_DIR?: string | undefined;
}

export interface ResolvedPersona {
  readonly id: string;
  /** Absolute path of the persona folder. */
  readonly dir: string;
}

/** Resolve the persona folder selected by `CWYD_PERSONA` / `CWYD_PERSONAS_DIR`. */
export function resolvePersona(env: PersonaEnv = process.env): ResolvedPersona {
  const id = env.CWYD_PERSONA?.trim() || DEFAULT_PERSONA_ID;
  if (!PERSONA_ID_PATTERN.test(id)) {
    throw new Error(`CWYD_PERSONA "${id}" must use lowercase letters, digits and hyphens only.`);
  }
  const root = env.CWYD_PERSONAS_DIR?.trim() || REPO_PERSONAS_DIR;
  const dir = path.resolve(root, id);
  if (!existsSync(path.join(dir, PERSONA_FILE))) {
    throw new Error(`Persona "${id}" not found: ${path.join(dir, PERSONA_FILE)} does not exist.`);
  }
  return { id, dir };
}

/** Files under `dir`, as forward-slash paths relative to it. */
export function listAssetFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      files.push(...listAssetFiles(path.join(dir, entry.name)).map((child) => `${entry.name}/${child}`));
    } else if (entry.isFile()) {
      files.push(entry.name);
    }
  }
  return files.sort();
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

interface PersonaHead {
  readonly title: string;
  readonly favicon: string;
}

/** The tab title and favicon URL from the persona's `branding` section. */
export function readPersonaHead(dir: string): PersonaHead {
  const persona = JSON.parse(readFileSync(path.join(dir, PERSONA_FILE), "utf-8")) as {
    branding?: { appTitle?: unknown; favicon?: unknown };
  };
  const title = persona.branding?.appTitle;
  const favicon = persona.branding?.favicon;
  if (typeof title !== "string" || typeof favicon !== "string") {
    throw new Error(`${path.join(dir, PERSONA_FILE)}: branding.appTitle and branding.favicon must be strings.`);
  }
  return { title, favicon: `${PERSONA_ASSET_BASE}${favicon}` };
}

export function personaPlugin(env: PersonaEnv = process.env): Plugin {
  const persona = resolvePersona(env);
  const assetsDir = path.join(persona.dir, ASSETS_DIR);
  const assetUrlPrefix = `${PERSONA_ASSET_BASE}${ASSETS_DIR}/`;
  return {
    name: "cwyd-persona",
    config() {
      return {
        resolve: { alias: { "@persona": persona.dir } },
        server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), persona.dir] } },
      };
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split("?")[0] ?? "";
        if (!url.startsWith(assetUrlPrefix)) {
          next();
          return;
        }
        const file = path.resolve(assetsDir, decodeURIComponent(url.slice(assetUrlPrefix.length)));
        if (!file.startsWith(assetsDir + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        response.setHeader("Content-Type", CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const relative of listAssetFiles(assetsDir)) {
        this.emitFile({
          type: "asset",
          fileName: `${assetUrlPrefix.slice(1)}${relative}`,
          source: readFileSync(path.join(assetsDir, relative)),
        });
      }
    },
    transformIndexHtml(html) {
      const head = readPersonaHead(persona.dir);
      return {
        html: html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(head.title)}</title>`),
        tags: [{ tag: "link", attrs: { rel: "icon", href: head.favicon }, injectTo: "head" }],
      };
    },
  };
}
