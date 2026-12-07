/**
 * Free-standing office furniture, drawn in depth order with the
 * characters: chairs, the assistant's desk (lamp, in/out trays, the
 * books it brought back and the draft it is writing, with its numbered
 * source tabs), the filing cabinet, waste bin, the circuit tree plant
 * whose nodes light up in sequence when clicked, the colleagues' pod
 * desks with their department props, the reception counter with the
 * persona's logo and welcome sign, the lounge sofa, a side table and
 * plants.
 */
import { memo, useEffect, useState } from "react";
import type { JSX } from "react";
import { EasterEgg, EmployeeId } from "@/models/office";
import type { DeskState } from "@/models/office";
import { shadeColor, toScreen } from "@/pages/office/iso";
import { POD_DEPTH, POD_WIDTH, SHELVES, STATIONS } from "@/pages/office/officeLayout";
import type { PodSpec } from "@/pages/office/officeLayout";
import { MAX_PAPER_LINES, MAX_PINNED_SOURCES } from "@/pages/office/officeDirector";
import { rosterEntry } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";
import { IsoBox, IsoCylinder, IsoPolygon, PlaneY, PlaneZ, SignText, Star8 } from "./IsoShapes";
import {
  OFFICE_ACCENT,
  OFFICE_ACCENT_DARK,
  OFFICE_PRIMARY,
  OFFICE_PRIMARY_DARK,
  OFFICE_PRIMARY_DEEP,
  OFFICE_PRIMARY_LIGHT,
  OFFICE_PRIMARY_MID,
} from "./OfficeRoom";
import styles from "./OfficeScene.module.css";
import { cx } from "./cx";

const TAB_COLORS: readonly string[] = ["#e7685a", "#e9b949", "#3e9f52", "#3e7bd6", "#7b2d3b", OFFICE_PRIMARY_LIGHT];
const TREE_LIT_MS = 2600;
const TREE_NODE_DELAY_MS = 90;
/** The brass of the legal scales. */
const BRASS = "#d9ae45";
const BRASS_DARK = "#a7822a";
const POD_LABEL_SIZE = 7;
const POD_LABEL_SPACING = 1;
const RECEPTION_SIGN_WIDTH = 96;
/** Left edge of the reception sign's lettering, right of the logo. */
const RECEPTION_TEXT_X = 31;
const RECEPTION_TITLE_SIZE = 8.4;
const RECEPTION_SUBTITLE_SIZE = 5.4;

