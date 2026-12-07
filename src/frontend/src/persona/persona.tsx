/**
 * The active persona package, validated once at load.
 *
 * `@persona` is a build-time alias for the persona folder selected by
 * `CWYD_PERSONA` (see `persona.config.ts` and `personas/README.md`), so
 * `@persona/persona.json` is that persona's file. `parsePersona` checks it
 * field by field (unknown or missing fields, colours, enum values, asset
 * paths), fills the `{assistant}` / `{organization}` tokens and resolves
 * web asset paths to the URLs the build serves them from. A malformed
 * persona fails loudly at startup, naming the offending field.
 */
import type { BrandVariants } from "@fluentui/react-components";
import rawPersona from "@persona/persona.json";
import { Accessory, CharacterPose, Emblem, EmployeeId, HeldProp } from "@/models/office";
import { COLLEAGUE_IDS, PersonaToken } from "@/models/persona";
import type {
  ColleagueId,
  Persona,
  PersonaColleague,
  PersonaLook,
  PersonaOffice,
  PersonaShelf,
} from "@/models/persona";

/** URL prefix the build serves the persona's `assets/` folder under. */
export const PERSONA_ASSET_BASE = "/persona/";

const ASSET_PREFIX = "assets/";
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const ENV_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const LOOK_FIELDS = ["vest", "trim", "ear", "shoe", "accessory", "emblem", "heldProp", "deskPose"] as const;
const BRAND_STOPS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100", "110", "120", "130", "140", "150", "160"] as const;

/** A persona file that does not match the expected shape. */
export class PersonaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonaError";
  }
}

type Fields = Readonly<Record<string, unknown>>;
type Copy = (value: unknown, path: string, allowEmpty?: boolean) => string;
type Copies = (value: unknown, path: string, minItems?: number) => readonly string[];

function fail(path: string, problem: string): never {
  throw new PersonaError(`persona.json ${path === "" ? "root" : `field "${path}"`} ${problem}`);
}

function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

/** An object with exactly `keys`: no unknown and no missing fields. */
function fields(value: unknown, path: string, keys: readonly string[]): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "must be an object.");
  const object = value as Fields;
  const extra = Object.keys(object).filter((key) => !keys.includes(key));
  if (extra.length > 0) fail(path, `has unknown field(s): ${extra.join(", ")}.`);
  const missing = keys.filter((key) => !(key in object));
  if (missing.length > 0) fail(path, `is missing field(s): ${missing.join(", ")}.`);
  return object;
}

function list(value: unknown, path: string, minItems: number): readonly unknown[] {
  if (!Array.isArray(value)) fail(path, "must be a list.");
  const items = value as readonly unknown[];
  if (items.length < minItems) fail(path, `must list at least ${String(minItems)} item(s).`);
  return items;
}

function text(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== "string") fail(path, "must be a string.");
  if (!allowEmpty && value.trim() === "") fail(path, "must not be empty.");
  return value;
}

function color(value: unknown, path: string): string {
  const hex = text(value, path);
  if (!COLOR_PATTERN.test(hex)) fail(path, `must be a #RRGGBB colour, not "${hex}".`);
  return hex;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  const name = text(value, path);
  const match = allowed.find((candidate) => candidate === name);
  if (match === undefined) fail(path, `must be one of: ${allowed.join(", ")}.`);
  return match;
}

/** A path inside the persona's `assets/` folder, e.g. `assets/logo.svg`. */
function assetPath(value: unknown, path: string): string {
  const relative = text(value, path);
  if (!relative.startsWith(ASSET_PREFIX) || relative.includes("..") || relative.includes("\\")) {
    fail(path, `must be a path inside the persona's assets/ folder, not "${relative}".`);
  }
  return relative;
}

function assetUrl(value: unknown, path: string, allowEmpty = false): string {
  if (allowEmpty && value === "") return "";
  return `${PERSONA_ASSET_BASE}${assetPath(value, path)}`;
}

function brandColors(value: unknown, path: string): BrandVariants {
  const ramp = fields(value, path, BRAND_STOPS);
  const stop = (key: (typeof BRAND_STOPS)[number]): string => color(ramp[key], join(path, key));
  return {
    10: stop("10"),
    20: stop("20"),
    30: stop("30"),
    40: stop("40"),
    50: stop("50"),
    60: stop("60"),
    70: stop("70"),
    80: stop("80"),
    90: stop("90"),
    100: stop("100"),
    110: stop("110"),
    120: stop("120"),
    130: stop("130"),
    140: stop("140"),
    150: stop("150"),
    160: stop("160"),
  };
}

