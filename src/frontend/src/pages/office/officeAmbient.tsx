/**
 * Ambient office life around the assistant's work, as a pure, seeded
 * state machine like the director:
 * - colleagues run their own desk routine now and then (the desk pose
 *   in their look, such as Operations stamping forms), and Customer
 *   Service greets visitors and answers the phone;
 * - two colleagues sometimes meet at the pantry for a short chat; a chat
 *   never starts while the assistant is working on a question;
 * - the office cat naps on the sofa, wanders the floor, and dashes to
 *   the warm research laptop when the assistant starts a web search;
 * - clicked characters react: a colleague waves, the cat sits up and
 *   purrs.
 * What everyone says comes from the persona. It moves everyone except
 * the assistant; `composeScene` merges it with the director's scene.
 * Under reduced motion everyone rests at home.
 */
import { BubbleKind, CharacterPose, EmployeeId, Facing, OFFICE_CAT_ID, SceneCue, StationId } from "@/models/office";
import type { ActorId, ActorState, Bubble, CueEvent, SceneState, Station, TilePoint } from "@/models/office";
import { PERSONA } from "@/persona/persona";
import { facingForStep } from "./iso";
import { directorScene, homeActors } from "./officeDirector";
import type { DirectorState, TimedBubble } from "./officeDirector";
import { CAT_WANDER_SPOTS, OBSTACLES, PERCH_APPROACH, ROOM, STATIONS } from "./officeLayout";
import { createNavGrid, findPath, walkAlong } from "./officeNav";
import { nextRandom } from "./officeRandom";
import { OFFICE_CAT, OFFICE_ROSTER, rosterEntry } from "./officeRoster";

export const COLLEAGUE_TILES_PER_SECOND = 2.4;
export const CAT_TILES_PER_SECOND = 1.6;
/** Pantry chats are a relaxed stroll. */
const STROLL = 0.8;
/** The cat's dash to the warm laptop. */
const ZOOMIES = 2.6;
/** How high the cat arcs when it jumps on or off furniture. */
const HOP_ARC = 0.35;
const RAISED_Z = 0.05;
const ARRIVE_EPSILON = 0.12;
const MAX_STEPS_PER_TICK = 32;

const TIMING = {
  restMin: 4000,
  restSpread: 6000,
  routineMin: 1800,
  routineSpread: 1800,
  phoneSay: 2000,
  phoneHold: 2400,
  welcomeDelay: 1200,
  welcomeSay: 2400,
  welcomeHold: 1600,
  banterGapMin: 15000,
  banterGapSpread: 12000,
  banterRetry: 3000,
  banterLine: 2400,
  banterBeat: 2600,
  napMin: 14000,
  napSpread: 12000,
  pauseMin: 2500,
  pauseSpread: 2500,
  hop: 450,
  laptopStay: 7000,
  wave: 1500,
  catSitUp: 2500,
  catSay: 1500,
} as const;

const LINES = PERSONA.office.lines;
/** Pantry chat for a persona without any; persona validation requires at least one. */
const FALLBACK_BANTER: readonly [string, string] = ["Hi!", "Hello!"];

/** What the cat is up to. */
const CatActivity = {
  Nap: "nap",
  Wander: "wander",
  Laptop: "laptop",
} as const;
type CatActivity = (typeof CatActivity)[keyof typeof CatActivity];

/** Where a pantry chat has got to. */
const BanterPhase = {
  Gather: "gather",
  First: "first",
  Second: "second",
  Home: "home",
} as const;
type BanterPhase = (typeof BanterPhase)[keyof typeof BanterPhase];

export type AmbientStep =
  | { readonly kind: "walk"; readonly to: TilePoint; readonly tilesPerSecond: number }
  | { readonly kind: "hop"; readonly to: TilePoint; readonly ms: number }
  | {
      readonly kind: "pose";
      readonly pose: CharacterPose;
      readonly facing: Facing | null;
      readonly seated: boolean | null;
    }
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "say"; readonly text: string; readonly ms: number };

