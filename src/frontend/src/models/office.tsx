/**
 * Domain shapes for the AI Office view: the closed sets the office
 * engine speaks in and the value types passed between its stages.
 *
 * - `OfficeActivity` + `Activity`: what a chat turn is doing, derived
 *   from the SSE frames already collected on `ChatMessage` (a shelf
 *   search, a web search, writing the answer, a safety block, ...).
 * - `IdleRoutine`: small routines the assistant performs between turns.
 * - `CharacterPose`, `Facing`, `StationId`, `TilePoint`, `Station`: how
 *   and where a character is drawn on the isometric floor grid
 *   (x and y in floor tiles, z in height units).
 * - `EmployeeId`, `EmployeeStatus`, `OfficeEmployee`: the cast, and
 *   `Accessory`, `Emblem`, `HeldProp` for how each member looks.
 * - `ActorState` + `SceneState`: the renderer-agnostic snapshot the
 *   choreography director emits, so the same choreography can be drawn
 *   by any renderer without touching the event logic.
 * - `EasterEgg`: scenery that reacts when clicked; `OfficeBadge` +
 *   `OfficeStats`: the notice board's daily tallies and achievements;
 *   `OverlayEffectKind`: how short-lived overlay effects move.
 * - `ChatView`: whether the chat page shows the classic view or the
 *   office.
 *
 * Closed sets follow the `as const` + literal-union pattern used across
 * `models/` (see `models/status.tsx`).
 */

/** Kind of work a chat turn is doing, as shown in the office. */
export const OfficeActivity = {
  Greet: "greet",
  Receive: "receive",
  SearchKnowledge: "search_knowledge",
  SearchWeb: "search_web",
  UseTool: "use_tool",
  Think: "think",
  Compose: "compose",
  Cite: "cite",
  Deliver: "deliver",
  Redo: "redo",
  Blocked: "blocked",
  Oops: "oops",
  Cancel: "cancel",
} as const;
export type OfficeActivity =
  (typeof OfficeActivity)[keyof typeof OfficeActivity];

/** Routines the assistant performs on its own between turns. */
export const IdleRoutine = {
  PantryBreak: "pantry_break",
  TidyShelf: "tidy_shelf",
  ReadTablet: "read_tablet",
} as const;
export type IdleRoutine = (typeof IdleRoutine)[keyof typeof IdleRoutine];

/**
 * Library shelf a knowledge-base search is shown at. The first search
 * of a turn uses shelf A, the second shelf B, and every later one
 * shelf C (reached by the ladder).
 */
export const ShelfId = {
  A: "a",
  B: "b",
  C: "c",
} as const;
export type ShelfId = (typeof ShelfId)[keyof typeof ShelfId];

/**
 * One activity derived from the chat stream. `turnId` is the id of the
 * assistant `ChatMessage` the activity belongs to, so a beat left over
 * from an earlier turn can never act on a newer one; it is `null` only
 * for a greeting, which is not tied to a turn.
 */
export type Activity =
  | { kind: typeof OfficeActivity.Greet; turnId: null }
  | { kind: typeof OfficeActivity.Receive; turnId: string }
  | {
      kind: typeof OfficeActivity.SearchKnowledge;
      turnId: string;
      shelf: ShelfId;
      /** Search query from the tool arguments; `null` until known. */
      query: string | null;
      /** Opened by the retrieval placeholder, before the backend reports any search. */
      placeholder?: true;
    }
  | {
      kind: typeof OfficeActivity.SearchWeb;
      turnId: string;
      query: string | null;
    }
  | { kind: typeof OfficeActivity.UseTool; turnId: string; toolName: string }
  | { kind: typeof OfficeActivity.Think; turnId: string; text: string }
  | { kind: typeof OfficeActivity.Compose; turnId: string }
  | { kind: typeof OfficeActivity.Cite; turnId: string; count: number }
  | { kind: typeof OfficeActivity.Deliver; turnId: string }
  | { kind: typeof OfficeActivity.Redo; turnId: string }
  | { kind: typeof OfficeActivity.Blocked; turnId: string }
  | { kind: typeof OfficeActivity.Oops; turnId: string; message: string }
  | { kind: typeof OfficeActivity.Cancel; turnId: string };

/** How a character is drawn at a given moment. */
export const CharacterPose = {
  Idle: "idle",
  Sit: "sit",
  Walk: "walk",
  Reach: "reach",
  Read: "read",
  Type: "type",
  Write: "write",
  Think: "think",
  Wave: "wave",
  Cheer: "cheer",
  Shrug: "shrug",
  Climb: "climb",
  Scratch: "scratch",
  Stop: "stop",
  Inspect: "inspect",
  Sip: "sip",
  Phone: "phone",
  Stamp: "stamp",
  Nap: "nap",
} as const;
export type CharacterPose = (typeof CharacterPose)[keyof typeof CharacterPose];

