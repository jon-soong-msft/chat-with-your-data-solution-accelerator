/**
 * The choreography director: a pure state machine that turns office
 * activities into what the assistant does, beat by beat.
 *
 * - `enqueueActivities` queues new work. A refined search merges into
 *   the shelf visit it belongs to, thoughts and citation counts
 *   coalesce, a new question or a stop interrupts whatever was playing,
 *   and activities from an earlier turn are ignored.
 * - `advanceDirector` moves time forward. Each job becomes a short
 *   script of steps (walk to a station, climb, change pose, wait, type a
 *   query, apply a prop effect) that plays at a pace which speeds up
 *   while the assistant is behind the stream and once the real answer is
 *   already in the chat, so the office catches up without ever delaying
 *   the chat. When the stream goes quiet with no answer yet, the
 *   assistant heads to its desk to write, except while the chat still
 *   shows the retrieval placeholder: the backend is then still
 *   searching, so it stays at the shelves. Between turns it runs small
 *   routines.
 * - `directorScene` renders the state as a renderer-agnostic
 *   `SceneState`.
 *
 * What the assistant says comes from the persona's office lines.
 */
import {
  BubbleKind,
  CharacterPose,
  EmployeeId,
  Facing,
  IdleRoutine,
  OFFICE_CAT_ID,
  OfficeActivity,
  SceneCue,
  ShelfId,
  StationId,
} from "@/models/office";
import type {
  Activity,
  ActorId,
  ActorState,
  CueEvent,
  SceneState,
  TilePoint,
} from "@/models/office";
import { PERSONA } from "@/persona/persona";
import { LADDER_TOP_Z, OBSTACLES, ROOM, SHELVES, STATIONS } from "./officeLayout";
import { createNavGrid, findPath, walkAlong } from "./officeNav";
import { nextRandom } from "./officeRandom";
import { ASSISTANT_GREETINGS, OFFICE_CAT, OFFICE_ROSTER } from "./officeRoster";

/** Stream silence (ms) after which the assistant sits down to write. */
export const QUIET_MS = 2800;
/** Idle time (ms) between turns before the assistant starts a routine. */
export const IDLE_ROUTINE_MS = 20000;
export const WALK_TILES_PER_SECOND = 3.1;
export const MAX_PAPER_LINES = 7;
export const MAX_PINNED_SOURCES = 6;
export const MAX_TYPED_CHARS = 30;

/** Beat durations in ms of director time (scaled by the pace). */
const TIMING = {
  receiveSettle: 350,
  receiveThink: 650,
  reach: 650,
  read: 1200,
  typePerChar: 45,
  resultsHold: 800,
  tool: 1200,
  think: 1300,
  compose: 700,
  pinTab: 220,
  citeHold: 300,
  fillPaper: 350,
  cheer: 1500,
  redoInspect: 900,
  redoRephrase: 1100,
  blocked: 2400,
  oops: 1800,
  cancel: 1200,
  greet: 1500,
  paperLine: 420,
  climbPerUnit: 900,
  pour: 1100,
  sip: 2000,
  tidyReach: 900,
  tidyHold: 700,
  tablet: 2200,
} as const;

const MAX_CUES = 8;
const ARRIVE_EPSILON = 0.12;
const MAX_STEPS_PER_TICK = 64;

const ASSISTANT_NAME = PERSONA.assistant.name;
const LINES = PERSONA.office.lines;

/** Activities the assistant keeps performing until the next one arrives. */
const HOLD_ACTIVITIES: ReadonlySet<OfficeActivity> = new Set<OfficeActivity>([
  OfficeActivity.SearchKnowledge,
  OfficeActivity.SearchWeb,
  OfficeActivity.UseTool,
  OfficeActivity.Think,
]);

/** Activities that leave the chat's retrieval placeholder on screen. */
const SEARCH_PHASE_ACTIVITIES: ReadonlySet<OfficeActivity> = new Set<OfficeActivity>([
  OfficeActivity.SearchKnowledge,
  OfficeActivity.SearchWeb,
  OfficeActivity.UseTool,
]);

/** Colleagues who may call out when the assistant climbs the library ladder. */
const LADDER_WATCHERS: readonly EmployeeId[] = [
  EmployeeId.HumanResources,
  EmployeeId.Operations,
  EmployeeId.ContractLegal,
  EmployeeId.ComplianceRisk,
];

const ROUTINES: readonly IdleRoutine[] = Object.values(IdleRoutine);

const NAV_GRID = createNavGrid(ROOM, OBSTACLES);

/** Where the assistant is and how it is drawn. */
export interface Motion {
  readonly at: TilePoint;
  readonly facing: Facing;
  readonly pose: CharacterPose;
  readonly seated: boolean;
}

export type Job =
  | { readonly kind: "activity"; readonly activity: Activity }
  | { readonly kind: "routine"; readonly routine: IdleRoutine };