export interface AmbientActor {
  readonly id: ActorId;
  readonly at: TilePoint;
  readonly facing: Facing;
  readonly pose: CharacterPose;
  readonly seated: boolean;
  /** Steps still to play; empty when the actor is free. */
  readonly plan: readonly AmbientStep[];
  /** Time spent on the current wait or hop. */
  readonly elapsed: number;
  /** Waypoints left on the current walk, once planned. */
  readonly route: readonly TilePoint[] | null;
  /** Where the current hop started. */
  readonly hopFrom: TilePoint | null;
  /** Time left before the next desk routine. */
  readonly restMs: number;
}

/** A pose shown for a while in reaction to a click. */
export interface PoseOverride {
  readonly actor: ActorId;
  readonly pose: CharacterPose;
  readonly untilMs: number;
}

export interface Banter {
  readonly speaker: ActorId;
  readonly listener: ActorId;
  readonly lines: readonly [string, string];
  readonly phase: BanterPhase;
  readonly elapsed: number;
}

export interface AmbientState {
  readonly nowMs: number;
  readonly seed: number;
  /** Colleagues in roster order, then the cat. */
  readonly actors: readonly AmbientActor[];
  readonly bubbles: readonly TimedBubble[];
  readonly overrides: readonly PoseOverride[];
  readonly banter: Banter | null;
  readonly banterInMs: number;
  readonly catActivity: CatActivity;
}

export interface AmbientContext {
  /** The assistant is working on a question, so no pantry chat starts. */
  readonly turnOpen: boolean;
  /** Keep everyone resting at home. */
  readonly reducedMotion: boolean;
}

type MutableActor = { -readonly [K in keyof AmbientActor]: AmbientActor[K] };
interface Draft {
  nowMs: number;
  seed: number;
  actors: MutableActor[];
  bubbles: readonly TimedBubble[];
  overrides: readonly PoseOverride[];
  banter: Banter | null;
  banterInMs: number;
  catActivity: CatActivity;
}

const NAV_GRID = createNavGrid(ROOM, OBSTACLES);
const PERCHES: readonly StationId[] = [StationId.CatSofa, StationId.CatLaptop];
const COLLEAGUES: readonly ActorId[] = OFFICE_ROSTER.filter((entry) => entry.id !== EmployeeId.Assistant).map(
  (entry) => entry.id,
);
/** The assistant's place in the cast list; the director always draws it. */
const ASSISTANT_AT_DESK: readonly ActorState[] = homeActors().filter((actor) => actor.id === EmployeeId.Assistant);

// ------------------------------------------------------------ helpers

function random(d: Draft): number {
  const [value, seed] = nextRandom(d.seed);
  d.seed = seed;
  return value;
}

function between(d: Draft, min: number, spread: number): number {
  return min + random(d) * spread;
}

function pick<T>(d: Draft, items: readonly T[], fallback: T): T {
  return items[Math.floor(random(d) * items.length)] ?? fallback;
}

/** A random line from one of the persona's line lists, which are never empty. */
function pickLine(d: Draft, lines: readonly string[]): string {
  return pick(d, lines, lines[0] ?? "");
}

function homeStation(id: ActorId): Station {
  return id === OFFICE_CAT_ID ? STATIONS[OFFICE_CAT.home] : STATIONS[rosterEntry(id).home];
}

function near(a: TilePoint, b: TilePoint): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < ARRIVE_EPSILON && Math.abs(a.z - b.z) < RAISED_Z;
}

const walk = (to: TilePoint, tilesPerSecond: number): AmbientStep => ({ kind: "walk", to, tilesPerSecond });
const wait = (ms: number): AmbientStep => ({ kind: "wait", ms });
const say = (text: string, ms: number): AmbientStep => ({ kind: "say", text, ms });
const pose = (p: CharacterPose, facing: Facing | null = null, seated: boolean | null = null): AmbientStep => ({
  kind: "pose",
  pose: p,
  facing,
  seated,
});

function restAtHome(id: ActorId): AmbientStep {
  const station = homeStation(id);
  return pose(station.seated ? CharacterPose.Sit : CharacterPose.Idle, station.facing, station.seated);
}