export interface ChairProps {
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

export function Chair({ x, y, color }: ChairProps): JSX.Element {
  const base = toScreen({ x, y: y + 0.02, z: 0.05 });
  const post = toScreen({ x, y: y + 0.02, z: 0.4 });
  return (
    <g aria-hidden="true">
      <ellipse cx={base.x} cy={base.y} rx={9} ry={4.5} fill="none" stroke="#4b5a66" strokeWidth={1.6} />
      <line x1={base.x} y1={base.y} x2={post.x} y2={post.y} stroke="#4b5a66" strokeWidth={2.2} />
      <IsoBox x={x - 0.28} y={y - 0.36} z={0.42} width={0.56} depth={0.12} height={0.66} color={color} />
      <IsoBox x={x - 0.28} y={y - 0.24} z={0.4} width={0.56} depth={0.5} height={0.08} color={shadeColor(color, 0.1)} />
    </g>
  );
}

export interface AssistantDeskProps {
  readonly desk: DeskState;
  /** Show the draft sheet on the desk. */
  readonly paperOn: boolean;
}

function AssistantDeskView({ desk, paperOn }: AssistantDeskProps): JSX.Element {
  const lampFoot = toScreen({ x: 3.22, y: 3.78, z: 0.77 });
  const lampTop = toScreen({ x: 3.22, y: 3.78, z: 1.28 });
  const books = desk.books.slice(0, MAX_PINNED_SOURCES);
  return (
    <g aria-hidden="true" data-testid="assistant-desk">
      <IsoBox
        x={3.0}
        y={3.6}
        width={2.6}
        depth={1.0}
        height={0.74}
        top="#d9b68c"
        left={OFFICE_PRIMARY}
        right={OFFICE_PRIMARY_DARK}
        stroke={OFFICE_PRIMARY_DEEP}
      />
      <PlaneY x={3.0} y={4.6} z={0.74}>
        <rect x={0} y={3.5} width={83.2} height={1.6} fill={OFFICE_ACCENT} />
        <Star8 cx={41.6} cy={16.5} radius={6.5} fill={OFFICE_ACCENT} opacity={0.95} />
      </PlaneY>
      <IsoCylinder x={3.22} y={3.78} z={0.74} radius={0.09} height={0.03} color="#2b3640" />
      <line x1={lampFoot.x} y1={lampFoot.y} x2={lampTop.x} y2={lampTop.y} stroke="#2b3640" strokeWidth={1.4} />
      <path
        d={`M${String(lampTop.x - 7)},${String(lampTop.y + 4)} L${String(lampTop.x - 3)},${String(lampTop.y - 3)} L${String(lampTop.x + 3)},${String(lampTop.y - 3)} L${String(lampTop.x + 7)},${String(lampTop.y + 4)} Z`}
        fill={OFFICE_ACCENT}
        stroke={OFFICE_ACCENT_DARK}
        strokeWidth={0.6}
      />
      <IsoBox x={4.88} y={3.66} z={0.74} width={0.6} depth={0.42} height={0.09} color="#bfd7db" />
      <IsoBox x={4.88} y={4.12} z={0.74} width={0.6} depth={0.42} height={0.09} color="#e8c25a" />
      <g data-testid="desk-books" data-count={books.length}>
        {books.map((shelf, i) => {
          const color = SHELVES[shelf].bookColor;
          return (
            <IsoBox
              key={`${shelf}-${String(i)}`}
              x={3.46 + (i % 2) * 0.03}
              y={3.84}
              z={0.74 + i * 0.075}
              width={0.42}
              depth={0.52}
              height={0.07}
              top={shadeColor(color, 0.12)}
              left="#f3ead7"
              right={shadeColor(color, -0.2)}
              stroke={shadeColor(color, -0.45)}
            />
          );
        })}
      </g>
      <PlaneZ x={3.98} y={3.74} z={0.745}>
        <g className={styles.deskPaper} data-testid="desk-paper" data-on={paperOn ? "true" : "false"}>
          <rect x={0} y={0} width={19} height={23} fill="#ffffff" stroke="#c9d3d8" strokeWidth={0.5} />
          {Array.from({ length: MAX_PAPER_LINES }, (_, i) => (
            <rect
              key={i}
              className={styles.paperLine}
              data-on={i < desk.paperLines ? "true" : "false"}
              x={3}
              y={4 + i * 2.6}
              width={13 - (i % 3) * 2.5}
              height={1}
              fill="#7fa9b0"
            />
          ))}
          {TAB_COLORS.map((color, i) => (
            <rect
              key={i}
              className={styles.paperTab}
              data-on={i < desk.pinnedSources ? "true" : "false"}
              x={18}
              y={2.5 + i * 3.3}
              width={4}
              height={2.2}
              fill={color}
            />
          ))}
        </g>
      </PlaneZ>
      <IsoCylinder x={3.3} y={4.36} z={0.74} radius={0.065} height={0.11} color="#ffffff" top="#c98e5a" />
    </g>
  );
}

function sameDesk(prev: AssistantDeskProps, next: AssistantDeskProps): boolean {
  return (
    prev.paperOn === next.paperOn &&
    prev.desk.books === next.desk.books &&
    prev.desk.paperLines === next.desk.paperLines &&
    prev.desk.pinnedSources === next.desk.pinnedSources
  );
}

export const AssistantDesk = memo(AssistantDeskView, sameDesk);

export function FilingCabinet(): JSX.Element {
  return (
    <g aria-hidden="true">
      <IsoBox x={6.1} y={3.2} width={0.6} depth={0.6} height={1.15} color="#a9c1c7" />
      <PlaneY x={6.1} y={3.8} z={1.15}>
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x={2} y={2 + i * 14.5} width={15.2} height={12.5} rx={1} fill="none" stroke="#7e989f" strokeWidth={0.8} />
            <rect x={7} y={7 + i * 14.5} width={5} height={1.4} rx={0.7} fill="#5b6b7a" />
          </g>
        ))}
      </PlaneY>
    </g>
  );
}

