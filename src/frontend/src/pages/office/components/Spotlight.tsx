/**
 * Stage lighting for the assistant at work: while it handles a chat turn
 * the office dims around it and a warm spotlight follows it wherever it
 * goes (a beam from above and a pool of light at its feet), so its
 * activity stands out. The layer fades in and out with the turn and
 * never takes clicks.
 */
import type { JSX } from "react";
import type { ActorState } from "@/models/office";
import { toScreen } from "@/pages/office/iso";
import { ROBOT_HEAD_HEIGHT, SEATED_HEAD_DROP } from "@/pages/office/officeAnchors";
import styles from "./OfficeScene.module.css";

const SHADE_ID = "office-spot-shade";
const BEAM_ID = "office-spot-beam";
const POOL_ID = "office-spot-pool";

/** Radius of the lit area around the assistant, in SVG units. */
const SPOT_RADIUS = 150;
/** The lit area is squashed to follow the floor's perspective. */
const SPOT_SQUASH = 0.82;
/** Fraction of the radius that stays fully lit before the shade begins. */
const SPOT_CORE = 0.42;
/** Darkness of the office outside the spotlight. */
const SHADE_OPACITY = 0.7;
const SHADE_COLOR = "#06101f";
const LIGHT_COLOR = "#fff1c9";
/** How far above the floor the beam starts. */
const BEAM_RISE = 330;
const BEAM_TOP_HALF_WIDTH = 16;
const POOL_RX = 58;
const POOL_RY = 25;
/** Glow around the body that keeps the character bright in the night office. */
const HALO_RX = 60;
const HALO_RY = 66;
/** Covers the whole stage around the scene frame, not just the room. */
const SHADE_BOX = { x: -2400, y: -1600, width: 5000, height: 3600 } as const;

const fmt = (n: number): string => n.toFixed(2);
const url = (id: string): string => `url(#${id})`;

export interface SpotlightProps {
  /** The character the spotlight follows. */
  readonly target: ActorState;
  /** Dim the office and light the target. */
  readonly on: boolean;
}

export function Spotlight({ target, on }: SpotlightProps): JSX.Element {
  const body = toScreen(target.at);
  const floor = toScreen({ ...target.at, z: 0 });
  const cx = body.x;
  const cy = body.y - ROBOT_HEAD_HEIGHT / 2 + (target.seated ? SEATED_HEAD_DROP : 0);
  const beamTop = floor.y - BEAM_RISE;
  const beam = [
    `${fmt(floor.x - BEAM_TOP_HALF_WIDTH)},${fmt(beamTop)}`,
    `${fmt(floor.x + BEAM_TOP_HALF_WIDTH)},${fmt(beamTop)}`,
    `${fmt(floor.x + POOL_RX)},${fmt(floor.y)}`,
    `${fmt(floor.x - POOL_RX)},${fmt(floor.y)}`,
  ].join(" ");
  return (
    <g className={styles.spotlight} aria-hidden="true" data-testid="office-spotlight" data-on={on ? "true" : "false"}>
      <defs>
        <radialGradient
          id={SHADE_ID}
          gradientUnits="userSpaceOnUse"
          cx={0}
          cy={0}
          r={SPOT_RADIUS}
          gradientTransform={`translate(${fmt(cx)} ${fmt(cy)}) scale(1 ${String(SPOT_SQUASH)})`}
        >
          <stop offset={0} stopColor={SHADE_COLOR} stopOpacity={0} />
          <stop offset={SPOT_CORE} stopColor={SHADE_COLOR} stopOpacity={0} />
          <stop offset={1} stopColor={SHADE_COLOR} stopOpacity={SHADE_OPACITY} />
        </radialGradient>
        <linearGradient id={BEAM_ID} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0} stopColor={LIGHT_COLOR} stopOpacity={0.05} />
          <stop offset={1} stopColor={LIGHT_COLOR} stopOpacity={0.32} />
        </linearGradient>
        <radialGradient id={POOL_ID}>
          <stop offset={0} stopColor={LIGHT_COLOR} stopOpacity={0.65} />
          <stop offset={1} stopColor={LIGHT_COLOR} stopOpacity={0} />
        </radialGradient>
      </defs>
      <rect
        className={styles.spotShade}
        x={SHADE_BOX.x}
        y={SHADE_BOX.y}
        width={SHADE_BOX.width}
        height={SHADE_BOX.height}
        fill={url(SHADE_ID)}
      />
      <g className={styles.spotLights}>
        <polygon points={beam} fill={url(BEAM_ID)} />
        <ellipse cx={floor.x} cy={floor.y} rx={POOL_RX} ry={POOL_RY} fill={url(POOL_ID)} data-testid="spotlight-pool" />
        <ellipse className={styles.spotHalo} cx={cx} cy={cy} rx={HALO_RX} ry={HALO_RY} fill={url(POOL_ID)} />
      </g>
    </g>
  );
}