export type Effect =
  | { readonly kind: "narrate"; readonly text: string }
  | {
      readonly kind: "say";
      readonly actor: ActorId;
      readonly text: string;
      readonly bubble: BubbleKind;
      readonly ms: number;
    }
  | { readonly kind: "note"; readonly shelf: ShelfId; readonly query: string | null }
  | { readonly kind: "clearNote" }
  | { readonly kind: "pullBook"; readonly shelf: ShelfId }
  | { readonly kind: "resetBooks" }
  | { readonly kind: "consult"; readonly shelf: ShelfId }
  | { readonly kind: "monitor"; readonly query: string }
  | { readonly kind: "monitorResults" }
  | { readonly kind: "researchDone" }
  | { readonly kind: "startWriting" }
  | { readonly kind: "fillPaper" }
  | { readonly kind: "clearPaper" }
  | { readonly kind: "pin"; readonly count: number }
  | { readonly kind: "resetTurnProps" }
  | { readonly kind: "cue"; readonly cue: SceneCue }
  | {
      readonly kind: "direct";
      readonly actor: EmployeeId;
      readonly pose: CharacterPose;
      readonly seated: boolean;
      readonly ms: number;
    }
  | { readonly kind: "finishTurn" };

export type Step =
  | { readonly kind: "walk"; readonly to: StationId }
  | { readonly kind: "climb"; readonly z: number }
  | { readonly kind: "pose"; readonly pose: CharacterPose; readonly facing: Facing | null; readonly seated: boolean | null }
  | { readonly kind: "rest" }
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "type" }
  | { readonly kind: "fx"; readonly effect: Effect };

export interface RunningJob {
  readonly job: Job;
  readonly steps: readonly Step[];
  readonly index: number;
  /** Director time spent on the current wait, climb or typing step. */
  readonly elapsed: number;
  /** Remaining waypoints of the current walk step, once planned. */
  readonly route: readonly TilePoint[] | null;
  /** Height the current climb started from. */
  readonly climbFrom: number | null;
}

export interface TimedBubble {
  readonly actorId: ActorId;
  readonly kind: BubbleKind;
  readonly text: string;
  readonly untilMs: number;
}

/** Temporary pose for a colleague the director borrows (e.g. Compliance). */
export interface ColleagueOverride {
  readonly actor: EmployeeId;
  readonly pose: CharacterPose;
  readonly seated: boolean;
  readonly untilMs: number;
}

export interface OfficeProps {
  readonly pulledShelves: readonly ShelfId[];
  readonly note: { readonly shelf: ShelfId; readonly query: string | null } | null;
  readonly monitor: { readonly query: string; readonly typed: number; readonly results: boolean } | null;
  /** Shelves of the books the assistant consulted this turn. */
  readonly consulted: readonly ShelfId[];
  readonly writing: boolean;
  readonly paperLines: number;
  readonly paperAccMs: number;
  readonly pinned: number;
}

export interface DirectorState {
  /** Real time since the director was created, in ms. */
  readonly nowMs: number;
  readonly assistant: Motion;
  readonly queue: readonly Job[];
  readonly running: RunningJob | null;
  readonly turnId: string | null;
  /** A question was received and its turn has not finished playing. */
  readonly turnOpen: boolean;
  /** The current turn's answer is already in the chat. */
  readonly turnAnswered: boolean;
  /** No further automatic writing beat for this turn until re-armed. */
  readonly composeQueued: boolean;
  /**
   * The chat still shows the retrieval placeholder: it arrived and no
   * reasoning, citation, answer, error or stop has followed. The backend
   * is still searching, so stream silence keeps the assistant at the
   * shelves instead of sending it to write.
   */
  readonly searchPending: boolean;
  readonly quietMs: number;
  readonly idleMs: number;
  readonly seed: number;
  readonly narration: string;
  readonly activity: OfficeActivity | null;
  readonly props: OfficeProps;
  readonly bubbles: readonly TimedBubble[];
  readonly overrides: readonly ColleagueOverride[];
  readonly cues: readonly CueEvent[];
  readonly nextCueId: number;
}

export interface AdvanceOptions {
  /** Teleport instead of walking or climbing; beat timing still applies. */
  readonly reducedMotion: boolean;
  /** Allow the assistant's between-turn routines. */
  readonly idleRoutines: boolean;
}

export const DEFAULT_ADVANCE_OPTIONS: AdvanceOptions = { reducedMotion: false, idleRoutines: true };

const EMPTY_PROPS: OfficeProps = {
  pulledShelves: [],
  note: null,
  monitor: null,
  consulted: [],
  writing: false,
  paperLines: 0,
  paperAccMs: 0,
  pinned: 0,
};

type Draft = { -readonly [K in keyof DirectorState]: DirectorState[K] };

// ------------------------------------------------------------- helpers