export function WasteBin(): JSX.Element {
  return (
    <g aria-hidden="true">
      <IsoCylinder x={2.75} y={4.45} radius={0.16} height={0.42} color="#9fb8bf" top="#5e7880" />
    </g>
  );
}

/** Branch start (relative to the trunk top) and node position. */
const TREE_BRANCHES: readonly (readonly [number, number, number, number])[] = [
  [-1, -12, -12, -20],
  [1, -16, 12, -24],
  [-1, -22, -14, -32],
  [1, -26, 13, -36],
  [0, -32, -9, -44],
  [0, -34, 9, -46],
  [0, -44, 0, -55],
];

export interface CircuitTreeProps {
  readonly onEasterEgg: (egg: EasterEgg) => void;
}

function CircuitTreeView({ onEasterEgg }: CircuitTreeProps): JSX.Element {
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!lit) return undefined;
    const timer = window.setTimeout(() => {
      setLit(false);
    }, TREE_LIT_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [lit]);
  const top = toScreen({ x: 7.65, y: 0.75, z: 0.4 });
  return (
    <g
      aria-hidden="true"
      className={cx(styles.tree, styles.clickable)}
      data-testid="circuit-tree"
      data-lit={lit ? "true" : "false"}
      onClick={() => {
        setLit(true);
        onEasterEgg(EasterEgg.CircuitTree);
      }}
    >
      <IsoCylinder x={7.65} y={0.75} radius={0.2} height={0.4} color={OFFICE_PRIMARY} />
      <path
        d={`M${String(top.x)},${String(top.y)} C${String(top.x - 1)},${String(top.y - 14)} ${String(top.x + 1)},${String(top.y - 26)} ${String(top.x)},${String(top.y - 46)}`}
        stroke={OFFICE_PRIMARY_DARK}
        strokeWidth={3.4}
        fill="none"
        strokeLinecap="round"
      />
      {TREE_BRANCHES.map(([x0, y0, x1, y1], i) => (
        <g key={`${String(x1)}-${String(y1)}`}>
          <path
            d={`M${String(top.x + x0)},${String(top.y + y0)} Q${String(top.x + x1 * 0.4)},${String(top.y + y1 + 2)} ${String(top.x + x1)},${String(top.y + y1)}`}
            stroke={OFFICE_PRIMARY_DARK}
            strokeWidth={1.6}
            fill="none"
          />
          <circle
            className={styles.treeNode}
            cx={top.x + x1}
            cy={top.y + y1}
            r={3.1}
            style={{ transitionDelay: lit ? `${String(i * TREE_NODE_DELAY_MS)}ms` : "0ms" }}
          />
        </g>
      ))}
    </g>
  );
}

export const CircuitTree = memo(CircuitTreeView);

