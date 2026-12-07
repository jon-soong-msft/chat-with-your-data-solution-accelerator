/**
 * Isometric geometry for the office scene: the 2:1 dimetric projection
 * from floor tiles to SVG user units, transforms that glue flat artwork
 * onto a wall, a box face or the floor, three-face box polygons with
 * shading, upright cylinders, the eight-point star, how much sign
 * lettering shrinks to fit its sign, the movement-to-facing rule, and
 * the painter's depth key that orders furniture and characters.
 *
 * Coordinates: `x` runs along the back-right wall, `y` along the
 * back-left wall and `z` is height. One floor tile projects to a
 * 64 x 32 px diamond and one height unit to 40 px. On screen a box's
 * +y face is its left face and its +x face its right face; the viewer
 * looks from the +x/+y corner, so larger `x + y` is closer.
 */
import { Facing } from "@/models/office";
import type { TilePoint } from "@/models/office";

export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;
export const HEIGHT_UNIT = 40;

/** Local units per tile along a wall or floor plane transform. */
export const PLANE_UNITS_PER_TILE = TILE_WIDTH / 2;

/** Depth bonus for raised characters so they draw over what they stand on. */
const RAISED_DEPTH_BONUS = 0.45;
const RAISED_Z = 0.2;

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface IsoBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** SVG `points` strings for the three visible faces of an `IsoBox`. */
export interface BoxFaces {
  readonly top: string;
  readonly left: string;
  readonly right: string;
}

export interface FaceColors {
  readonly top: string;
  readonly left: string;
  readonly right: string;
}

/** Side path plus top ellipse of an upright cylinder, in SVG units. */
export interface CylinderShape {
  readonly side: string;
  readonly top: { readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number };
}

export interface ViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function tile(x: number, y: number, z = 0): TilePoint {
  return { x, y, z };
}

export function toScreen(point: TilePoint): ScreenPoint {
  return {
    x: ((point.x - point.y) * TILE_WIDTH) / 2,
    y: ((point.x + point.y) * TILE_HEIGHT) / 2 - point.z * HEIGHT_UNIT,
  };
}

const fmt = (n: number): string => n.toFixed(2);

/** SVG `points` attribute for a polygon through tile-space corners. */
export function polygonPoints(corners: readonly TilePoint[]): string {
  return corners
    .map((corner) => {
      const s = toScreen(corner);
      return `${fmt(s.x)},${fmt(s.y)}`;
    })
    .join(" ");
}

