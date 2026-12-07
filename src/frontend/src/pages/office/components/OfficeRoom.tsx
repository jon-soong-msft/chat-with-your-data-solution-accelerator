/**
 * The office room itself: the shared SVG definitions (sky and shading
 * gradients, the lamp glow, the star frieze pattern), the plank floor
 * with its rugs and welcome mat, the two walls with baseboards and
 * frieze, and the light layer drawn over everything (sunbeam by day,
 * dimming and lamp glows in the night office). All static, so each
 * renders once. Also holds the persona's office palette shared by the
 * room, its furniture and props.
 */
import { memo } from "react";
import type { JSX } from "react";
import { shadeColor, toScreen } from "@/pages/office/iso";
import { PERSONA } from "@/persona/persona";
import { IsoBox, IsoPolygon, PlaneX, PlaneY, PlaneZ, SignText, Star8 } from "./IsoShapes";
import styles from "./OfficeScene.module.css";

export const SKY_DAY_ID = "office-sky-day";
export const SKY_NIGHT_ID = "office-sky-night";
const AO_Y_ID = "office-ao-y";
const AO_X_ID = "office-ao-x";
const BEAM_ID = "office-beam";
const GLOW_ID = "office-glow";
const FRIEZE_ID = "office-frieze";

/** The persona's office brand colours: wall trims, rugs, signs and furniture. */
export const OFFICE_PRIMARY = PERSONA.office.palette.primary;
export const OFFICE_PRIMARY_DARK = PERSONA.office.palette.primaryDark;
export const OFFICE_PRIMARY_LIGHT = PERSONA.office.palette.primaryLight;
export const OFFICE_ACCENT = PERSONA.office.palette.accent;
/** A step lighter than the primary: rug centres, seats and the pantry counter front. */
export const OFFICE_PRIMARY_MID = shadeColor(OFFICE_PRIMARY, 0.12);
/** Outline of primary-coloured furniture. */
export const OFFICE_PRIMARY_DEEP = shadeColor(OFFICE_PRIMARY_DARK, -0.15);
/** Outline of accent-coloured trims. */
export const OFFICE_ACCENT_DARK = shadeColor(OFFICE_ACCENT, -0.23);

const MAT_WIDTH = 2.6 * 32;
const MAT_TEXT_SIZE = 6.4;
const MAT_TEXT_SPACING = 1;

const PLANK_ROWS = 24;
const PLANK_HEIGHT = 16;
const FLOOR_LENGTH = 512;
const FLOOR_DEPTH = 384;

/** Lamp glows at night: tile x, y, z and radius in SVG units. */
const GLOWS: readonly (readonly [number, number, number, number])[] = [
  [3.22, 3.78, 1.25, 70],
  [14.0, 0.7, 1.3, 64],
  [10.5, 6.0, 1.0, 48],
  [13.5, 6.0, 1.0, 48],
  [10.5, 8.8, 1.0, 48],
  [13.5, 8.8, 1.0, 48],
  [2.9, 10.1, 1.3, 58],
  [0.5, 7.0, 1.6, 52],
  [9.9, 0.4, 1.9, 84],
];

const url = (id: string): string => `url(#${id})`;