function PodProps({ pod }: { readonly pod: PodSpec }): JSX.Element | null {
  const { x0, y0 } = pod;
  switch (pod.employee) {
    case EmployeeId.HumanResources: {
      const leaves = toScreen({ x: x0 + 0.35, y: y0 + 0.35, z: 0.9 });
      return (
        <g>
          <IsoCylinder x={x0 + 0.35} y={y0 + 0.35} z={0.74} radius={0.11} height={0.16} color="#ffffff" />
          {[
            [-5, -4],
            [4, -5],
            [0, -9],
            [-3, -11],
            [4, -11],
          ].map(([dx = 0, dy = 0]) => (
            <circle
              key={`${String(dx)}-${String(dy)}`}
              cx={leaves.x + dx}
              cy={leaves.y + dy}
              r={3.4}
              fill="#4bb063"
              stroke="#2e7a3e"
              strokeWidth={0.5}
            />
          ))}
          <PlaneZ x={x0 + 1.75} y={y0 + 0.15} z={0.75}>
            <rect x={0} y={0} width={12} height={16} rx={1} fill="#c49a6c" />
            <rect x={1.5} y={2.5} width={9} height={12} fill="#ffffff" />
          </PlaneZ>
        </g>
      );
    }
    case EmployeeId.Operations:
      return (
        <g>
          {["#3e7bd6", "#e9b949", "#e7685a"].map((color, i) => (
            <IsoBox key={color} x={x0 + 0.2} y={y0 + 0.18} z={0.74 + i * 0.06} width={0.55} depth={0.42} height={0.055} color={color} />
          ))}
          <IsoCylinder x={x0 + 2.0} y={y0 + 0.42} z={0.74} radius={0.07} height={0.15} color="#7b2d3b" />
        </g>
      );
    case EmployeeId.ContractLegal: {
      const s = toScreen({ x: x0 + 2.0, y: y0 + 0.4, z: 0.74 });
      return (
        <g>
          <IsoBox x={x0 + 0.2} y={y0 + 0.2} z={0.74} width={0.5} depth={0.4} height={0.1} color="#f3ead7" top="#fffdf6" />
          <line x1={s.x} y1={s.y} x2={s.x} y2={s.y - 16} stroke={BRASS} strokeWidth={1.4} />
          <line x1={s.x - 8} y1={s.y - 14} x2={s.x + 8} y2={s.y - 14} stroke={BRASS} strokeWidth={1.2} />
          <path
            d={`M${String(s.x - 11)},${String(s.y - 7)} L${String(s.x - 8)},${String(s.y - 14)} L${String(s.x - 5)},${String(s.y - 7)} Z M${String(s.x + 5)},${String(s.y - 7)} L${String(s.x + 8)},${String(s.y - 14)} L${String(s.x + 11)},${String(s.y - 7)} Z`}
            fill="#f2d27a"
            stroke={BRASS_DARK}
            strokeWidth={0.5}
          />
          <ellipse cx={s.x} cy={s.y} rx={5} ry={2} fill={BRASS_DARK} />
        </g>
      );
    }
    case EmployeeId.ComplianceRisk: {
      const s = toScreen({ x: x0 + 2.0, y: y0 + 0.4, z: 0.74 });
      return (
        <g>
          <PlaneZ x={x0 + 0.2} y={y0 + 0.15} z={0.75}>
            <rect x={0} y={0} width={13} height={17} rx={1} fill="#ffffff" stroke="#c9d3d8" strokeWidth={0.5} />
            {[0, 1, 2].map((i) => (
              <path key={i} d={`M2,${String(4 + i * 4.5)} l1.5,1.5 l3,-3`} stroke="#3e9f52" strokeWidth={1} fill="none" />
            ))}
          </PlaneZ>
          <path
            d={`M${String(s.x)},${String(s.y - 18)} L${String(s.x + 7)},${String(s.y - 15)} L${String(s.x + 6)},${String(s.y - 6)} Q${String(s.x)},${String(s.y - 1)} ${String(s.x)},${String(s.y - 1)} Q${String(s.x)},${String(s.y - 1)} ${String(s.x - 6)},${String(s.y - 6)} L${String(s.x - 7)},${String(s.y - 15)} Z`}
            fill="#e2a21b"
            stroke="#a8720c"
            strokeWidth={0.7}
          />
          <path
            d={`M${String(s.x - 3)},${String(s.y - 10)} l2.4,2.4 l4,-4.4`}
            stroke="#ffffff"
            strokeWidth={1.4}
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );
    }
    default:
      return null;
  }
}

export interface PodDeskProps {
  readonly pod: PodSpec;
}