function look(value: unknown, path: string): PersonaLook {
  const raw = fields(value, path, LOOK_FIELDS);
  const heldProp = text(raw.heldProp, join(path, "heldProp"), true);
  return {
    vest: color(raw.vest, join(path, "vest")),
    trim: color(raw.trim, join(path, "trim")),
    ear: color(raw.ear, join(path, "ear")),
    shoe: color(raw.shoe, join(path, "shoe")),
    accessory: oneOf(raw.accessory, Object.values(Accessory), join(path, "accessory")),
    emblem: oneOf(raw.emblem, Object.values(Emblem), join(path, "emblem")),
    heldProp: heldProp === "" ? null : oneOf(heldProp, Object.values(HeldProp), join(path, "heldProp")),
    deskPose: oneOf(raw.deskPose, Object.values(CharacterPose), join(path, "deskPose")),
  };
}

function deploymentEnv(value: unknown, path: string): Readonly<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "must be an object.");
  const env: Record<string, string> = {};
  for (const [key, setting] of Object.entries(value as Fields)) {
    if (!ENV_KEY_PATTERN.test(key)) fail(join(path, key), "must be an UPPER_SNAKE_CASE environment variable name.");
    env[key] = text(setting, join(path, key), true);
  }
  return env;
}

function parseOffice(value: unknown, copy: Copy, copies: Copies): PersonaOffice {
  const office = fields(value, "office", [
    "name",
    "badge",
    "libraryName",
    "receptionTitle",
    "receptionSubtitle",
    "mascotName",
    "palette",
    "assistantLook",
    "colleagues",
    "shelves",
    "lines",
  ]);
  const palette = fields(office.palette, "office.palette", ["primary", "primaryDark", "primaryLight", "accent"]);
  const colleagues = fields(office.colleagues, "office.colleagues", COLLEAGUE_IDS);
  const colleague = (id: ColleagueId): PersonaColleague => {
    const path = `office.colleagues.${id}`;
    const raw = fields(colleagues[id], path, ["name", "title", "pitch", "deskLabel", "look"]);
    return {
      name: copy(raw.name, join(path, "name")),
      title: copy(raw.title, join(path, "title")),
      pitch: copy(raw.pitch, join(path, "pitch")),
      deskLabel: copy(raw.deskLabel, join(path, "deskLabel"), true),
      look: look(raw.look, join(path, "look")),
    };
  };
  const shelfList = list(office.shelves, "office.shelves", 3);
  if (shelfList.length !== 3) fail("office.shelves", "must list exactly 3 shelves (A, B and C).");
  const shelf = (index: number): PersonaShelf => {
    const path = `office.shelves[${String(index)}]`;
    const raw = fields(shelfList[index], path, ["letter", "label", "fullName", "bookColor"]);
    return {
      letter: copy(raw.letter, join(path, "letter")),
      label: copy(raw.label, join(path, "label")),
      fullName: copy(raw.fullName, join(path, "fullName")),
      bookColor: color(raw.bookColor, join(path, "bookColor")),
    };
  };
  const lines = fields(office.lines, "office.lines", [
    "greetings",
    "receive",
    "deliver",
    "pantryBreak",
    "pantryReady",
    "phone",
    "banter",
    "cat",
    "employeeOfTheMonth",
  ]);
  const banter = list(lines.banter, "office.lines.banter", 1).map((pair, index): readonly [string, string] => {
    const path = `office.lines.banter[${String(index)}]`;
    const turns = list(pair, path, 2);
    if (turns.length !== 2) fail(path, "must be a pair of lines.");
    return [copy(turns[0], `${path}[0]`), copy(turns[1], `${path}[1]`)];
  });

  return {
    name: copy(office.name, "office.name"),
    badge: copy(office.badge, "office.badge"),
    libraryName: copy(office.libraryName, "office.libraryName"),
    receptionTitle: copy(office.receptionTitle, "office.receptionTitle"),
    receptionSubtitle: copy(office.receptionSubtitle, "office.receptionSubtitle"),
    mascotName: copy(office.mascotName, "office.mascotName"),
    palette: {
      primary: color(palette.primary, "office.palette.primary"),
      primaryDark: color(palette.primaryDark, "office.palette.primaryDark"),
      primaryLight: color(palette.primaryLight, "office.palette.primaryLight"),
      accent: color(palette.accent, "office.palette.accent"),
    },
    assistantLook: look(office.assistantLook, "office.assistantLook"),
    colleagues: {
      [EmployeeId.HumanResources]: colleague(EmployeeId.HumanResources),
      [EmployeeId.Operations]: colleague(EmployeeId.Operations),
      [EmployeeId.ContractLegal]: colleague(EmployeeId.ContractLegal),
      [EmployeeId.ComplianceRisk]: colleague(EmployeeId.ComplianceRisk),
      [EmployeeId.CustomerService]: colleague(EmployeeId.CustomerService),
    },
    shelves: [shelf(0), shelf(1), shelf(2)],
    lines: {
      greetings: copies(lines.greetings, "office.lines.greetings"),
      receive: copies(lines.receive, "office.lines.receive"),
      deliver: copies(lines.deliver, "office.lines.deliver"),
      pantryBreak: copies(lines.pantryBreak, "office.lines.pantryBreak"),
      pantryReady: copy(lines.pantryReady, "office.lines.pantryReady"),
      phone: copies(lines.phone, "office.lines.phone"),
      banter,
      cat: copies(lines.cat, "office.lines.cat"),
      employeeOfTheMonth: copy(lines.employeeOfTheMonth, "office.lines.employeeOfTheMonth"),
    },
  };
}