function goHome(id: ActorId, tilesPerSecond: number): AmbientStep[] {
  return [walk(homeStation(id).at, tilesPerSecond), restAtHome(id)];
}

// -------------------------------------------------------- cat plans

/** Hop down from the perch the cat is on, if it is up on one. */
function climbDown(at: TilePoint): AmbientStep[] {
  if (at.z < RAISED_Z) return [];
  let best: TilePoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const perch of PERCHES) {
    const approach = PERCH_APPROACH[perch];
    const distance = Math.hypot(STATIONS[perch].at.x - at.x, STATIONS[perch].at.y - at.y);
    if (approach !== undefined && distance < bestDistance) {
      best = approach;
      bestDistance = distance;
    }
  }
  return best === null ? [] : [{ kind: "hop", to: best, ms: TIMING.hop }];
}

function climbOnto(perch: StationId, tilesPerSecond: number): AmbientStep[] {
  const approach = PERCH_APPROACH[perch];
  const station = STATIONS[perch];
  return [
    ...(approach === undefined ? [] : [walk(approach, tilesPerSecond)]),
    { kind: "hop", to: station.at, ms: TIMING.hop },
    pose(CharacterPose.Sit, station.facing, false),
  ];
}

function napPlan(d: Draft): AmbientStep[] {
  return [pose(CharacterPose.Nap, null, false), wait(between(d, TIMING.napMin, TIMING.napSpread))];
}

function wanderPlan(d: Draft, at: TilePoint): AmbientStep[] {
  const steps = climbDown(at);
  for (let visit = 0; visit < 2; visit++) {
    steps.push(
      walk(pick(d, CAT_WANDER_SPOTS, STATIONS[StationId.CatSofa].at), CAT_TILES_PER_SECOND),
      pose(CharacterPose.Sit, pick(d, [Facing.FrontLeft, Facing.FrontRight], Facing.FrontLeft), false),
      wait(between(d, TIMING.pauseMin, TIMING.pauseSpread)),
    );
  }
  steps.push(...climbOnto(StationId.CatSofa, CAT_TILES_PER_SECOND));
  return steps;
}

function laptopPlan(at: TilePoint): AmbientStep[] {
  return [
    say("Zoomies! 💨", 1200),
    ...climbDown(at),
    ...climbOnto(StationId.CatLaptop, CAT_TILES_PER_SECOND * ZOOMIES),
    say("Warm laptop! 🐾", 1600),
    wait(TIMING.laptopStay),
  ];
}

// ---------------------------------------------------- colleague plans

function deskRoutine(d: Draft, id: ActorId): AmbientStep[] {
  if (id === EmployeeId.CustomerService) {
    return [
      pose(CharacterPose.Phone),
      say(pickLine(d, LINES.phone), TIMING.phoneSay),
      wait(TIMING.phoneHold),
      restAtHome(id),
    ];
  }
  if (id === OFFICE_CAT_ID) return [];
  return [
    pose(rosterEntry(id).look.deskPose),
    wait(between(d, TIMING.routineMin, TIMING.routineSpread)),
    restAtHome(id),
  ];
}

/** Customer Service waves visitors in with the reception sign's greeting. */
function welcomePlan(): AmbientStep[] {
  return [
    wait(TIMING.welcomeDelay),
    pose(CharacterPose.Wave),
    say(`${PERSONA.office.receptionTitle} 👋`, TIMING.welcomeSay),
    wait(TIMING.welcomeHold),
    restAtHome(EmployeeId.CustomerService),
  ];
}

// ---------------------------------------------------------- creation

function restingActor(id: ActorId, restMs: number): MutableActor {
  const station = homeStation(id);
  const isCat = id === OFFICE_CAT_ID;
  return {
    id,
    at: station.at,
    facing: station.facing,
    pose: isCat ? CharacterPose.Nap : station.seated ? CharacterPose.Sit : CharacterPose.Idle,
    seated: station.seated,
    plan: [],
    elapsed: 0,
    route: null,
    hopFrom: null,
    restMs,
  };
}