function pick<T>(d: Draft, items: readonly T[], fallback: T): T {
  const [value, seed] = nextRandom(d.seed);
  d.seed = seed;
  return items[Math.floor(value * items.length)] ?? fallback;
}

/** A random line from one of the persona's line lists, which are never empty. */
function pickLine(d: Draft, lines: readonly string[]): string {
  return pick(d, lines, lines[0] ?? "");
}

function short(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** "💭" plus up to three distinct long words from the latest reasoning. */
export function thoughtText(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}'’]{6,}/gu) ?? [];
  const distinct = [...new Set(words)].slice(-3);
  return `💭 ${distinct.length > 0 ? distinct.join(" · ") : "hmm…"}`;
}

function near(a: TilePoint, b: TilePoint): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < ARRIVE_EPSILON && Math.abs(a.z - b.z) < 0.05;
}

function isInterruptible(job: Job): boolean {
  return job.kind === "routine" || job.activity.kind === OfficeActivity.Greet;
}

function isHold(job: Job): boolean {
  return job.kind === "activity" && HOLD_ACTIVITIES.has(job.activity.kind);
}

const fx = (effect: Effect): Step => ({ kind: "fx", effect });
const narrate = (text: string): Step => fx({ kind: "narrate", text });
const wait = (ms: number): Step => ({ kind: "wait", ms });
const pose = (p: CharacterPose, facing: Facing | null = null, seated: boolean | null = null): Step => ({
  kind: "pose",
  pose: p,
  facing,
  seated,
});
const sayStep = (actor: ActorId, text: string, ms: number, bubble: BubbleKind = BubbleKind.Speech): Step =>
  fx({ kind: "say", actor, text, bubble, ms });
const walkTo = (to: StationId): Step[] => [{ kind: "climb", z: 0 }, { kind: "walk", to }];
const writing = (): Step[] => [
  fx({ kind: "clearNote" }),
  ...walkTo(StationId.AssistantDesk),
  pose(CharacterPose.Write, null, true),
  fx({ kind: "startWriting" }),
];

// ------------------------------------------------------------- scripts