/**
 * Validate a parsed `persona.json`, fill its `{assistant}` and
 * `{organization}` tokens and resolve its web asset URLs.
 *
 * @throws PersonaError naming the first field that does not fit.
 */
export function parsePersona(raw: unknown): Persona {
  const root = fields(raw, "", ["description", "organization", "assistant", "branding", "chat", "office", "m365", "deployment"]);
  const organization = fields(root.organization, "organization", ["name"]);
  const organizationName = text(organization.name, "organization.name");
  const assistant = fields(root.assistant, "assistant", ["name", "title", "tagline", "profile"]);
  const assistantName = text(assistant.name, "assistant.name");

  const fill = (value: string): string =>
    value.replaceAll(PersonaToken.Assistant, assistantName).replaceAll(PersonaToken.Organization, organizationName);
  const copy: Copy = (value, path, allowEmpty = false) => fill(text(value, path, allowEmpty));
  const copies: Copies = (value, path, minItems = 1) =>
    list(value, path, minItems).map((item, index) => copy(item, `${path}[${String(index)}]`));

  const branding = fields(root.branding, "branding", ["appTitle", "headerTitle", "headerSubtitle", "logo", "favicon", "brandColors"]);
  const chat = fields(root.chat, "chat", ["heroImage", "heroImageAlt", "emptyStateTitle", "emptyStateSubtitle", "suggestedQuestions"]);
  const m365 = fields(root.m365, "m365", [
    "shortName",
    "fullName",
    "shortDescription",
    "fullDescription",
    "accentColor",
    "developerName",
    "colorIcon",
    "outlineIcon",
  ]);
  const deployment = fields(root.deployment, "deployment", ["env"]);

  return {
    description: text(root.description, "description"),
    organization: { name: organizationName },
    assistant: {
      name: assistantName,
      title: copy(assistant.title, "assistant.title"),
      tagline: copy(assistant.tagline, "assistant.tagline"),
      profile: copies(assistant.profile, "assistant.profile"),
    },
    branding: {
      appTitle: copy(branding.appTitle, "branding.appTitle"),
      headerTitle: copy(branding.headerTitle, "branding.headerTitle"),
      headerSubtitle: copy(branding.headerSubtitle, "branding.headerSubtitle", true),
      logo: assetUrl(branding.logo, "branding.logo"),
      favicon: assetUrl(branding.favicon, "branding.favicon"),
      brandColors: brandColors(branding.brandColors, "branding.brandColors"),
    },
    chat: {
      heroImage: assetUrl(chat.heroImage, "chat.heroImage", true),
      heroImageAlt: copy(chat.heroImageAlt, "chat.heroImageAlt", true),
      emptyStateTitle: copy(chat.emptyStateTitle, "chat.emptyStateTitle"),
      emptyStateSubtitle: copy(chat.emptyStateSubtitle, "chat.emptyStateSubtitle", true),
      suggestedQuestions: copies(chat.suggestedQuestions, "chat.suggestedQuestions", 0),
    },
    office: parseOffice(root.office, copy, copies),
    m365: {
      shortName: copy(m365.shortName, "m365.shortName"),
      fullName: copy(m365.fullName, "m365.fullName"),
      shortDescription: copy(m365.shortDescription, "m365.shortDescription"),
      fullDescription: copy(m365.fullDescription, "m365.fullDescription"),
      accentColor: color(m365.accentColor, "m365.accentColor"),
      developerName: copy(m365.developerName, "m365.developerName"),
      colorIcon: assetPath(m365.colorIcon, "m365.colorIcon"),
      outlineIcon: assetPath(m365.outlineIcon, "m365.outlineIcon"),
    },
    deployment: { env: deploymentEnv(deployment.env, "deployment.env") },
  };
}

/** The persona this build was made for. */
export const PERSONA: Persona = parsePersona(rawPersona);