export function PodDesk({ pod }: PodDeskProps): JSX.Element {
  const seat = STATIONS[rosterEntry(pod.employee).home].at;
  const dot = toScreen({ x: seat.x, y: pod.y0 + 0.48, z: 0.97 });
  return (
    <g aria-hidden="true" data-pod={pod.employee}>
      <IsoBox
        x={pod.x0}
        y={pod.y0}
        width={POD_WIDTH}
        depth={POD_DEPTH}
        height={0.74}
        top="#e2cba8"
        left="#f2f6f7"
        right="#d3dee2"
        stroke="#afc0c6"
      />
      <PlaneY x={pod.x0} y={pod.y0 + POD_DEPTH} z={0.74}>
        <rect x={0} y={0} width={POD_WIDTH * 32} height={4} fill={pod.color} />
        {pod.label !== "" && (
          <SignText
            x={(POD_WIDTH * 32) / 2}
            y={16}
            textAnchor="middle"
            className={styles.podText}
            fill={pod.color}
            text={pod.label}
            fontSize={POD_LABEL_SIZE}
            letterSpacing={POD_LABEL_SPACING}
            maxWidth={POD_WIDTH * 32 - 6}
          />
        )}
      </PlaneY>
      <IsoBox x={seat.x - 0.3} y={pod.y0 + 0.06} z={0.74} width={0.6} depth={0.36} height={0.025} color="#c9d3da" />
      <IsoPolygon
        fill="#c4cdd3"
        stroke="#8d9ba5"
        strokeWidth={0.7}
        corners={[
          { x: seat.x - 0.3, y: pod.y0 + 0.42, z: 0.76 },
          { x: seat.x + 0.3, y: pod.y0 + 0.42, z: 0.76 },
          { x: seat.x + 0.3, y: pod.y0 + 0.52, z: 1.16 },
          { x: seat.x - 0.3, y: pod.y0 + 0.52, z: 1.16 },
        ]}
      />
      <circle cx={dot.x} cy={dot.y} r={2} fill={pod.color} opacity={0.85} />
      <PodProps pod={pod} />
    </g>
  );
}

export function Reception(): JSX.Element {
  const bell = toScreen({ x: 2.05, y: 10.15, z: 1.05 });
  const textWidth = RECEPTION_SIGN_WIDTH - RECEPTION_TEXT_X - 3;
  return (
    <g aria-hidden="true">
      <IsoBox x={1.4} y={9.8} width={3.0} depth={0.7} height={1.05} top="#d9b68c" left="#f4f7f8" right="#d8e2e6" stroke="#afc0c6" />
      <PlaneY x={1.4} y={10.5} z={1.05}>
        <rect x={0} y={32} width={RECEPTION_SIGN_WIDTH} height={5} fill={OFFICE_PRIMARY} />
        <image href={PERSONA.branding.logo} x={6} y={6} width={20} height={20} data-testid="reception-logo" />
        <g data-testid="reception-sign">
          <SignText
            x={RECEPTION_TEXT_X}
            y={15.5}
            className={styles.receptionText}
            text={PERSONA.office.receptionTitle}
            fontSize={RECEPTION_TITLE_SIZE}
            maxWidth={textWidth}
          />
          <SignText
            x={RECEPTION_TEXT_X}
            y={23.5}
            className={styles.receptionSub}
            text={PERSONA.office.receptionSubtitle}
            fontSize={RECEPTION_SUBTITLE_SIZE}
            maxWidth={textWidth}
          />
        </g>
      </PlaneY>
      <ellipse cx={bell.x} cy={bell.y} rx={5} ry={2.2} fill={OFFICE_ACCENT_DARK} />
      <path d={`M${String(bell.x - 4)},${String(bell.y)} A4,4 0 0 1 ${String(bell.x + 4)},${String(bell.y)} Z`} fill={OFFICE_ACCENT} />
    </g>
  );
}

