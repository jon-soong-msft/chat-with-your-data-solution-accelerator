/**
 * Short-lived overlay effects for the office, as frame-relative
 * positions with timings, so the renderer only has to animate them:
 * what plays for each one-shot scene cue (the question flying into the
 * in-tray, the answer flying off to the chat, a rejected draft into the
 * bin, scattered papers, a drink poured at the pantry), for clickable
 * scenery, and the hearts that rise from the petted cat.
 */
import { EasterEgg, OverlayEffectKind, SceneCue } from "@/models/office";
import type { TilePoint } from "@/models/office";
import { PERSONA } from "@/persona/persona";
import {
  BIN_ANCHOR,
  CHAT_EDGE,
  DESK_ANCHOR,
  EOM_ANCHOR,
  IN_TRAY_ANCHOR,
  PANTRY_ANCHOR,
  TREE_ANCHOR,
  tileFramePosition,
} from "./officeAnchors";
import type { FramePosition } from "./officeAnchors";

export interface EffectSpec {
  readonly kind: OverlayEffectKind;
  /** Emoji for flying and floating effects; bubble text for `say`. */
  readonly text: string;
  readonly from: FramePosition;
  /** Where a flying effect lands; where a floating one drifts to. */
  readonly to: FramePosition;
  readonly durationMs: number;
  readonly delayMs: number;
}

export interface OverlayEffect extends EffectSpec {
  readonly id: number;
}

export const FLY_MS = 900;
export const FLOAT_MS = 1400;
export const SAY_MS = 1800;
const DROP_MS = 600;
const STEAM_MS = 2200;
const SPARKLE_MS = 1600;
const HEART_STAGGER_MS = 120;
/** Sideways drift between neighbouring hearts, in percent of the frame. */
const HEART_SPREAD = 1.4;
const HEARTS: readonly string[] = ["💚", "💛", "🩵", "💚"];

function offset(point: FramePosition, dx: number, dy: number): FramePosition {
  return { x: point.x + dx, y: point.y + dy };
}

function fly(text: string, from: FramePosition, to: FramePosition, durationMs = FLY_MS, delayMs = 0): EffectSpec {
  return { kind: OverlayEffectKind.Fly, text, from, to, durationMs, delayMs };
}

function float(text: string, at: FramePosition, durationMs = FLOAT_MS, delayMs = 0, drift = 0): EffectSpec {
  return { kind: OverlayEffectKind.Float, text, from: at, to: offset(at, drift, 0), durationMs, delayMs };
}

function say(text: string, at: TilePoint): EffectSpec {
  const position = tileFramePosition(at);
  return { kind: OverlayEffectKind.Say, text, from: position, to: position, durationMs: SAY_MS, delayMs: 0 };
}

function drinkPour(): EffectSpec[] {
  const spout = tileFramePosition(PANTRY_ANCHOR);
  return [float("♨️", spout, STEAM_MS), fly("💧", offset(spout, 0, -1.5), offset(spout, 0, 2.5), DROP_MS)];
}

/** Effects that play when the director fires `cue`. */
export function cueEffects(cue: SceneCue): EffectSpec[] {
  const desk = tileFramePosition(DESK_ANCHOR);
  switch (cue) {
    case SceneCue.PlaneToInTray:
      return [fly("✉️", CHAT_EDGE, tileFramePosition(IN_TRAY_ANCHOR))];
    case SceneCue.ScrollToChat:
      return [fly("📜", desk, CHAT_EDGE)];
    case SceneCue.PaperToBin:
      return [fly("📃", desk, tileFramePosition(BIN_ANCHOR), DROP_MS)];
    case SceneCue.PapersScatter:
      return [
        fly("📄", desk, offset(desk, -6, 5)),
        fly("📄", desk, offset(desk, 5, 6), FLY_MS, 80),
        fly("📄", desk, offset(desk, -1, 8), FLY_MS, 160),
      ];
    case SceneCue.DrinkPour:
      return drinkPour();
    case SceneCue.CatCurious:
      return [];
  }
}

/** Effects that play when the user clicks a piece of scenery. */
export function easterEggEffects(egg: EasterEgg): EffectSpec[] {
  switch (egg) {
    case EasterEgg.CircuitTree:
      return [float("✨", tileFramePosition(TREE_ANCHOR), SPARKLE_MS)];
    case EasterEgg.PantryMachine:
      return [...drinkPour(), say(PERSONA.office.lines.pantryReady, { ...PANTRY_ANCHOR, z: 2.2 })];
    case EasterEgg.EmployeeOfTheMonth:
      return [float("🏆✨", tileFramePosition(EOM_ANCHOR), SPARKLE_MS)];
    case EasterEgg.Window:
    case EasterEgg.NoticeBoard:
      return [];
  }
}

/** Hearts that rise, staggered and fanning out, from the petted cat. */
export function heartEffects(at: FramePosition): EffectSpec[] {
  return HEARTS.map((heart, k) => float(heart, at, FLOAT_MS, k * HEART_STAGGER_MS, (k - 1.5) * HEART_SPREAD));
}