function OfficeDefsView(): JSX.Element {
  return (
    <defs>
      <linearGradient id={SKY_DAY_ID} x1={0} y1={0} x2={0} y2={1}>
        <stop offset={0} stopColor="#9ed7e6" />
        <stop offset={1} stopColor="#e8f7fa" />
      </linearGradient>
      <linearGradient id={SKY_NIGHT_ID} x1={0} y1={0} x2={0} y2={1}>
        <stop offset={0} stopColor="#081a33" />
        <stop offset={1} stopColor="#24446f" />
      </linearGradient>
      <linearGradient id={AO_Y_ID} x1={0} y1={0} x2={0} y2={1}>
        <stop offset={0} stopColor="#2b4a4e" stopOpacity={0.28} />
        <stop offset={1} stopColor="#2b4a4e" stopOpacity={0} />
      </linearGradient>
      <linearGradient id={AO_X_ID} x1={0} y1={0} x2={1} y2={0}>
        <stop offset={0} stopColor="#2b4a4e" stopOpacity={0.22} />
        <stop offset={1} stopColor="#2b4a4e" stopOpacity={0} />
      </linearGradient>
      <linearGradient id={BEAM_ID} x1={0} y1={0} x2={0} y2={1}>
        <stop offset={0} stopColor="#ffffff" stopOpacity={0.32} />
        <stop offset={1} stopColor="#ffffff" stopOpacity={0} />
      </linearGradient>
      <radialGradient id={GLOW_ID}>
        <stop offset={0} stopColor="#ffd98a" stopOpacity={0.85} />
        <stop offset={1} stopColor="#ffd98a" stopOpacity={0} />
      </radialGradient>
      <pattern id={FRIEZE_ID} width={14} height={9} patternUnits="userSpaceOnUse">
        <rect width={14} height={9} fill="#d3e8eb" />
        <Star8 cx={7} cy={4.5} radius={3.3} fill="#ffffff" opacity={0.9} />
        <circle cx={0} cy={4.5} r={0.9} fill={OFFICE_PRIMARY_LIGHT} opacity={0.6} />
      </pattern>
    </defs>
  );
}

function Floor(): JSX.Element {
  const rows = Array.from({ length: PLANK_ROWS }, (_, row) => row);
  return (
    <g>
      <IsoBox
        x={0}
        y={0}
        z={-0.34}
        width={16}
        depth={12}
        height={0.34}
        top="#e8d6b8"
        left={OFFICE_PRIMARY}
        right={OFFICE_PRIMARY_DARK}
        stroke={OFFICE_PRIMARY_DEEP}
      />
      <PlaneZ x={0} y={0} z={0}>
        {rows.map((row) => {
          const top = row * PLANK_HEIGHT;
          const joints: number[] = [];
          for (let jx = ((row * 53) % 110) + 20; jx < FLOOR_LENGTH; jx += 110) joints.push(jx);
          return (
            <g key={row}>
              <rect x={0} y={top} width={FLOOR_LENGTH} height={PLANK_HEIGHT} fill={row % 2 === 1 ? "#e4d0af" : "#ead9bc"} />
              <line x1={0} y1={top} x2={FLOOR_LENGTH} y2={top} stroke="#d4bd97" strokeWidth={0.6} />
              {joints.map((jx) => (
                <line key={jx} x1={jx} y1={top} x2={jx} y2={top + PLANK_HEIGHT} stroke="#d4bd97" strokeWidth={0.6} />
              ))}
            </g>
          );
        })}
        <rect x={0} y={0} width={FLOOR_LENGTH} height={20} fill={url(AO_Y_ID)} />
        <rect x={0} y={0} width={20} height={FLOOR_DEPTH} fill={url(AO_X_ID)} />
      </PlaneZ>
    </g>
  );
}

