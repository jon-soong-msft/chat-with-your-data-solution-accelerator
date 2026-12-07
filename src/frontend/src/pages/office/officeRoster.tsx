/**
 * The office cast, taken from the persona: the assistant, the one
 * employee who answers questions, and the department colleagues who are
 * joining soon, each with a name tag, role title, home station,
 * info-card line and look (vest colours, head accessory, chest emblem,
 * carried prop and desk routine), plus the office cat.
 */
import { EmployeeId, EmployeeStatus, OFFICE_CAT_ID, StationId } from "@/models/office";
import type { ActorId, OfficeEmployee } from "@/models/office";
import { COLLEAGUE_IDS } from "@/models/persona";
import type { ColleagueId, PersonaLook } from "@/models/persona";
import { PERSONA } from "@/persona/persona";

/** How an employee is drawn. */
export type EmployeeLook = PersonaLook;

export interface RosterEntry extends OfficeEmployee {
  readonly look: EmployeeLook;
}

export interface OfficeCat {
  readonly id: typeof OFFICE_CAT_ID;
  readonly name: string;
  readonly home: StationId;
}

/** Where each colleague works: a pod desk, or the reception counter. */
const COLLEAGUE_HOMES: Readonly<Record<ColleagueId, StationId>> = {
  [EmployeeId.HumanResources]: StationId.HrDesk,
  [EmployeeId.Operations]: StationId.OpsDesk,
  [EmployeeId.ContractLegal]: StationId.LegalDesk,
  [EmployeeId.ComplianceRisk]: StationId.ComplianceDesk,
  [EmployeeId.CustomerService]: StationId.Reception,
};

function colleagueEntry(id: ColleagueId): RosterEntry {
  const colleague = PERSONA.office.colleagues[id];
  return {
    id,
    name: colleague.name,
    title: colleague.title,
    status: EmployeeStatus.JoiningSoon,
    home: COLLEAGUE_HOMES[id],
    pitch: colleague.pitch,
    look: colleague.look,
  };
}

export const OFFICE_ROSTER: readonly RosterEntry[] = [
  {
    id: EmployeeId.Assistant,
    name: PERSONA.assistant.name,
    title: PERSONA.assistant.title,
    status: EmployeeStatus.Available,
    home: StationId.AssistantDesk,
    pitch: PERSONA.assistant.tagline,
    look: PERSONA.office.assistantLook,
  },
  ...COLLEAGUE_IDS.map(colleagueEntry),
];

export const OFFICE_CAT: OfficeCat = {
  id: OFFICE_CAT_ID,
  name: PERSONA.office.mascotName,
  home: StationId.CatSofa,
};

/** What the assistant says when someone clicks it. */
export const ASSISTANT_GREETINGS: readonly string[] = [...PERSONA.office.lines.greetings];

/** Picture of the assistant: the persona's chat hero image, or its logo when it has none. */
export const ASSISTANT_PORTRAIT: string = PERSONA.chat.heroImage === "" ? PERSONA.branding.logo : PERSONA.chat.heroImage;

export function rosterEntry(id: EmployeeId): RosterEntry {
  const entry = OFFICE_ROSTER.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new Error(`No roster entry for employee "${id}".`);
  return entry;
}

/** The title shown beside an employee's name, or `null` when it would only repeat the name. */
export function shownTitle(entry: OfficeEmployee): string | null {
  return entry.title === entry.name ? null : entry.title;
}

/** Accessible name for a character: who it is and whether it can help now. */
export function actorLabel(id: ActorId, working: boolean): string {
  if (id === OFFICE_CAT_ID) return `${PERSONA.organization.name} ${OFFICE_CAT.name}`;
  const entry = rosterEntry(id);
  const title = shownTitle(entry);
  const who = title === null ? entry.name : `${entry.name}, ${title}`;
  if (entry.status === EmployeeStatus.JoiningSoon) return `${who}, joining soon`;
  return `${who}, ${working ? "working on your question" : "available"}`;
}