function activityScript(d: Draft, activity: Activity): Step[] {
  const assistant = EmployeeId.Assistant;
  switch (activity.kind) {
    case OfficeActivity.Greet:
      return [
        narrate(`${ASSISTANT_NAME} waves hello.`),
        pose(CharacterPose.Wave),
        sayStep(assistant, pickLine(d, ASSISTANT_GREETINGS), 2600),
        wait(TIMING.greet),
        { kind: "rest" },
      ];
    case OfficeActivity.Receive:
      return [
        fx({ kind: "resetTurnProps" }),
        narrate(`${ASSISTANT_NAME} received your question.`),
        fx({ kind: "cue", cue: SceneCue.PlaneToInTray }),
        ...walkTo(StationId.AssistantDesk),
        pose(CharacterPose.Sit, null, true),
        wait(TIMING.receiveSettle),
        pose(CharacterPose.Think),
        sayStep(assistant, pickLine(d, LINES.receive), 1700),
        wait(TIMING.receiveThink),
      ];
    case OfficeActivity.SearchKnowledge: {
      const shelf = SHELVES[activity.shelf];
      const steps: Step[] = [
        narrate(`${ASSISTANT_NAME} is searching Shelf ${shelf.letter} · ${shelf.fullName}.`),
        fx({ kind: "clearPaper" }),
        fx({ kind: "note", shelf: activity.shelf, query: activity.query }),
        ...walkTo(shelf.station),
      ];
      if (shelf.ladder) {
        steps.push(
          sayStep(pick(d, LADDER_WATCHERS, EmployeeId.ComplianceRisk), "Deep dive! 📚", 1700),
          { kind: "climb", z: LADDER_TOP_Z },
        );
      }
      steps.push(
        pose(CharacterPose.Reach, Facing.BackRight),
        fx({ kind: "pullBook", shelf: activity.shelf }),
        wait(TIMING.reach),
        pose(CharacterPose.Read, shelf.ladder ? Facing.FrontRight : Facing.FrontLeft),
        fx({ kind: "consult", shelf: activity.shelf }),
        wait(TIMING.read),
      );
      return steps;
    }
    case OfficeActivity.SearchWeb: {
      const query = activity.query ?? "trusted sites";
      return [
        narrate(`${ASSISTANT_NAME} is searching the web (allowed sites only).`),
        fx({ kind: "clearNote" }),
        fx({ kind: "clearPaper" }),
        ...walkTo(StationId.Laptop),
        pose(CharacterPose.Type, Facing.BackRight),
        fx({ kind: "cue", cue: SceneCue.CatCurious }),
        sayStep(assistant, activity.query !== null ? `🌐 “${short(activity.query, 40)}”` : "🌐 Checking trusted sites…", 2600),
        fx({ kind: "monitor", query: short(query, MAX_TYPED_CHARS) }),
        { kind: "type" },
        fx({ kind: "monitorResults" }),
        wait(TIMING.resultsHold),
      ];
    }
    case OfficeActivity.UseTool:
      return [
        narrate(`${ASSISTANT_NAME} is using ${activity.toolName}.`),
        fx({ kind: "clearNote" }),
        fx({ kind: "clearPaper" }),
        ...walkTo(StationId.Cabinet),
        pose(CharacterPose.Reach),
        sayStep(assistant, `🗄️ ${short(activity.toolName, 28)}`, 1600),
        wait(TIMING.tool),
      ];
    case OfficeActivity.Think:
      return [
        narrate(`${ASSISTANT_NAME} is thinking.`),
        pose(CharacterPose.Think),
        sayStep(assistant, thoughtText(activity.text), 2200, BubbleKind.Thought),
        wait(TIMING.think),
      ];
    case OfficeActivity.Compose:
      return [narrate(`${ASSISTANT_NAME} is writing the answer.`), ...writing(), wait(TIMING.compose)];
    case OfficeActivity.Cite: {
      const count = activity.count;
      const pins = Math.min(count, MAX_PINNED_SOURCES);
      const steps: Step[] = [
        ...writing(),
        narrate(`${ASSISTANT_NAME} pinned ${String(count)} source${count === 1 ? "" : "s"}.`),
        sayStep(assistant, `Pinning ${String(count)} source${count === 1 ? "" : "s"} 📌`, 1500),
      ];
      for (let k = 1; k <= pins; k++) steps.push(fx({ kind: "pin", count: k }), wait(TIMING.pinTab));
      steps.push(wait(TIMING.citeHold));
      return steps;
    }
    case OfficeActivity.Deliver:
      return [
        ...writing(),
        fx({ kind: "fillPaper" }),
        wait(TIMING.fillPaper),
        narrate(`${ASSISTANT_NAME} delivered the answer.`),
        fx({ kind: "cue", cue: SceneCue.ScrollToChat }),
        fx({ kind: "clearPaper" }),
        pose(CharacterPose.Cheer, null, false),
        sayStep(assistant, pickLine(d, LINES.deliver), 1800),
        wait(TIMING.cheer),
        pose(CharacterPose.Sit, null, true),
        fx({ kind: "researchDone" }),
        fx({ kind: "finishTurn" }),
      ];
    case OfficeActivity.Redo:
      return [
        narrate(`A grounding check failed. ${ASSISTANT_NAME} is rephrasing.`),
        fx({ kind: "direct", actor: EmployeeId.ComplianceRisk, pose: CharacterPose.Inspect, seated: true, ms: 2400 }),
        sayStep(EmployeeId.ComplianceRisk, "🔍 Hmm, that draft isn't grounded enough.", 2400),
        ...writing(),
        wait(TIMING.redoInspect),
        pose(CharacterPose.Shrug),
        fx({ kind: "cue", cue: SceneCue.PaperToBin }),
        fx({ kind: "clearPaper" }),
        sayStep(assistant, "Let me rephrase that.", 1800),
        wait(TIMING.redoRephrase),
        ...writing(),
      ];
    case OfficeActivity.Blocked:
      return [
        narrate("Compliance stopped this request."),
        fx({ kind: "clearNote" }),
        fx({ kind: "direct", actor: EmployeeId.ComplianceRisk, pose: CharacterPose.Stop, seated: false, ms: 2800 }),
        sayStep(EmployeeId.ComplianceRisk, "✋ Sorry, that request can't go through.", 2800),
        { kind: "climb", z: 0 },
        pose(CharacterPose.Shrug),
        sayStep(assistant, "Sorry, I can't help with that one.", 2800, BubbleKind.Sign),
        wait(TIMING.blocked),
        { kind: "rest" },
        fx({ kind: "finishTurn" }),
      ];
    case OfficeActivity.Oops:
      return [
        narrate("Something went wrong."),
        fx({ kind: "clearNote" }),
        fx({ kind: "clearPaper" }),
        { kind: "climb", z: 0 },
        pose(CharacterPose.Scratch),
        sayStep(assistant, "Oops, something went wrong. Please try again.", 2600),
        fx({ kind: "cue", cue: SceneCue.PapersScatter }),
        wait(TIMING.oops),
        fx({ kind: "resetBooks" }),
        fx({ kind: "researchDone" }),
        ...walkTo(StationId.AssistantDesk),
        fx({ kind: "finishTurn" }),
      ];
    case OfficeActivity.Cancel:
      return [
        narrate("Stopped."),
        fx({ kind: "clearNote" }),
        fx({ kind: "clearPaper" }),
        { kind: "climb", z: 0 },
        pose(CharacterPose.Shrug),
        sayStep(assistant, "No problem, stopping here.", 1800),
        wait(TIMING.cancel),
        fx({ kind: "resetBooks" }),
        fx({ kind: "researchDone" }),
        ...walkTo(StationId.AssistantDesk),
        fx({ kind: "finishTurn" }),
      ];
  }
}

