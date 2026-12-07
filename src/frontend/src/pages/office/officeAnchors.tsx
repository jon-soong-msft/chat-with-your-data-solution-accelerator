/**
 * Where HTML overlays attach to the isometric scene: the scene's
 * viewBox, the point above a character's head, fixed spots such as the
 * assistant's desk or the waste bin, and the conversion of an SVG point
 * to a percentage position on the frame that holds the scene, so
 * bubbles, notes and effects line up at any stage size.
 */
import { OFFICE_CAT_ID } from "@/models/office";
import type { ActorState, ShelfId, TilePoint } from "@/models/office";
import { toScreen } from "./iso";
import type { ScreenPoint, ViewBox } from "./iso";
import { SHELF_DEPTH, SHELF_WIDTH, SHELVES } from "./officeLayout";

/**
 * The scene's viewBox: the room's floor and walls plus a 40-unit margin
 * (kept equal to `roomViewBox` for `ROOM` by the anchors test).
 */
export const OFFICE_VIEW_BOX: ViewBox = { x: -424, y: -176, width: 976, height: 664 };

/** Height of a robot's head above its feet, in SVG units. */
export const ROBOT_HEAD_HEIGHT = 80;
/** Height of the cat's head above its paws, in SVG units. */
export const CAT_HEAD_HEIGHT = 36;
/** How far a seated character's head drops. */
export const SEATED_HEAD_DROP = 5;

/** Middle of the paper on the assistant's desk. */
export const DESK_ANCHOR: TilePoint = { x: 4.3, y: 4.1, z: 1.05 };
/** The assistant's in-tray, where new questions land. */
export const IN_TRAY_ANCHOR: TilePoint = { x: 5.18, y: 3.87, z: 0.85 };
/** Rim of the waste bin beside the assistant's desk. */
export const BIN_ANCHOR: TilePoint = { x: 2.75, y: 4.45, z: 0.45 };
/** Spout of the pantry's drinks machine. */
export const PANTRY_ANCHOR: TilePoint = { x: 0.42, y: 6.9, z: 1.6 };
/** Crown of the circuit tree plant. */
export const TREE_ANCHOR: TilePoint = { x: 7.65, y: 0.75, z: 1.9 };
/** The "Employee of the Month" frame. */
export const EOM_ANCHOR: TilePoint = { x: 0, y: 10.6, z: 2.7 };

/** A position on the scene frame, in percent of its width and height. */
export interface FramePosition {
  readonly x: number;
  readonly y: number;
}

/** Right edge of the frame, where the chat drawer opens. */
export const CHAT_EDGE: FramePosition = { x: 100, y: 35 };

/** Top of a shelf's crown, where the search note is pinned. */
export function shelfNoteAnchor(shelf: ShelfId): TilePoint {
  return { x: SHELVES[shelf].x0 + SHELF_WIDTH / 2, y: SHELF_DEPTH, z: 2.75 };
}

/** The SVG point just above a character's head. */
export function headAnchor(actor: ActorState): ScreenPoint {
  const feet = toScreen(actor.at);
  const height = actor.id === OFFICE_CAT_ID ? CAT_HEAD_HEIGHT : ROBOT_HEAD_HEIGHT;
  return { x: feet.x, y: feet.y - height + (actor.seated ? SEATED_HEAD_DROP : 0) };
}

/** Percentage position of an SVG point on the frame showing `viewBox`. */
export function framePosition(point: ScreenPoint, viewBox: ViewBox = OFFICE_VIEW_BOX): FramePosition {
  return {
    x: ((point.x - viewBox.x) / viewBox.width) * 100,
    y: ((point.y - viewBox.y) / viewBox.height) * 100,
  };
}

/** Percentage position of a tile point on the frame. */
export function tileFramePosition(point: TilePoint, viewBox: ViewBox = OFFICE_VIEW_BOX): FramePosition {
  return framePosition(toScreen(point), viewBox);
}
