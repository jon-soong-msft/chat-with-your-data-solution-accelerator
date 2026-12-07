/**
 * Vitest checks for the office cast: one roster entry per employee id,
 * the assistant as the only available employee, every name, title,
 * pitch and look taken from the persona, valid home stations and
 * colours, titles that would only repeat the name, and the office cat.
 */
import { describe, expect, it } from "vitest";
import { EmployeeId, EmployeeStatus, OFFICE_CAT_ID, StationId } from "@/models/office";
import type { OfficeEmployee } from "@/models/office";
import { COLLEAGUE_IDS } from "@/models/persona";
import { STATIONS } from "@/pages/office/officeLayout";
import {
  ASSISTANT_GREETINGS,
  ASSISTANT_PORTRAIT,
  OFFICE_CAT,
  OFFICE_ROSTER,
  actorLabel,
  rosterEntry,
  shownTitle,
} from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";

/** Who a character is in its label: the name, then the title unless it repeats the name. */
function who(name: string, title: string): string {
  return title === name ? name : `${name}, ${title}`;
}

describe("OFFICE_ROSTER", () => {
  it("has exactly one entry per employee id", () => {
    expect(OFFICE_ROSTER.map((e) => e.id).sort()).toEqual(
      [...Object.values(EmployeeId)].sort(),
    );
  });

  it("lists the assistant first, then the colleagues in persona order", () => {
    expect(OFFICE_ROSTER.map((e) => e.id)).toEqual([EmployeeId.Assistant, ...COLLEAGUE_IDS]);
  });

  it("makes the assistant the only available employee", () => {
    const available = OFFICE_ROSTER.filter((e) => e.status === EmployeeStatus.Available);
    expect(available.map((e) => e.id)).toEqual([EmployeeId.Assistant]);
  });

  it("takes the assistant's name, title, pitch and look from the persona", () => {
    expect(rosterEntry(EmployeeId.Assistant)).toMatchObject({
      name: PERSONA.assistant.name,
      title: PERSONA.assistant.title,
      pitch: PERSONA.assistant.tagline,
      home: StationId.AssistantDesk,
      look: PERSONA.office.assistantLook,
    });
  });

  it.each(COLLEAGUE_IDS)("takes colleague %s's name, title, pitch and look from the persona", (id) => {
    const colleague = PERSONA.office.colleagues[id];
    expect(rosterEntry(id)).toMatchObject({
      name: colleague.name,
      title: colleague.title,
      pitch: colleague.pitch,
      status: EmployeeStatus.JoiningSoon,
      look: colleague.look,
    });
  });

  it("homes colleagues at their pod desks and Customer Service at reception", () => {
    expect(COLLEAGUE_IDS.map((id) => rosterEntry(id).home)).toEqual([
      StationId.HrDesk,
      StationId.OpsDesk,
      StationId.LegalDesk,
      StationId.ComplianceDesk,
      StationId.Reception,
    ]);
  });

  it("gives everyone a distinct, defined home station", () => {
    const homes = OFFICE_ROSTER.map((e) => e.home);
    expect(new Set(homes).size).toBe(homes.length);
    for (const home of homes) expect(STATIONS[home].id).toBe(home);
  });

  it("uses six-digit hex colours for every look", () => {
    const hex = /^#[0-9a-f]{6}$/i;
    for (const { look } of OFFICE_ROSTER) {
      for (const colour of [look.vest, look.trim, look.ear, look.shoe]) {
        expect(colour).toMatch(hex);
      }
    }
  });

  it("gives everyone a one-line pitch for the info card", () => {
    for (const entry of OFFICE_ROSTER) expect(entry.pitch.trim()).not.toBe("");
  });
});

describe("rosterEntry", () => {
  it("looks an employee up by id", () => {
    expect(rosterEntry(EmployeeId.ComplianceRisk).name).toBe(PERSONA.office.colleagues[EmployeeId.ComplianceRisk].name);
  });

  it("throws for an unknown id", () => {
    expect(() => rosterEntry("nobody" as EmployeeId)).toThrow(/nobody/);
  });
});

describe("actorLabel", () => {
  it("says whether the assistant is available or working", () => {
    const assistant = who(PERSONA.assistant.name, PERSONA.assistant.title);
    expect(actorLabel(EmployeeId.Assistant, false)).toBe(`${assistant}, available`);
    expect(actorLabel(EmployeeId.Assistant, true)).toBe(`${assistant}, working on your question`);
  });

  it.each(COLLEAGUE_IDS)("marks colleague %s as joining soon", (id) => {
    const colleague = PERSONA.office.colleagues[id];
    expect(actorLabel(id, false)).toBe(`${who(colleague.name, colleague.title)}, joining soon`);
  });

  it("names the office cat after the organization and its mascot", () => {
    expect(actorLabel(OFFICE_CAT_ID, false)).toBe(`${PERSONA.organization.name} ${PERSONA.office.mascotName}`);
  });
});

describe("shownTitle", () => {
  const employee: OfficeEmployee = rosterEntry(EmployeeId.ContractLegal);

  it("shows the department title beside the name", () => {
    expect(shownTitle({ ...employee, name: "QA", title: "Quality Assurance" })).toBe("Quality Assurance");
  });

  it("hides a title that would only repeat the name", () => {
    expect(shownTitle({ ...employee, name: "QA", title: "QA" })).toBeNull();
  });
});

describe("office cat, greetings and portrait", () => {
  it("homes the cat on the sofa under the persona's mascot name", () => {
    expect(OFFICE_CAT).toEqual({ id: OFFICE_CAT_ID, name: PERSONA.office.mascotName, home: StationId.CatSofa });
  });

  it("greets with the persona's greeting lines", () => {
    expect(ASSISTANT_GREETINGS).toEqual(PERSONA.office.lines.greetings);
    expect(ASSISTANT_GREETINGS.length).toBeGreaterThanOrEqual(1);
  });

  it("pictures the assistant with the persona's hero image, or its logo when it has none", () => {
    expect(ASSISTANT_PORTRAIT).toBe(PERSONA.chat.heroImage === "" ? PERSONA.branding.logo : PERSONA.chat.heroImage);
    expect(ASSISTANT_PORTRAIT).not.toBe("");
  });
});