export function createAmbient(seed = 7): AmbientState {
  const d: Draft = {
    nowMs: 0,
    seed,
    actors: [],
    bubbles: [],
    overrides: [],
    banter: null,
    banterInMs: 0,
    catActivity: CatActivity.Nap,
  };
  const cast: readonly ActorId[] = [...COLLEAGUES, OFFICE_CAT_ID];
  d.actors = cast.map((id) => restingActor(id, between(d, TIMING.restMin, TIMING.restSpread)));
  for (const actor of d.actors) {
    if (actor.id === EmployeeId.CustomerService) actor.plan = welcomePlan();
    if (actor.id === OFFICE_CAT_ID) actor.plan = napPlan(d);
  }
  d.banterInMs = between(d, TIMING.banterGapMin, TIMING.banterGapSpread);
  return d;
}

// ------------------------------------------------------- interpreter

function nextStep(actor: MutableActor): void {
  actor.plan = actor.plan.slice(1);
  actor.elapsed = 0;
  actor.route = null;
  actor.hopFrom = null;
}

function addBubble(d: Draft, actor: ActorId, text: string, ms: number): void {
  d.bubbles = [
    ...d.bubbles.filter((bubble) => bubble.actorId !== actor),
    { actorId: actor, kind: BubbleKind.Speech, text, untilMs: d.nowMs + ms },
  ];
}

/** Plays `actor`'s plan with `budgetMs` of time. */
function run(d: Draft, actor: MutableActor, budgetMs: number): void {
  let budget = budgetMs;
  for (let guard = 0; guard < MAX_STEPS_PER_TICK; guard++) {
    const step = actor.plan[0];
    if (step === undefined) return;
    switch (step.kind) {
      case "pose":
        actor.pose = step.pose;
        actor.facing = step.facing ?? actor.facing;
        actor.seated = step.seated ?? actor.seated;
        nextStep(actor);
        continue;
      case "say":
        addBubble(d, actor.id, step.text, step.ms);
        nextStep(actor);
        continue;
      case "wait": {
        const remaining = step.ms - actor.elapsed;
        if (budget >= remaining) {
          budget -= remaining;
          nextStep(actor);
          continue;
        }
        actor.elapsed += budget;
        return;
      }
      case "hop": {
        const from = actor.hopFrom ?? actor.at;
        const spent = Math.min(budget, step.ms - actor.elapsed);
        actor.elapsed += spent;
        budget -= spent;
        const t = Math.min(1, actor.elapsed / step.ms);
        const dx = step.to.x - from.x;
        const dy = step.to.y - from.y;
        if (Math.hypot(dx, dy) > 1e-6) actor.facing = facingForStep(dx, dy);
        actor.pose = CharacterPose.Walk;
        actor.seated = false;
        if (t >= 1) {
          actor.at = step.to;
          nextStep(actor);
          continue;
        }
        actor.at = {
          x: from.x + dx * t,
          y: from.y + dy * t,
          z: from.z + (step.to.z - from.z) * t + Math.sin(Math.PI * t) * HOP_ARC,
        };
        actor.hopFrom = from;
        return;
      }
      case "walk": {
        if (near(actor.at, step.to)) {
          actor.at = step.to;
          actor.pose = CharacterPose.Idle;
          nextStep(actor);
          continue;
        }
        const route = actor.route ?? findPath(NAV_GRID, actor.at, step.to);
        const progress = walkAlong(actor.at, actor.facing, route, (step.tilesPerSecond * budget) / 1000);
        budget = (progress.leftover * 1000) / step.tilesPerSecond;
        actor.facing = progress.facing;
        actor.seated = false;
        if (progress.route.length === 0) {
          actor.at = step.to;
          actor.pose = CharacterPose.Idle;
          nextStep(actor);
          continue;
        }
        actor.at = progress.at;
        actor.pose = CharacterPose.Walk;
        actor.route = progress.route;
        return;
      }
    }
  }
}

function actorOf(d: Draft, id: ActorId): MutableActor | undefined {
  return d.actors.find((actor) => actor.id === id);
}

function isWalking(actor: AmbientActor): boolean {
  return actor.plan.some((step) => step.kind === "walk");
}

function inBanter(d: Draft, id: ActorId): boolean {
  return d.banter !== null && (d.banter.speaker === id || d.banter.listener === id);
}