function routineScript(d: Draft, routine: IdleRoutine): Step[] {
  const assistant = EmployeeId.Assistant;
  switch (routine) {
    case IdleRoutine.PantryBreak:
      return [
        ...walkTo(StationId.PantryMachine),
        fx({ kind: "cue", cue: SceneCue.DrinkPour }),
        wait(TIMING.pour),
        pose(CharacterPose.Sip, Facing.FrontRight),
        sayStep(assistant, pickLine(d, LINES.pantryBreak), 1800),
        wait(TIMING.sip),
        ...walkTo(StationId.AssistantDesk),
      ];
    case IdleRoutine.TidyShelf: {
      const shelf = pick(d, [ShelfId.A, ShelfId.B], ShelfId.A);
      return [
        ...walkTo(SHELVES[shelf].station),
        pose(CharacterPose.Reach, Facing.BackRight),
        wait(TIMING.tidyReach),
        pose(CharacterPose.Idle),
        sayStep(assistant, "Keeping the shelves tidy.", 1500),
        wait(TIMING.tidyHold),
        ...walkTo(StationId.AssistantDesk),
      ];
    }
    case IdleRoutine.ReadTablet:
      return [
        pose(CharacterPose.Think),
        sayStep(assistant, "Reviewing today's policy updates…", 1800),
        wait(TIMING.tablet),
        { kind: "rest" },
      ];
  }
}

// ------------------------------------------------------------- effects

function say(d: Draft, actorId: ActorId, text: string, kind: BubbleKind, ms: number): void {
  d.bubbles = [
    ...d.bubbles.filter((b) => b.actorId !== actorId),
    { actorId, kind, text, untilMs: d.nowMs + ms },
  ];
}

function cue(d: Draft, which: SceneCue): void {
  d.cues = [...d.cues, { id: d.nextCueId, cue: which }].slice(-MAX_CUES);
  d.nextCueId += 1;
}

function applyEffect(d: Draft, effect: Effect): void {
  const props = d.props;
  switch (effect.kind) {
    case "narrate":
      d.narration = effect.text;
      return;
    case "say":
      say(d, effect.actor, effect.text, effect.bubble, effect.ms);
      return;
    case "note":
      d.props = { ...props, note: { shelf: effect.shelf, query: effect.query } };
      return;
    case "clearNote":
      d.props = { ...props, note: null };
      return;
    case "pullBook":
      if (!props.pulledShelves.includes(effect.shelf)) {
        d.props = { ...props, pulledShelves: [...props.pulledShelves, effect.shelf] };
      }
      return;
    case "resetBooks":
      d.props = { ...props, pulledShelves: [] };
      return;
    case "consult":
      d.props = { ...props, consulted: [...props.consulted, effect.shelf] };
      return;
    case "monitor":
      d.props = { ...props, monitor: { query: effect.query, typed: 0, results: false } };
      return;
    case "monitorResults":
      if (props.monitor !== null) {
        d.props = { ...props, monitor: { ...props.monitor, typed: props.monitor.query.length, results: true } };
      }
      return;
    case "researchDone":
      d.props = { ...props, monitor: null };
      return;
    case "startWriting":
      d.props = { ...props, writing: true };
      return;
    case "fillPaper":
      d.props = { ...props, paperLines: MAX_PAPER_LINES };
      return;
    case "clearPaper":
      d.props = { ...props, writing: false, paperLines: 0, paperAccMs: 0, pinned: 0 };
      return;
    case "pin":
      d.props = { ...props, pinned: Math.max(props.pinned, effect.count) };
      return;
    case "resetTurnProps":
      d.props = EMPTY_PROPS;
      return;
    case "cue":
      cue(d, effect.cue);
      return;
    case "direct":
      d.overrides = [
        ...d.overrides.filter((o) => o.actor !== effect.actor),
        { actor: effect.actor, pose: effect.pose, seated: effect.seated, untilMs: d.nowMs + effect.ms },
      ];
      return;
    case "finishTurn":
      d.turnOpen = false;
      d.activity = null;
      return;
  }
}

// --------------------------------------------------------- interpreter

function startJob(d: Draft, job: Job): void {
  const steps = job.kind === "activity" ? activityScript(d, job.activity) : routineScript(d, job.routine);
  d.running = { job, steps, index: 0, elapsed: 0, route: null, climbFrom: null };
  if (job.kind === "activity") d.activity = job.activity.kind;
}

function finishJob(d: Draft): void {
  d.running = null;
  if (!d.turnOpen) d.activity = null;
}

function nextStep(d: Draft, run: RunningJob): void {
  d.running = { ...run, index: run.index + 1, elapsed: 0, route: null, climbFrom: null };
}

