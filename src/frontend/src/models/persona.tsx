/**
 * Shapes of a persona package (`personas/<id>/persona.json`): the
 * customer-facing identity the web app shows (names, branding, chat copy,
 * the AI Office cast, signage and lines) plus the sections other runtimes
 * read (the assistant's prompt profile, the Microsoft 365 app branding and
 * the persona-owned deployment settings). `persona/persona.tsx` validates
 * the JSON against these shapes, resolves asset paths to URLs and fills the
 * `{assistant}` / `{organization}` tokens.
 */
import type { BrandVariants } from "@fluentui/react-components";
import { EmployeeId } from "@/models/office";
import type { Accessory, CharacterPose, Emblem, HeldProp } from "@/models/office";

/** Colleagues in the office: every cast member except the assistant. */
export const COLLEAGUE_IDS = [
  EmployeeId.HumanResources,
  EmployeeId.Operations,
  EmployeeId.ContractLegal,
  EmployeeId.ComplianceRisk,
  EmployeeId.CustomerService,
] as const;
export type ColleagueId = (typeof COLLEAGUE_IDS)[number];

/** Tokens a persona's text may use; each is replaced once at load. */
export const PersonaToken = {
  Assistant: "{assistant}",
  Organization: "{organization}",
} as const;
export type PersonaToken = (typeof PersonaToken)[keyof typeof PersonaToken];

export interface PersonaOrganization {
  readonly name: string;
}

export interface PersonaAssistant {
  /** Short name used everywhere the assistant is named, e.g. "Ava". */
  readonly name: string;
  /** Role title beside the name, e.g. "Knowledge Assistant". */
  readonly title: string;
  /** One-line promise, shown on the assistant's office info card. */
  readonly tagline: string;
  /** Prompt lines the backend splices into the default answering prompt. */
  readonly profile: readonly string[];
}

export interface PersonaBranding {
  /** Browser tab title. */
  readonly appTitle: string;
  readonly headerTitle: string;
  /** Shown after the title; empty hides it. */
  readonly headerSubtitle: string;
  /** URL of the header logo, also drawn on the office walls. */
  readonly logo: string;
  /** URL of the favicon. */
  readonly favicon: string;
  /** 16-stop Fluent brand ramp behind every brand-coloured control. */
  readonly brandColors: BrandVariants;
}

export interface PersonaChat {
  /** URL of the picture above the empty chat; empty shows an icon instead. */
  readonly heroImage: string;
  readonly heroImageAlt: string;
  readonly emptyStateTitle: string;
  readonly emptyStateSubtitle: string;
  /** Starter questions on the empty chat; empty hides the cards. */
  readonly suggestedQuestions: readonly string[];
}

/** How an office character is drawn. */
export interface PersonaLook {
  readonly vest: string;
  readonly trim: string;
  readonly ear: string;
  readonly shoe: string;
  readonly accessory: Accessory;
  readonly emblem: Emblem;
  /** Item carried when idle, or `null` for empty hands. */
  readonly heldProp: HeldProp | null;
  /** Pose of the character's routine at its own station. */
  readonly deskPose: CharacterPose;
}

export interface PersonaColleague {
  /** Short name on the name tag, e.g. "HR". */
  readonly name: string;
  readonly title: string;
  /** One line on the "joining soon" card. */
  readonly pitch: string;
  /** Department sign on the colleague's pod desk; empty for no desk sign. */
  readonly deskLabel: string;
  readonly look: PersonaLook;
}

export interface PersonaShelf {
  /** Letter on the shelf crown. */
  readonly letter: string;
  /** Short label on the shelf crown. */
  readonly label: string;
  /** Name on the note pinned while the assistant searches the shelf. */
  readonly fullName: string;
  /** Cover colour of the books carried from this shelf. */
  readonly bookColor: string;
}

/** Brand colours of the office walls, furniture and trims. */
export interface PersonaOfficePalette {
  readonly primary: string;
  readonly primaryDark: string;
  readonly primaryLight: string;
  readonly accent: string;
}

export interface PersonaOfficeLines {
  /** What the assistant says when clicked. */
  readonly greetings: readonly string[];
  /** What the assistant says when a question arrives. */
  readonly receive: readonly string[];
  /** What the assistant says when it hands over an answer. */
  readonly deliver: readonly string[];
  /** What the assistant says on a pantry break. */
  readonly pantryBreak: readonly string[];
  /** Bubble when the pantry machine is clicked. */
  readonly pantryReady: string;
  /** What customer service says on the phone. */
  readonly phone: readonly string[];
  /** Two-line pantry chats between colleagues. */
  readonly banter: readonly (readonly [string, string])[];
  /** What the cat says when petted. */
  readonly cat: readonly string[];
  /** What the assistant says when its "Employee of the Month" frame is clicked. */
  readonly employeeOfTheMonth: string;
}

export interface PersonaOffice {
  /** Sign on the office wall and the accessible name of the scene. */
  readonly name: string;
  /** Short text on the assistant's chest badge. */
  readonly badge: string;
  /** Sign above the library shelves. */
  readonly libraryName: string;
  readonly receptionTitle: string;
  readonly receptionSubtitle: string;
  readonly mascotName: string;
  readonly palette: PersonaOfficePalette;
  readonly assistantLook: PersonaLook;
  readonly colleagues: Readonly<Record<ColleagueId, PersonaColleague>>;
  /** Shelves A, B and C, in visiting order. */
  readonly shelves: readonly [PersonaShelf, PersonaShelf, PersonaShelf];
  readonly lines: PersonaOfficeLines;
}

export interface PersonaM365 {
  readonly shortName: string;
  readonly fullName: string;
  readonly shortDescription: string;
  readonly fullDescription: string;
  readonly accentColor: string;
  readonly developerName: string;
  /** Package-relative path of the 192x192 colour icon. */
  readonly colorIcon: string;
  /** Package-relative path of the 32x32 outline icon. */
  readonly outlineIcon: string;
}

export interface PersonaDeployment {
  /** azd environment values the persona owns, applied before each provision. */
  readonly env: Readonly<Record<string, string>>;
}

export interface Persona {
  readonly description: string;
  readonly organization: PersonaOrganization;
  readonly assistant: PersonaAssistant;
  readonly branding: PersonaBranding;
  readonly chat: PersonaChat;
  readonly office: PersonaOffice;
  readonly m365: PersonaM365;
  readonly deployment: PersonaDeployment;
}
