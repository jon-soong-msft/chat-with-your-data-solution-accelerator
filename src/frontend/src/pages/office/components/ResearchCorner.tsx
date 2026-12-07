/**
 * The research corner by the window: its sign, the wall monitor that
 * shows the web query being typed (with a blinking caret and a spinning
 * globe) and then the results, and the desk with the laptop whose
 * screen lights up while a web search runs.
 */
import { memo } from "react";
import type { JSX } from "react";
import type { MonitorState } from "@/models/office";
import { IsoBox, IsoPolygon, PlaneY } from "./IsoShapes";
import { OFFICE_PRIMARY } from "./OfficeRoom";
import styles from "./OfficeScene.module.css";

/** Approximate width of one monitor character, in local units. */
const CHAR_WIDTH = 2.45;
const QUERY_X = 12;
const QUERY_MAX_WIDTH = 46;
const TRAFFIC_LIGHTS: readonly string[] = ["#e7685a", "#e9b949", "#58b368"];

export interface ResearchCornerProps {
  /** `null` while the research corner is not in use. */
  readonly monitor: MonitorState | null;
}

function ResearchCornerView({ monitor }: ResearchCornerProps): JSX.Element {
  const query = monitor?.query ?? "";
  const caretX = QUERY_X + Math.min(query.length * CHAR_WIDTH, QUERY_MAX_WIDTH) + 0.6;
  const active = monitor !== null;
  return (
    <g aria-hidden="true">
      <PlaneY x={12.75} y={0} z={3.12}>
        <text x={40} y={8} textAnchor="middle" className={styles.signDark}>
          RESEARCH CORNER
        </text>
      </PlaneY>
      <PlaneY x={12.75} y={0} z={2.86}>
        <g
          className={styles.monitor}
          data-testid="research-monitor"
          data-active={active ? "true" : "false"}
          data-results={monitor?.showingResults === true ? "true" : "false"}
        >
          <rect x={0} y={0} width={80} height={52} rx={3} fill="#1b2733" />
          <rect x={3} y={3} width={74} height={44} rx={1.5} className={styles.screen} />
          <rect x={3} y={3} width={74} height={7} fill="#cfe5ea" />
          {TRAFFIC_LIGHTS.map((color, i) => (
            <circle key={color} cx={7 + i * 4} cy={6.5} r={1.3} fill={color} />
          ))}
          <rect x={8} y={14} width={52} height={9} rx={4.5} fill="#ffffff" stroke="#9ccad2" strokeWidth={0.8} />
          <text x={QUERY_X} y={20.4} className={styles.monitorText} data-testid="monitor-query">
            {query}
          </text>
          <rect x={caretX.toFixed(1)} y={15.8} width={0.9} height={5.6} fill={OFFICE_PRIMARY} className={styles.caret} />
          <g className={styles.globe}>
            <circle cx={69} cy={18.5} r={5.6} fill="#bfe8ee" stroke={OFFICE_PRIMARY} strokeWidth={0.9} />
            <ellipse cx={69} cy={18.5} rx={2.4} ry={5.6} fill="none" stroke={OFFICE_PRIMARY} strokeWidth={0.7} />
            <line x1={63.4} y1={18.5} x2={74.6} y2={18.5} stroke={OFFICE_PRIMARY} strokeWidth={0.7} />
          </g>
          <g className={styles.results}>
            {[0, 1, 2].map((i) => (
              <g key={i}>
                <rect x={8} y={28 + i * 6} width={6} height={3.4} rx={1} fill="#9ccad2" />
                <rect x={16} y={28.4 + i * 6} width={44 - i * 9} height={2.6} rx={1.3} fill="#c9dde2" />
              </g>
            ))}
          </g>
        </g>
      </PlaneY>
      <IsoBox x={12.95} y={0.5} width={0.14} depth={0.3} height={0.94} color="#5b6b7a" />
      <IsoBox x={14.95} y={0.5} width={0.14} depth={0.3} height={0.94} color="#5b6b7a" />
      <IsoBox
        x={12.8}
        y={0.15}
        z={0.94}
        width={2.4}
        depth={1.0}
        height={0.07}
        top="#ddbf97"
        left="#f4f7f8"
        right="#d8e2e6"
        stroke="#b7a07f"
      />
      <IsoBox x={13.65} y={0.5} z={1.01} width={0.72} depth={0.42} height={0.03} color="#c9d3da" />
      <IsoPolygon
        className={styles.laptopScreen}
        data-on={active ? "true" : "false"}
        data-testid="laptop-screen"
        stroke="#2b3640"
        strokeWidth={0.8}
        corners={[
          { x: 13.65, y: 0.5, z: 1.04 },
          { x: 14.37, y: 0.5, z: 1.04 },
          { x: 14.37, y: 0.4, z: 1.46 },
          { x: 13.65, y: 0.4, z: 1.46 },
        ]}
      />
    </g>
  );
}

function sameMonitor(prev: ResearchCornerProps, next: ResearchCornerProps): boolean {
  const a = prev.monitor;
  const b = next.monitor;
  if (a === null || b === null) return a === b;
  return a.query === b.query && a.showingResults === b.showingResults;
}

export const ResearchCorner = memo(ResearchCornerView, sameMonitor);