function typingMs(d: Draft): number {
  return (d.props.monitor?.query.length ?? 0) * TIMING.typePerChar;
}

/** Plays queued jobs with `budget` ms of director time. */
function interpret(d: Draft, budgetMs: number, options: AdvanceOptions): void {
  let budget = budgetMs;
  for (let guard = 0; guard < MAX_STEPS_PER_TICK; guard++) {
    const run = d.running;
    if (run === null) {
      const next = d.queue[0];
      if (next === undefined) return;
      d.queue = d.queue.slice(1);
      startJob(d, next);
      continue;
    }
    const step = run.steps[run.index];
    if (step === undefined) {
      finishJob(d);
      continue;
    }
    switch (step.kind) {
      case "fx":
        applyEffect(d, step.effect);
        nextStep(d, run);
        continue;
      case "pose":
        d.assistant = {
          ...d.assistant,
          pose: step.pose,
          facing: step.facing ?? d.assistant.facing,
          seated: step.seated ?? d.assistant.seated,
        };
        nextStep(d, run);
        continue;
      case "rest": {
        const desk = STATIONS[StationId.AssistantDesk];
        const atDesk = near(d.assistant.at, desk.at);
        d.assistant = {
          ...d.assistant,
          pose: atDesk ? CharacterPose.Sit : CharacterPose.Idle,
          facing: atDesk ? desk.facing : d.assistant.facing,
          seated: atDesk,
        };
        nextStep(d, run);
        continue;
      }
      case "wait":
      case "type": {
        const total = step.kind === "wait" ? step.ms : typingMs(d);
        const remaining = Math.max(0, total - run.elapsed);
        const spent = Math.min(budget, remaining);
        const elapsed = run.elapsed + spent;
        budget -= spent;
        if (step.kind === "type" && d.props.monitor !== null) {
          const typed = Math.min(d.props.monitor.query.length, Math.floor(elapsed / TIMING.typePerChar));
          d.props = { ...d.props, monitor: { ...d.props.monitor, typed } };
        }
        if (elapsed >= total) {
          nextStep(d, run);
          continue;
        }
        d.running = { ...run, elapsed };
        return;
      }
      case "climb": {
        const from = run.climbFrom ?? d.assistant.at.z;
        const distance = Math.abs(step.z - from);
        if (distance < 0.01 || options.reducedMotion) {
          const wasClimbing = distance >= 0.01;
          d.assistant = {
            ...d.assistant,
            at: { ...d.assistant.at, z: step.z },
            ...(wasClimbing ? { pose: CharacterPose.Idle, seated: false } : {}),
          };
          nextStep(d, run);
          continue;
        }
        const total = TIMING.climbPerUnit * Math.max(0.4, distance);
        const spent = Math.min(budget, total - run.elapsed);
        const elapsed = run.elapsed + spent;
        budget -= spent;
        const z = from + (step.z - from) * Math.min(1, elapsed / total);
        d.assistant = { at: { ...d.assistant.at, z }, facing: Facing.BackRight, pose: CharacterPose.Climb, seated: false };
        if (elapsed >= total) {
          d.assistant = { ...d.assistant, at: { ...d.assistant.at, z: step.z }, pose: CharacterPose.Idle };
          nextStep(d, run);
          continue;
        }
        d.running = { ...run, elapsed, climbFrom: from };
        return;
      }
      case "walk": {
        const station = STATIONS[step.to];
        const arrive = (): void => {
          d.assistant = {
            at: station.at,
            facing: station.facing,
            seated: station.seated,
            pose: station.seated ? CharacterPose.Sit : CharacterPose.Idle,
          };
          nextStep(d, run);
        };
        if (options.reducedMotion || near(d.assistant.at, station.at)) {
          arrive();
          continue;
        }
        const route = run.route ?? findPath(NAV_GRID, d.assistant.at, station.at);
        const progress = walkAlong(d.assistant.at, d.assistant.facing, route, (WALK_TILES_PER_SECOND * budget) / 1000);
        budget = (progress.leftover * 1000) / WALK_TILES_PER_SECOND;
        if (progress.route.length === 0) {
          arrive();
          continue;
        }
        d.assistant = { at: progress.at, facing: progress.facing, pose: CharacterPose.Walk, seated: false };
        d.running = { ...run, route: progress.route };
        return;
      }
    }
  }
}

// ----------------------------------------------------------- public API

export function createDirector(seed = 1): DirectorState {
  const desk = STATIONS[StationId.AssistantDesk];
  return {
    nowMs: 0,
    assistant: { at: desk.at, facing: desk.facing, pose: CharacterPose.Sit, seated: true },
    queue: [],
    running: null,
    turnId: null,
    turnOpen: false,
    turnAnswered: false,
    composeQueued: false,
    searchPending: false,
    quietMs: 0,
    idleMs: 0,
    seed,
    narration: "",
    activity: null,
    props: EMPTY_PROPS,
    bubbles: [],
    overrides: [],
    cues: [],
    nextCueId: 1,
  };
}