/**
 * Screen direction a character faces. Front views show the face;
 * back views are used when facing a wall (a shelf, the laptop).
 */
export const Facing = {
  FrontLeft: "front_left",
  FrontRight: "front_right",
  BackLeft: "back_left",
  BackRight: "back_right",
} as const;
export type Facing = (typeof Facing)[keyof typeof Facing];

/** Named spots in the office characters walk to. */
export const StationId = {
  AssistantDesk: "assistant_desk",
  ShelfA: "shelf_a",
  ShelfB: "shelf_b",
  ShelfC: "shelf_c",
  Laptop: "laptop",
  Cabinet: "cabinet",
  PantryMachine: "pantry_machine",
  PantryLeft: "pantry_left",
  PantryRight: "pantry_right",
  HrDesk: "hr_desk",
  OpsDesk: "ops_desk",
  LegalDesk: "legal_desk",
  ComplianceDesk: "compliance_desk",
  Reception: "reception",
  CatSofa: "cat_sofa",
  CatLaptop: "cat_laptop",
} as const;
export type StationId = (typeof StationId)[keyof typeof StationId];

/** The office cast: the assistant and its colleagues. */
export const EmployeeId = {
  Assistant: "assistant",
  HumanResources: "hr",
  Operations: "ops",
  ContractLegal: "cl",
  ComplianceRisk: "cr",
  CustomerService: "cs",
} as const;
export type EmployeeId = (typeof EmployeeId)[keyof typeof EmployeeId];

/** Whether an employee answers questions yet. */
export const EmployeeStatus = {
  Available: "available",
  JoiningSoon: "joining_soon",
} as const;
export type EmployeeStatus =
  (typeof EmployeeStatus)[keyof typeof EmployeeStatus];

/** Actor id of the office cat. */
export const OFFICE_CAT_ID = "cat";

/** Every character drawn in the office: the cast plus the cat. */
export type ActorId = EmployeeId | typeof OFFICE_CAT_ID;

/** Visual style of a speech bubble. */
export const BubbleKind = {
  Speech: "speech",
  Thought: "thought",
  Sign: "sign",
} as const;
export type BubbleKind = (typeof BubbleKind)[keyof typeof BubbleKind];

/** One-shot effects the renderer plays once each. */
export const SceneCue = {
  /** The question flies into the assistant's in-tray. */
  PlaneToInTray: "plane_to_in_tray",
  /** The finished answer flies from the assistant's desk to the chat. */
  ScrollToChat: "scroll_to_chat",
  /** A rejected draft is crumpled into the bin. */
  PaperToBin: "paper_to_bin",
  /** Papers scatter after an error. */
  PapersScatter: "papers_scatter",
  /** The pantry machine pours a drink. */
  DrinkPour: "drink_pour",
  /** The office cat heads for the warm research laptop. */
  CatCurious: "cat_curious",
} as const;
export type SceneCue = (typeof SceneCue)[keyof typeof SceneCue];

/** Head accessory that tells the cast apart at a glance. */
export const Accessory = {
  Antenna: "antenna",
  Cap: "cap",
  HeartAntenna: "heart_antenna",
  Pencil: "pencil",
  Glasses: "glasses",
  Helmet: "helmet",
  Headset: "headset",
} as const;
export type Accessory = (typeof Accessory)[keyof typeof Accessory];

/** Small badge on the vest's chest. */
export const Emblem = {
  Star: "star",
  Lanyard: "lanyard",
  Folder: "folder",
  Scales: "scales",
  Shield: "shield",
  Smile: "smile",
} as const;
export type Emblem = (typeof Emblem)[keyof typeof Emblem];

/** Item an employee carries when idle. */
export const HeldProp = {
  Tablet: "tablet",
  Clipboard: "clipboard",
  Folder: "folder",
  Scroll: "scroll",
} as const;
export type HeldProp = (typeof HeldProp)[keyof typeof HeldProp];

/** Scenery that plays a small surprise when clicked. */
export const EasterEgg = {
  CircuitTree: "circuit_tree",
  PantryMachine: "pantry_machine",
  EmployeeOfTheMonth: "employee_of_the_month",
  Window: "window",
  NoticeBoard: "notice_board",
} as const;
export type EasterEgg = (typeof EasterEgg)[keyof typeof EasterEgg];