export function boxFaces(box: IsoBox): BoxFaces {
  const { x, y, z } = box;
  const x1 = x + box.width;
  const y1 = y + box.depth;
  const z1 = z + box.height;
  return {
    top: polygonPoints([tile(x, y, z1), tile(x1, y, z1), tile(x1, y1, z1), tile(x, y1, z1)]),
    left: polygonPoints([tile(x, y1, z), tile(x1, y1, z), tile(x1, y1, z1), tile(x, y1, z1)]),
    right: polygonPoints([tile(x1, y, z), tile(x1, y1, z), tile(x1, y1, z1), tile(x1, y, z1)]),
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Lighten (`amount` > 0) or darken (`amount` < 0) a `#rrggbb` colour by
 * mixing toward white or black. Anything that is not a six-digit hex
 * colour is returned unchanged.
 */
export function shadeColor(hex: string, amount: number): string {
  if (!HEX_COLOR.test(hex)) return hex;
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return (
    "#" +
    channels
      .map((c) => (amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)))
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Default face shading for a box: lit top, base left, shaded right. */
export function boxColors(base: string): FaceColors {
  return { top: shadeColor(base, 0.2), left: base, right: shadeColor(base, -0.2) };
}

export function cylinderShape(base: TilePoint, radius: number, height: number): CylinderShape {
  const b = toScreen(base);
  const topY = b.y - height * HEIGHT_UNIT;
  const rx = radius * Math.SQRT2 * (TILE_WIDTH / 2);
  const ry = radius * Math.SQRT2 * (TILE_HEIGHT / 2);
  const left = b.x - rx;
  const right = b.x + rx;
  return {
    side: `M${fmt(left)},${fmt(topY)} L${fmt(left)},${fmt(b.y)} A${fmt(rx)},${fmt(ry)} 0 0 0 ${fmt(right)},${fmt(b.y)} L${fmt(right)},${fmt(topY)} Z`,
    top: { cx: b.x, cy: topY, rx, ry },
  };
}

function matrix(a: number, b: number, c: number, d: number, origin: TilePoint): string {
  const s = toScreen(origin);
  return `matrix(${String(a)} ${String(b)} ${String(c)} ${String(d)} ${fmt(s.x)} ${fmt(s.y)})`;
}

/**
 * Transform for artwork on a face at constant y (the back-right wall or
 * a box front): local x runs along world +x and local y runs down.
 */
export function wallYTransform(origin: TilePoint): string {
  return matrix(1, 0.5, 0, 1, origin);
}

/**
 * Transform for artwork on a face at constant x (the back-left wall):
 * local x runs along world -y, so `origin` is the face's largest-y edge.
 */
export function wallXTransform(origin: TilePoint): string {
  return matrix(1, -0.5, 0, 1, origin);
}

/** Transform for artwork lying flat at `origin.z`: local x = world +x, local y = world +y. */
export function floorTransform(origin: TilePoint): string {
  return matrix(1, 0.5, -1, 0.5, origin);
}

/**
 * Facing for a step of (`dx`, `dy`) tiles: a front view when moving
 * toward the viewer or level with the screen, a back view otherwise;
 * left or right by the screen direction of travel.
 */
export function facingForStep(dx: number, dy: number): Facing {
  const right = dx - dy >= 0;
  const front = dx + dy >= -1e-4;
  if (front) return right ? Facing.FrontRight : Facing.FrontLeft;
  return right ? Facing.BackRight : Facing.BackLeft;
}

export function isBackFacing(facing: Facing): boolean {
  return facing === Facing.BackLeft || facing === Facing.BackRight;
}

export function isLeftFacing(facing: Facing): boolean {
  return facing === Facing.FrontLeft || facing === Facing.BackLeft;
}

/** Inner radius of the eight-point star, as a share of its outer radius. */
const STAR_INNER_RATIO = 0.62;

/**
 * SVG `points` for the eight-point star, in flat local units (no
 * projection), starting at the top tip.
 */
export function star8Points(cx: number, cy: number, radius: number): string {
  const points: string[] = [];
  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI / 8) * i - Math.PI / 2;
    const r = i % 2 === 1 ? radius * STAR_INNER_RATIO : radius;
    points.push(`${fmt(cx + r * Math.cos(angle))},${fmt(cy + r * Math.sin(angle))}`);
  }
  return points.join(" ");
}

/** Letters drawn narrower than most: spaces and light punctuation. */
const NARROW_LETTERS = " .,:;!'|";
/** First code point of the wide scripts (Hangul, CJK, full-width forms, emoji). */
const WIDE_FROM = 0x1100;

/** Generous advance of a bold sign letter, as a share of the font size. */
function letterEm(letter: string): number {
  if (NARROW_LETTERS.includes(letter)) return 0.32;
  if ((letter.codePointAt(0) ?? 0) >= WIDE_FROM) return 1;
  return letter === letter.toLowerCase() ? 0.58 : 0.7;
}

/**
 * Scale (at most 1) for one line of sign lettering of `fontSize` and
 * `letterSpacing` that keeps its estimated width within `maxWidth`, so a
 * long persona name shrinks to fit its sign instead of overflowing it.
 */
export function signScale(text: string, fontSize: number, maxWidth: number, letterSpacing = 0): number {
  let estimated = 0;
  for (const letter of text) estimated += fontSize * letterEm(letter) + letterSpacing;
  return estimated > maxWidth ? maxWidth / estimated : 1;
}

/** Painter's depth key: larger values are drawn later (closer). */
export function depthKey(point: TilePoint): number {
  return point.x + point.y + (point.z > RAISED_Z ? RAISED_DEPTH_BONUS : 0);
}

/** Stable sort by `depth`, back to front. */
export function sortByDepth<T extends { readonly depth: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.depth - b.depth);
}

/** Smallest viewBox around a room (floor plus walls) with a margin. */
export function roomViewBox(width: number, depth: number, wallHeight: number, margin: number): ViewBox {
  const corners = [
    tile(0, 0, wallHeight),
    tile(width, 0, wallHeight),
    tile(0, depth, wallHeight),
    tile(0, 0, 0),
    tile(width, 0, 0),
    tile(0, depth, 0),
    tile(width, depth, 0),
  ].map(toScreen);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX - margin,
    y: minY - margin,
    width: Math.max(...xs) - minX + 2 * margin,
    height: Math.max(...ys) - minY + 2 * margin,
  };
}

export function viewBoxAttr(box: ViewBox): string {
  return `${String(box.x)} ${String(box.y)} ${String(box.width)} ${String(box.height)}`;
}