function startBanter(d: Draft): void {
  const free = d.actors.filter(
    (actor) =>
      actor.id !== OFFICE_CAT_ID && !isWalking(actor) && near(actor.at, homeStation(actor.id).at),
  );
  if (free.length < 2) {
    d.banterInMs = TIMING.banterRetry;
    return;
  }
  const speaker = pick(d, free, free[0]);
  const others = free.filter((actor) => actor !== speaker);
  const listener = pick(d, others, others[0]);
  if (speaker === undefined || listener === undefined) return;
  const strollSpeed = COLLEAGUE_TILES_PER_SECOND * STROLL;
  speaker.plan = [walk(STATIONS[StationId.PantryLeft].at, strollSpeed), pose(CharacterPose.Sip, Facing.FrontRight, false)];
  listener.plan = [walk(STATIONS[StationId.PantryRight].at, strollSpeed), pose(CharacterPose.Idle, Facing.FrontLeft, false)];
  for (const actor of [speaker, listener]) {
    actor.elapsed = 0;
    actor.route = null;
    actor.hopFrom = null;
  }
  d.banter = {
    speaker: speaker.id,
    listener: listener.id,
    lines: pick(d, LINES.banter, LINES.banter[0] ?? FALLBACK_BANTER),
    phase: BanterPhase.Gather,
    elapsed: 0,
  };
  d.banterInMs = between(d, TIMING.banterGapMin, TIMING.banterGapSpread);
}

function progressBanter(d: Draft, dtMs: number): void {
  const banter = d.banter;
  if (banter === null) return;
  const speaker = actorOf(d, banter.speaker);
  const listener = actorOf(d, banter.listener);
  if (speaker === undefined || listener === undefined) {
    d.banter = null;
    return;
  }
  const strollSpeed = COLLEAGUE_TILES_PER_SECOND * STROLL;
  const elapsed = banter.elapsed + dtMs;
  switch (banter.phase) {
    case BanterPhase.Gather:
      if (speaker.plan.length === 0 && listener.plan.length === 0) {
        speaker.plan = [say(banter.lines[0], TIMING.banterLine)];
        d.banter = { ...banter, phase: BanterPhase.First, elapsed: 0 };
      }
      return;
    case BanterPhase.First:
      if (elapsed < TIMING.banterBeat) {
        d.banter = { ...banter, elapsed };
        return;
      }
      listener.plan = [pose(CharacterPose.Wave), say(banter.lines[1], TIMING.banterLine)];
      d.banter = { ...banter, phase: BanterPhase.Second, elapsed: 0 };
      return;
    case BanterPhase.Second:
      if (elapsed < TIMING.banterBeat) {
        d.banter = { ...banter, elapsed };
        return;
      }
      speaker.plan = goHome(speaker.id, strollSpeed);
      listener.plan = goHome(listener.id, strollSpeed);
      d.banter = { ...banter, phase: BanterPhase.Home, elapsed: 0 };
      return;
    case BanterPhase.Home:
      if (speaker.plan.length === 0 && listener.plan.length === 0) {
        speaker.restMs = between(d, TIMING.restMin, TIMING.restSpread);
        listener.restMs = between(d, TIMING.restMin, TIMING.restSpread);
        d.banter = null;
      }
      return;
  }
}

function schedule(d: Draft, actor: MutableActor, dtMs: number): void {
  if (actor.plan.length > 0) return;
  if (actor.id === OFFICE_CAT_ID) {
    if (d.catActivity === CatActivity.Wander) {
      d.catActivity = CatActivity.Nap;
      actor.plan = napPlan(d);
    } else {
      d.catActivity = CatActivity.Wander;
      actor.plan = wanderPlan(d, actor.at);
    }
    return;
  }
  if (inBanter(d, actor.id)) return;
  actor.restMs -= dtMs;
  if (actor.restMs > 0) return;
  actor.plan = deskRoutine(d, actor.id);
  actor.restMs = between(d, TIMING.restMin, TIMING.restSpread);
}

function toDraft(state: AmbientState): Draft {
  return { ...state, actors: state.actors.map((actor) => ({ ...actor })) };
}