/** Playful office achievements pinned on the notice board. */
export const OfficeBadge = {
  FirstQuestion: "first_question",
  DeepDiver: "deep_diver",
  GlobeTrotter: "globe_trotter",
  SourceCollector: "source_collector",
  CatWhisperer: "cat_whisperer",
  MeetTheTeam: "meet_the_team",
  NightShift: "night_shift",
} as const;
export type OfficeBadge = (typeof OfficeBadge)[keyof typeof OfficeBadge];

/** How a short-lived overlay effect moves. */
export const OverlayEffectKind = {
  /** Flies in an arc from one spot to another (a paper plane, a scroll). */
  Fly: "fly",
  /** Rises and fades where it appears (hearts, sparkles, steam). */
  Float: "float",
  /** A speech bubble pinned to a spot in the scenery. */
  Say: "say",
} as const;
export type OverlayEffectKind = (typeof OverlayEffectKind)[keyof typeof OverlayEffectKind];

/** Which view of the chat page is shown: the classic transcript or the office. */
export const ChatView = {
  Classic: "classic",
  Office: "office",
} as const;
export type ChatView = (typeof ChatView)[keyof typeof ChatView];

/** A point on the office floor: x and y in tiles, z in height units. */
export interface TilePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A named spot plus how a character stands (or sits) there. */
export interface Station {
  readonly id: StationId;
  readonly at: TilePoint;
  readonly facing: Facing;
  /** True when the character sits there (legs hidden behind a desk). */
  readonly seated: boolean;
}

/** One member of the office cast. */
export interface OfficeEmployee {
  readonly id: EmployeeId;
  /** Short name on the name tag, e.g. "Ava", "HR", "OPS". */
  readonly name: string;
  /** Role or department title, e.g. "Knowledge Assistant". */
  readonly title: string;
  readonly status: EmployeeStatus;
  /** Station the employee returns to when idle. */
  readonly home: StationId;
  /** One-line description shown on the employee's info card. */
  readonly pitch: string;
}

/** Where a character is and how it is drawn. */
export interface ActorState {
  readonly id: ActorId;
  readonly at: TilePoint;
  readonly facing: Facing;
  readonly pose: CharacterPose;
  readonly seated: boolean;
}

/** A speech or thought bubble above a character. */
export interface Bubble {
  readonly actorId: ActorId;
  readonly kind: BubbleKind;
  readonly text: string;
}

/** The note pinned at a shelf while the assistant searches it. */
export interface SearchNote {
  readonly shelf: ShelfId;
  /** Search query, or `null` while it is not known yet. */
  readonly query: string | null;
}

/** What the research-corner monitor shows during a web search. */
export interface MonitorState {
  readonly query: string;
  readonly showingResults: boolean;
}

/** Items on the assistant's desk while it writes an answer. */
export interface DeskState {
  /** Shelves of the books consulted this turn, in visit order. */
  readonly books: readonly ShelfId[];
  /** Number of lines written on the draft. */
  readonly paperLines: number;
  /** Numbered source tabs pinned to the draft. */
  readonly pinnedSources: number;
}

/** A cue fired at one moment; `id` grows so each cue plays exactly once. */
export interface CueEvent {
  readonly id: number;
  readonly cue: SceneCue;
}

/** Renderer-agnostic snapshot of the whole office at one moment. */
export interface SceneState {
  readonly actors: readonly ActorState[];
  readonly bubbles: readonly Bubble[];
  /** The activity the assistant is performing, or `null` when idle. */
  readonly activity: OfficeActivity | null;
  /** Screen-reader description of what the assistant is doing; empty when idle. */
  readonly narration: string;
  /** Shelves with a book pulled out this turn. */
  readonly pulledShelves: readonly ShelfId[];
  readonly searchNote: SearchNote | null;
  /** `null` when the research corner is not in use. */
  readonly monitor: MonitorState | null;
  readonly desk: DeskState;
  /** Recently fired cues, oldest first. */
  readonly cues: readonly CueEvent[];
}

/**
 * Today's office tallies for the notice board, kept per browser and
 * reset each local day. Holds counts only, never question text.
 */
export interface OfficeStats {
  /** Local calendar day the tallies belong to, as year-month-day. */
  readonly day: string;
  readonly answers: number;
  readonly books: number;
  readonly web: number;
  readonly sources: number;
  readonly pets: number;
  /** Colleagues whose info card was opened. */
  readonly met: readonly EmployeeId[];
  readonly badges: readonly OfficeBadge[];
  /** Id of the last answer counted, so an answer is never counted twice. */
  readonly lastTurnId: string | null;
}