/**
 * Playback speed of the assistant's beats: faster while jobs are queued
 * behind the current one, and at least 2.6x once the real answer is in
 * the chat.
 */
export function directorPace(state: DirectorState): number {
  const queued = state.queue.length;
  const base = queued >= 3 ? 3 : queued === 2 ? 2.2 : queued === 1 ? 1.4 : 1;
  return state.turnOpen && state.turnAnswered ? Math.max(base, 2.6) : base;
}

function push(d: Draft, activity: Activity): void {
  d.queue = [...d.queue, { kind: "activity", activity }];
}

function enqueueOne(d: Draft, activity: Activity): void {
  if (activity.kind === OfficeActivity.Greet) {
    if (d.turnOpen) {
      say(d, EmployeeId.Assistant, "Working on it! 🙂", BubbleKind.Speech, 1400);
      return;
    }
    if (d.running !== null && isInterruptible(d.running.job)) d.running = null;
    d.queue = [...d.queue.filter((job) => !isInterruptible(job)), { kind: "activity", activity }];
    d.idleMs = 0;
    return;
  }

  if (activity.kind === OfficeActivity.Receive) {
    d.queue = [{ kind: "activity", activity }];
    d.running = null;
    d.turnId = activity.turnId;
    d.turnOpen = true;
    d.turnAnswered = false;
    d.composeQueued = false;
    d.searchPending = false;
    d.quietMs = 0;
    d.idleMs = 0;
    return;
  }

  if (!d.turnOpen || activity.turnId !== d.turnId) return;
  d.quietMs = 0;
  d.idleMs = 0;
  if (activity.kind === OfficeActivity.SearchKnowledge && activity.placeholder === true) d.searchPending = true;
  else if (!SEARCH_PHASE_ACTIVITIES.has(activity.kind)) d.searchPending = false;
  if (d.running !== null && isInterruptible(d.running.job)) d.running = null;
  const running = d.running;
  const runningJob = running?.job;
  const last = d.queue[d.queue.length - 1];

  switch (activity.kind) {
    case OfficeActivity.SearchKnowledge: {
      d.composeQueued = false;
      if (
        running !== null &&
        runningJob?.kind === "activity" &&
        runningJob.activity.kind === OfficeActivity.SearchKnowledge &&
        runningJob.activity.shelf === activity.shelf
      ) {
        if (activity.query !== null) {
          d.running = { ...running, job: { kind: "activity", activity: { ...runningJob.activity, query: activity.query } } };
          if (d.props.note?.shelf === activity.shelf) {
            d.props = { ...d.props, note: { shelf: activity.shelf, query: activity.query } };
          }
        }
        return;
      }
      if (
        last?.kind === "activity" &&
        last.activity.kind === OfficeActivity.SearchKnowledge &&
        last.activity.shelf === activity.shelf
      ) {
        const merged = { ...last.activity, query: activity.query ?? last.activity.query };
        d.queue = [...d.queue.slice(0, -1), { kind: "activity", activity: merged }];
        return;
      }
      push(d, activity);
      return;
    }
    case OfficeActivity.Think: {
      if (running !== null && runningJob?.kind === "activity" && runningJob.activity.kind === OfficeActivity.Think) {
        const text = runningJob.activity.text + activity.text;
        d.running = { ...running, job: { kind: "activity", activity: { ...runningJob.activity, text } } };
        say(d, EmployeeId.Assistant, thoughtText(text), BubbleKind.Thought, 2200);
        return;
      }
      if (last?.kind === "activity" && last.activity.kind === OfficeActivity.Think) {
        const merged = { ...last.activity, text: last.activity.text + activity.text };
        d.queue = [...d.queue.slice(0, -1), { kind: "activity", activity: merged }];
        return;
      }
      push(d, activity);
      return;
    }
    case OfficeActivity.Cite: {
      const index = d.queue.findIndex(
        (job) => job.kind === "activity" && job.activity.kind === OfficeActivity.Cite,
      );
      if (index >= 0) {
        d.queue = d.queue.map((job, i) => (i === index ? { kind: "activity", activity } : job));
        return;
      }
      push(d, activity);
      return;
    }
    case OfficeActivity.Cancel:
      d.composeQueued = true;
      d.queue = [{ kind: "activity", activity }];
      d.running = null;
      return;
    case OfficeActivity.Deliver:
      d.turnAnswered = true;
      push(d, activity);
      return;
    case OfficeActivity.Blocked:
    case OfficeActivity.Oops:
      d.composeQueued = true;
      push(d, activity);
      return;
    case OfficeActivity.SearchWeb:
    case OfficeActivity.UseTool:
      d.composeQueued = false;
      push(d, activity);
      return;
    case OfficeActivity.Compose:
    case OfficeActivity.Redo:
      push(d, activity);
      return;
  }
}