function Rugs(): JSX.Element {
  const rugWidth = 4.4 * 32;
  const rugHeight = 3.7 * 32;
  const podWidth = 6.4 * 32;
  const podHeight = 5.7 * 32;
  return (
    <g>
      <PlaneZ x={2.1} y={2.0} z={0.005}>
        <rect x={0} y={0} width={rugWidth} height={rugHeight} rx={4} fill={OFFICE_PRIMARY} />
        <rect x={5} y={5} width={rugWidth - 10} height={rugHeight - 10} rx={3} fill="none" stroke={OFFICE_ACCENT} strokeWidth={2} />
        <rect x={9} y={9} width={rugWidth - 18} height={rugHeight - 18} rx={2} fill={OFFICE_PRIMARY_MID} />
        <Star8 cx={rugWidth / 2 - 18} cy={rugHeight - 24} radius={13} fill={OFFICE_ACCENT} opacity={0.9} />
        <Star8 cx={rugWidth / 2 - 18} cy={rugHeight - 24} radius={6} fill={OFFICE_PRIMARY_MID} />
      </PlaneZ>
      <PlaneZ x={8.8} y={4.3} z={0.004}>
        <rect x={0} y={0} width={podWidth} height={podHeight} fill="#dcebee" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={`v${String(i)}`} x1={(i + 1) * 16} y1={0} x2={(i + 1) * 16} y2={podHeight} stroke="#c9dee2" strokeWidth={0.8} />
        ))}
        {Array.from({ length: 11 }, (_, j) => (
          <line key={`h${String(j)}`} x1={0} y1={(j + 1) * 16} x2={podWidth} y2={(j + 1) * 16} stroke="#c9dee2" strokeWidth={0.8} />
        ))}
      </PlaneZ>
      <PlaneZ x={0} y={6.2} z={0.004}>
        {Array.from({ length: 8 * 9 }, (_, k) => {
          const i = k % 8;
          const j = Math.floor(k / 8);
          return (
            <rect key={k} x={i * 10.4} y={j * 10.4} width={10.4} height={10.4} fill={(i + j) % 2 === 1 ? "#f4f7f7" : "#cfe7ea"} />
          );
        })}
      </PlaneZ>
      <PlaneZ x={11.4} y={10.2} z={0.004}>
        <rect x={0} y={0} width={4.4 * 32} height={1.7 * 32} rx={6} fill="#efe3cc" stroke="#dcc9a6" strokeWidth={2} />
      </PlaneZ>
      <PlaneZ x={1.7} y={10.75} z={0.004}>
        <rect x={0} y={0} width={MAT_WIDTH} height={0.85 * 32} rx={3} fill={OFFICE_PRIMARY_DARK} />
        <SignText
          x={MAT_WIDTH / 2}
          y={17}
          textAnchor="middle"
          className={styles.matText}
          text={PERSONA.office.receptionTitle.toUpperCase()}
          fontSize={MAT_TEXT_SIZE}
          letterSpacing={MAT_TEXT_SPACING}
          maxWidth={MAT_WIDTH - 8}
          data-testid="welcome-mat"
        />
      </PlaneZ>
    </g>
  );
}

function Walls(): JSX.Element {
  return (
    <g>
      <IsoBox x={-0.22} y={0} width={0.22} depth={12} height={3.4} right="#e2eff1" left="#cfe3e6" top="#bcd6da" stroke="#afc8cc" />
      <IsoBox x={-0.22} y={-0.22} width={16.22} depth={0.22} height={3.4} left="#eef7f8" right="#cfe3e6" top="#bcd6da" stroke="#afc8cc" />
      <PlaneY x={0} y={0} z={0.125}>
        <rect x={0} y={0} width={FLOOR_LENGTH} height={5} fill={OFFICE_PRIMARY} />
      </PlaneY>
      <PlaneX x={0} y={12} z={0.125}>
        <rect x={0} y={0} width={FLOOR_DEPTH} height={5} fill={OFFICE_PRIMARY_DARK} />
      </PlaneX>
      <PlaneY x={0} y={0} z={3.34}>
        <rect x={0} y={0} width={FLOOR_LENGTH} height={9} fill={url(FRIEZE_ID)} />
      </PlaneY>
      <PlaneX x={0} y={12} z={3.34}>
        <rect x={0} y={0} width={FLOOR_DEPTH} height={9} fill={url(FRIEZE_ID)} />
      </PlaneX>
    </g>
  );
}

function OfficeShellView(): JSX.Element {
  return (
    <g aria-hidden="true" data-testid="office-shell">
      <Floor />
      <Rugs />
      <Walls />
    </g>
  );
}

function OfficeLightView(): JSX.Element {
  return (
    <g className={styles.fx} aria-hidden="true">
      <IsoPolygon
        className={styles.sunbeam}
        fill={url(BEAM_ID)}
        corners={[
          { x: 8.2, y: 0.05, z: 0 },
          { x: 11.8, y: 0.05, z: 0 },
          { x: 14.6, y: 3.6, z: 0 },
          { x: 11.0, y: 3.6, z: 0 },
        ]}
      />
      <rect className={styles.nightShade} x={-700} y={-500} width={2000} height={1400} />
      <g className={styles.glows}>
        {GLOWS.map(([x, y, z, r]) => {
          const center = toScreen({ x, y, z });
          return <circle key={`${String(x)}-${String(y)}`} cx={center.x} cy={center.y} r={r} fill={url(GLOW_ID)} />;
        })}
      </g>
    </g>
  );
}

export const OfficeDefs = memo(OfficeDefsView);
export const OfficeShell = memo(OfficeShellView);
export const OfficeLight = memo(OfficeLightView);
