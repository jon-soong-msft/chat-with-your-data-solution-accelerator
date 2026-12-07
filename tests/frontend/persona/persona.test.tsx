/**
 * Persona package loader: the active persona parses with its tokens filled
 * and its web assets served under `/persona/assets/`, every persona package
 * in the repository is valid and ships the assets it references, and a
 * malformed persona fails with the offending field's path.
 */
import { describe, expect, it } from "vitest";
import rawPersona from "@persona/persona.json";
import { EmployeeId } from "@/models/office";
import { PERSONA, PERSONA_ASSET_BASE, PersonaError, parsePersona } from "@/persona/persona";

const PACKAGES = import.meta.glob<unknown>("../../../personas/*/persona.json", {
  eager: true,
  import: "default",
});
const ASSET_FILES = new Set(Object.keys(import.meta.glob("../../../personas/*/assets/**/*")));

function editable(): any {
  return JSON.parse(JSON.stringify(rawPersona));
}

function rejects(edit: (persona: any) => void, message: string): void {
  const persona = editable();
  edit(persona);
  expect(() => parsePersona(persona)).toThrow(PersonaError);
  expect(() => parsePersona(persona)).toThrow(message);
}

describe("active persona", () => {
  it("fills every {assistant} and {organization} token", () => {
    const text = JSON.stringify(PERSONA);
    expect(text).not.toContain("{assistant}");
    expect(text).not.toContain("{organization}");
    expect(PERSONA.chat.emptyStateTitle).toContain(PERSONA.assistant.name);
  });

  it("serves web assets from the persona asset base", () => {
    expect(PERSONA.branding.logo.startsWith(`${PERSONA_ASSET_BASE}assets/`)).toBe(true);
    expect(PERSONA.branding.favicon.startsWith(`${PERSONA_ASSET_BASE}assets/`)).toBe(true);
  });

  it("keeps Microsoft 365 icon paths relative to the package", () => {
    expect(PERSONA.m365.colorIcon.startsWith("assets/")).toBe(true);
    expect(PERSONA.m365.outlineIcon.startsWith("assets/")).toBe(true);
  });
});

describe("persona packages in the repository", () => {
  const packages = Object.entries(PACKAGES);

  it("include the default persona", () => {
    expect(packages.map(([file]) => file)).toContain("../../../personas/default/persona.json");
  });

  it.each(packages)("%s is valid and ships its assets", (file, raw) => {
    const persona = parsePersona(raw);
    const folder = file.slice(0, -"persona.json".length);
    const webAssets = [persona.branding.logo, persona.branding.favicon, persona.chat.heroImage]
      .filter((url) => url !== "")
      .map((url) => url.slice(PERSONA_ASSET_BASE.length));
    for (const asset of [...webAssets, persona.m365.colorIcon, persona.m365.outlineIcon]) {
      expect(ASSET_FILES.has(`${folder}${asset}`), `${folder}${asset} is missing`).toBe(true);
    }
  });
});

describe("parsePersona", () => {
  it("turns an empty held prop into empty hands", () => {
    const persona = editable();
    persona.office.colleagues.hr.look.heldProp = "";
    expect(parsePersona(persona).office.colleagues[EmployeeId.HumanResources].look.heldProp).toBeNull();
  });

  it("fills tokens in office lines", () => {
    const persona = editable();
    persona.assistant.name = "Zed";
    persona.organization.name = "Northwind";
    persona.office.lines.greetings = ["I'm {assistant} of {organization}."];
    expect(parsePersona(persona).office.lines.greetings).toEqual(["I'm Zed of Northwind."]);
  });

  it("allows an empty hero image and no starter questions", () => {
    const persona = editable();
    persona.chat.heroImage = "";
    persona.chat.suggestedQuestions = [];
    const parsed = parsePersona(persona);
    expect(parsed.chat.heroImage).toBe("");
    expect(parsed.chat.suggestedQuestions).toEqual([]);
  });

  it("rejects an unknown field", () => {
    rejects((persona) => {
      persona.branding.tagline = "x";
    }, 'field "branding" has unknown field(s): tagline');
  });

  it("rejects a missing field", () => {
    rejects((persona) => {
      delete persona.chat.emptyStateTitle;
    }, 'field "chat" is missing field(s): emptyStateTitle');
  });

  it("rejects a malformed colour", () => {
    rejects((persona) => {
      persona.office.palette.primary = "teal";
    }, 'field "office.palette.primary" must be a #RRGGBB colour');
  });

  it("rejects an unknown look option", () => {
    rejects((persona) => {
      persona.office.colleagues.hr.look.accessory = "crown";
    }, 'field "office.colleagues.hr.look.accessory" must be one of');
  });

  it("rejects an asset outside the assets folder", () => {
    rejects((persona) => {
      persona.branding.logo = "../logo.png";
    }, 'field "branding.logo" must be a path inside the persona\'s assets/ folder');
  });

  it("rejects a deployment setting that is not an environment variable name", () => {
    rejects((persona) => {
      persona.deployment.env = { "enable-thing": "true" };
    }, 'field "deployment.env.enable-thing" must be an UPPER_SNAKE_CASE');
  });

  it("rejects anything but three shelves", () => {
    rejects((persona) => {
      persona.office.shelves = persona.office.shelves.slice(0, 2);
    }, 'field "office.shelves" must list at least 3 item(s)');
  });

  it("rejects a banter line that is not a pair", () => {
    rejects((persona) => {
      persona.office.lines.banter = [["just one line"]];
    }, 'field "office.lines.banter[0]" must list at least 2 item(s)');
  });

  it("rejects a blank assistant name", () => {
    rejects((persona) => {
      persona.assistant.name = "  ";
    }, 'field "assistant.name" must not be empty');
  });
});
