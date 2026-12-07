/**
 * The office window on the back wall: a city skyline of office blocks and
 * towers against a day sky with drifting clouds, or a night sky with
 * stars, a crescent moon and lit city windows (the scene's night attribute
 * picks which shows). Clicking the window flips day and night.
 */
import { memo } from "react";
import type { JSX } from "react";
import { EasterEgg } from "@/models/office";
import { seededRandom } from "@/pages/office/officeRandom";
import { IsoBox, PlaneY } from "./IsoShapes";
import { OFFICE_PRIMARY, SKY_DAY_ID, SKY_NIGHT_ID } from "./OfficeRoom";
import styles from "./OfficeScene.module.css";
import { cx } from "./cx";

const WIDTH = 115.2;
const HEIGHT = 80;
const CLIP_ID = "office-window-clip";

const FAR_BUILDINGS: readonly (readonly [number, number, number])[] = [
  [2, 10, 26],
  [13, 8, 34],
  [22, 12, 22],
  [62, 10, 30],
  [74, 9, 24],
  [96, 14, 28],
  [108, 8, 20],
];
const NEAR_BUILDINGS: readonly (readonly [number, number, number])[] = [
  [0, 9, 14],
  [36, 12, 16],
  [78, 11, 12],
  [102, 13, 18],
];
/** Towers that carry lit windows at night: x, spread, top and bottom. */
const LIT_TOWERS: readonly (readonly [number, number, number, number])[] = [
  [13, 12, 52, 78],
  [27, 8, 60, 78],
  [51, 8, 26, 78],
  [65, 8, 38, 78],
  [87, 12, 42, 78],
  [104, 10, 64, 78],
];

interface Dot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly twinkle: boolean;
}

const STARS: readonly Dot[] = (() => {
  const random = seededRandom(9);
  return Array.from({ length: 26 }, (_, i) => ({
    x: random() * WIDTH,
    y: random() * 34,
    r: 0.4 + random() * 0.6,
    twinkle: i % 4 === 0,
  }));
})();

const CITY_LIGHTS: readonly Dot[] = (() => {
  const random = seededRandom(42);
  return Array.from({ length: 46 }, (_, i) => {
    const [x0, spread, top, bottom] = LIT_TOWERS[i % LIT_TOWERS.length] ?? [0, 0, 0, 0];
    const x = x0 + random() * spread;
    const y = top + random() * (bottom - top);
    return { x, y, r: 0, twinkle: random() < 0.3 };
  });
})();

function Cloud({ x, y }: { readonly x: number; readonly y: number }): JSX.Element {
  return (
    <g transform={`translate(${String(x)} ${String(y)})`} fill="#ffffff" opacity={0.9}>
      <ellipse cx={0} cy={0} rx={9} ry={3.6} />
      <ellipse cx={5} cy={-2.6} rx={5.5} ry={3.6} />
      <ellipse cx={-4} cy={-1.8} rx={4.5} ry={2.8} />
    </g>
  );
}

function Skyline(): JSX.Element {
  return (
    <>
      <g className={styles.silFar}>
        {FAR_BUILDINGS.map(([x, width, height]) => (
          <rect key={x} x={x} y={HEIGHT - height} width={width} height={height} />
        ))}
      </g>
      <g className={styles.silMid}>
        <rect x={12} y={50} width={14} height={30} />
        <rect x={15} y={46} width={8} height={4} />
        <rect x={26} y={58} width={10} height={22} />
        <rect x={50} y={24} width={10} height={56} />
        <rect x={53} y={20} width={4} height={4} />
        <line x1={55} y1={20} x2={55} y2={12} className={styles.silStroke} />
        <path d="M64,80 L64,36 L69,30 L74,36 L74,80 Z" />
        <rect x={86} y={40} width={14} height={40} />
        <rect x={89} y={33} width={8} height={7} />
      </g>
      <g className={styles.silNear}>
        {NEAR_BUILDINGS.map(([x, width, height]) => (
          <rect key={x} x={x} y={HEIGHT - height} width={width} height={height} />
        ))}
      </g>
      <g className={styles.cityLights}>
        {CITY_LIGHTS.map((light) => (
          <rect
            key={`${light.x.toFixed(2)}-${light.y.toFixed(2)}`}
            className={cx(styles.cityLight, light.twinkle && styles.twinkle)}
            x={light.x.toFixed(1)}
            y={light.y.toFixed(1)}
            width={1.3}
            height={1.3}
          />
        ))}
      </g>
    </>
  );
}

export interface OfficeWindowProps {
  readonly onEasterEgg: (egg: EasterEgg) => void;
}

function OfficeWindowView({ onEasterEgg }: OfficeWindowProps): JSX.Element {
  return (
    <g aria-hidden="true">
      <IsoBox x={8.1} y={0} z={0.84} width={3.8} depth={0.2} height={0.07} color="#ffffff" stroke="#c9d9dc" />
      <g
        className={styles.clickable}
        data-testid="office-window"
        onClick={() => {
          onEasterEgg(EasterEgg.Window);
        }}
      >
        <PlaneY x={8.2} y={0} z={2.9}>
          <clipPath id={CLIP_ID}>
            <rect x={0} y={0} width={WIDTH} height={HEIGHT} />
          </clipPath>
          <g clipPath={`url(#${CLIP_ID})`}>
            <g className={styles.skyDay}>
              <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill={`url(#${SKY_DAY_ID})`} />
              <circle cx={99} cy={15} r={6.5} fill="#ffe7a3" />
              <g className={styles.clouds}>
                <Cloud x={18} y={14} />
                <Cloud x={72} y={22} />
                <Cloud x={130} y={11} />
              </g>
            </g>
            <g className={styles.skyNight}>
              <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill={`url(#${SKY_NIGHT_ID})`} />
              {STARS.map((star) => (
                <circle
                  key={`${star.x.toFixed(2)}-${star.y.toFixed(2)}`}
                  className={star.twinkle ? styles.twinkle : undefined}
                  cx={star.x.toFixed(1)}
                  cy={star.y.toFixed(1)}
                  r={star.r.toFixed(2)}
                  fill="#ffffff"
                />
              ))}
              <circle cx={98} cy={14} r={6} fill="#fff3c4" />
              <circle cx={100.6} cy={12.4} r={5.4} fill="#0e2647" />
            </g>
            <Skyline />
          </g>
          <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill="none" stroke="#ffffff" strokeWidth={3.4} />
          <line x1={WIDTH / 2} y1={0} x2={WIDTH / 2} y2={HEIGHT} stroke="#ffffff" strokeWidth={2} />
          <line x1={0} y1={HEIGHT * 0.42} x2={WIDTH} y2={HEIGHT * 0.42} stroke="#ffffff" strokeWidth={1.6} />
          <rect x={-3} y={-6} width={WIDTH + 6} height={6.5} rx={2} fill={OFFICE_PRIMARY} />
        </PlaneY>
      </g>
    </g>
  );
}

export const OfficeWindow = memo(OfficeWindowView);