export function ReceptionReturn(): JSX.Element {
  return (
    <g aria-hidden="true">
      <IsoBox x={4.4} y={8.6} width={0.6} depth={1.9} height={1.05} top="#d9b68c" left="#e8eef1" right="#d3dee2" stroke="#afc0c6" />
    </g>
  );
}

export function Sofa(): JSX.Element {
  return (
    <g aria-hidden="true" data-testid="sofa">
      <IsoBox x={12.0} y={10.95} width={0.2} depth={0.95} height={0.62} color={OFFICE_PRIMARY} />
      <IsoBox x={12.2} y={10.95} width={2.8} depth={0.22} height={0.98} color={OFFICE_PRIMARY} />
      <IsoBox x={12.2} y={11.17} width={2.8} depth={0.73} height={0.38} color={OFFICE_PRIMARY_MID} />
      {[0, 1, 2].map((i) => (
        <IsoBox key={i} x={12.24 + i * 0.92} y={11.2} z={0.38} width={0.88} depth={0.66} height={0.12} color={OFFICE_PRIMARY_LIGHT} />
      ))}
      <IsoBox x={14.25} y={11.22} z={0.5} width={0.42} depth={0.14} height={0.34} color={OFFICE_ACCENT} />
      <IsoBox x={15.0} y={10.95} width={0.2} depth={0.95} height={0.62} color={OFFICE_PRIMARY} />
    </g>
  );
}

export function SideTable(): JSX.Element {
  return (
    <g aria-hidden="true">
      <IsoBox x={15.25} y={11.3} width={0.45} depth={0.45} height={0.5} top="#d9b68c" left="#c49a6c" right="#a9805a" />
      <IsoCylinder x={15.47} y={11.52} z={0.5} radius={0.07} height={0.14} color="#ffffff" top="#c98e5a" />
    </g>
  );
}

export interface PlantProps {
  readonly x: number;
  readonly y: number;
  /** Snake plant in a terracotta pot, or a monstera in a white pot. */
  readonly snake: boolean;
}

const SNAKE_LEAVES: readonly (readonly [number, number])[] = [
  [-7, -34],
  [-3, -44],
  [1, -50],
  [5, -40],
  [9, -30],
];
const MONSTERA_LEAVES: readonly (readonly [number, number, number])[] = [
  [-13, -10, -30],
  [11, -12, 30],
  [-6, -22, -10],
  [7, -22, 12],
  [0, -30, 0],
  [-15, -20, -40],
  [15, -18, 40],
];

export function Plant({ x, y, snake }: PlantProps): JSX.Element {
  const t = toScreen({ x, y, z: 0.42 });
  return (
    <g aria-hidden="true">
      <IsoCylinder x={x} y={y} radius={0.2} height={0.42} color={snake ? "#c8754b" : "#f2f4f5"} />
      {snake
        ? SNAKE_LEAVES.map(([dx, dy], i) => (
            <path
              key={dx}
              d={`M${String(t.x + dx * 0.3)},${String(t.y)} Q${String(t.x + dx)},${String(t.y + dy * 0.5)} ${String(t.x + dx * 0.8)},${String(t.y + dy)} Q${String(t.x + dx * 0.4)},${String(t.y + dy * 0.5)} ${String(t.x + dx * 0.3 + 3)},${String(t.y)} Z`}
              fill={i % 2 === 1 ? "#3e8e4a" : "#4fa35b"}
              stroke="#2e6b37"
              strokeWidth={0.5}
            />
          ))
        : MONSTERA_LEAVES.map(([dx, dy, rotation], i) => (
            <ellipse
              key={`${String(dx)}-${String(dy)}`}
              cx={t.x + dx}
              cy={t.y + dy}
              rx={8}
              ry={4.6}
              transform={`rotate(${String(rotation)} ${String(t.x + dx)} ${String(t.y + dy)})`}
              fill={i % 2 === 1 ? "#3e9f52" : "#4bb063"}
              stroke="#2e7a3e"
              strokeWidth={0.6}
            />
          ))}
    </g>
  );
}