/** Everyone back home at rest, with nothing planned. */
function settle(d: Draft): Draft {
  d.actors = d.actors.map((actor) => restingActor(actor.id, actor.restMs));
  d.banter = null;
  d.catActivity = CatActivity.Nap;
  return d;
}

// --------------------------------------------------------- public API

export function advanceAmbient(state: AmbientState, dtMs: number, context: AmbientContext): AmbientState {
  if (!(dtMs > 0)) return state;
  const d = toDraft(state);
  d.nowMs += dtMs;
  d.bubbles = d.bubbles.filter((bubble) => bubble.untilMs > d.nowMs);
  d.overrides = d.overrides.filter((override) => override.untilMs > d.nowMs);
  if (context.reducedMotion) return settle(d);

  if (d.banter === null) {
    if (!context.turnOpen) d.banterInMs -= dtMs;
    if (d.banterInMs <= 0) startBanter(d);
  }
  for (const actor of d.actors) {
    schedule(d, actor, dtMs);
    run(d, actor, dtMs);
  }
  progressBanter(d, dtMs);
  return d;
}

/** Reacts to the director's cues: a web search sends the cat to the laptop. */
export function applyAmbientCues(state: AmbientState, cues: readonly CueEvent[]): AmbientState {
  if (!cues.some((event) => event.cue === SceneCue.CatCurious) || state.catActivity === CatActivity.Laptop) {
    return state;
  }
  const d = toDraft(state);
  const cat = actorOf(d, OFFICE_CAT_ID);
  if (cat === undefined) return state;
  d.catActivity = CatActivity.Laptop;
  cat.plan = laptopPlan(cat.at);
  cat.elapsed = 0;
  cat.route = null;
  cat.hopFrom = null;
  return d;
}

/** Reacts to a click: a colleague waves; the cat purrs and sits up from a nap. */
export function pokeAmbient(state: AmbientState, id: ActorId): AmbientState {
  const d = toDraft(state);
  const actor = actorOf(d, id);
  if (actor === undefined) return state;
  if (id === OFFICE_CAT_ID) {
    addBubble(d, id, pickLine(d, LINES.cat), TIMING.catSay);
    if (actor.pose === CharacterPose.Nap) {
      d.overrides = [
        ...d.overrides.filter((override) => override.actor !== id),
        { actor: id, pose: CharacterPose.Sit, untilMs: d.nowMs + TIMING.catSitUp },
      ];
    }
    return d;
  }
  if (actor.pose === CharacterPose.Walk) return state;
  d.overrides = [
    ...d.overrides.filter((override) => override.actor !== id),
    { actor: id, pose: CharacterPose.Wave, untilMs: d.nowMs + TIMING.wave },
  ];
  return d;
}

/** Everyone the ambient office moves, plus the assistant resting at its desk. */
export function ambientActors(state: AmbientState): ActorState[] {
  return [
    ...ASSISTANT_AT_DESK,
    ...state.actors.map((actor): ActorState => {
      const override = state.overrides.find((o) => o.actor === actor.id && o.untilMs > state.nowMs);
      return {
        id: actor.id,
        at: actor.at,
        facing: actor.facing,
        pose: override?.pose ?? actor.pose,
        seated: actor.seated,
      };
    }),
  ];
}

export function ambientBubbles(state: AmbientState): Bubble[] {
  return state.bubbles
    .filter((bubble) => bubble.untilMs > state.nowMs)
    .map((bubble) => ({ actorId: bubble.actorId, kind: bubble.kind, text: bubble.text }));
}

/**
 * The whole office: the director's scene over the ambient cast. When
 * both give the same character a bubble, the director's wins.
 */
export function composeScene(director: DirectorState, ambient: AmbientState): SceneState {
  const scene = directorScene(director, ambientActors(ambient));
  const speaking = new Set(scene.bubbles.map((bubble) => bubble.actorId));
  const extra = ambientBubbles(ambient).filter((bubble) => !speaking.has(bubble.actorId));
  return extra.length === 0 ? scene : { ...scene, bubbles: [...scene.bubbles, ...extra] };
}