export function enqueueActivities(state: DirectorState, activities: readonly Activity[]): DirectorState {
  if (activities.length === 0) return state;
  const d: Draft = { ...state };
  for (const activity of activities) enqueueOne(d, activity);
  return d;
}

export function advanceDirector(
  state: DirectorState,
  dtMs: number,
  options: AdvanceOptions = DEFAULT_ADVANCE_OPTIONS,
): DirectorState {
  if (!(dtMs > 0)) return state;
  const pace = directorPace(state);
  const d: Draft = { ...state, nowMs: state.nowMs + dtMs };
  d.bubbles = d.bubbles.filter((b) => b.untilMs > d.nowMs);
  d.overrides = d.overrides.filter((o) => o.untilMs > d.nowMs);

  if (d.props.writing && d.props.paperLines < MAX_PAPER_LINES) {
    let acc = d.props.paperAccMs + dtMs * pace;
    let lines = d.props.paperLines;
    while (acc >= TIMING.paperLine && lines < MAX_PAPER_LINES) {
      acc -= TIMING.paperLine;
      lines += 1;
    }
    d.props = { ...d.props, paperLines: lines, paperAccMs: acc };
  }

  if (d.turnOpen && !d.turnAnswered && !d.composeQueued && !d.searchPending && d.turnId !== null) {
    d.quietMs += dtMs;
    const holding = d.running === null || isHold(d.running.job);
    if (d.quietMs > QUIET_MS && d.queue.length === 0 && holding) {
      d.composeQueued = true;
      push(d, { kind: OfficeActivity.Compose, turnId: d.turnId });
    }
  }

  const idle = !d.turnOpen && d.running === null && d.queue.length === 0;
  if (idle && options.idleRoutines) {
    d.idleMs += dtMs;
    if (d.idleMs > IDLE_ROUTINE_MS) {
      d.idleMs = 0;
      d.queue = [{ kind: "routine", routine: pick(d, ROUTINES, IdleRoutine.ReadTablet) }];
    }
  } else if (!idle) {
    d.idleMs = 0;
  }

  interpret(d, dtMs * pace, options);
  return d;
}

/** Everyone at their home station in their resting pose. */
export function homeActors(): ActorState[] {
  const employees = OFFICE_ROSTER.map((employee): ActorState => {
    const station = STATIONS[employee.home];
    return {
      id: employee.id,
      at: station.at,
      facing: station.facing,
      pose: station.seated ? CharacterPose.Sit : CharacterPose.Idle,
      seated: station.seated,
    };
  });
  const catStation = STATIONS[OFFICE_CAT.home];
  return [
    ...employees,
    { id: OFFICE_CAT_ID, at: catStation.at, facing: catStation.facing, pose: CharacterPose.Nap, seated: false },
  ];
}

const HOME_ACTORS: readonly ActorState[] = homeActors();

/**
 * The office as a `SceneState`: `base` supplies everyone the director
 * does not control (colleagues and the cat); the assistant comes from the
 * director, and colleagues it borrows take their temporary pose.
 */
export function directorScene(state: DirectorState, base: readonly ActorState[] = HOME_ACTORS): SceneState {
  const overrides = state.overrides.filter((o) => o.untilMs > state.nowMs);
  const actors = base.map((actor): ActorState => {
    if (actor.id === EmployeeId.Assistant) return { id: actor.id, ...state.assistant };
    const override = overrides.find((o) => o.actor === actor.id);
    return override === undefined ? actor : { ...actor, pose: override.pose, seated: override.seated };
  });
  const props = state.props;
  const monitor = props.monitor;
  return {
    actors,
    bubbles: state.bubbles
      .filter((b) => b.untilMs > state.nowMs)
      .map((b) => ({ actorId: b.actorId, kind: b.kind, text: b.text })),
    activity: state.activity,
    narration: state.narration,
    pulledShelves: props.pulledShelves,
    searchNote: props.note,
    monitor:
      monitor === null
        ? null
        : { query: monitor.query.slice(0, monitor.results ? monitor.query.length : monitor.typed), showingResults: monitor.results },
    desk: { books: props.consulted, paperLines: props.paperLines, pinnedSources: props.pinned },
    cues: state.cues,
  };
}

/** True while the assistant's draft is on its desk: it is writing, or the draft has lines or source tabs. */
export function isDrafting(scene: SceneState): boolean {
  const assistant = scene.actors.find((actor) => actor.id === EmployeeId.Assistant);
  return assistant?.pose === CharacterPose.Write || scene.desk.paperLines > 0 || scene.desk.pinnedSources > 0;
}

/** True while the assistant works on a chat turn, so the spotlight follows it; a greeting does not count. */
export function isSpotlit(scene: SceneState): boolean {
  return scene.activity !== null && scene.activity !== OfficeActivity.Greet;
}
