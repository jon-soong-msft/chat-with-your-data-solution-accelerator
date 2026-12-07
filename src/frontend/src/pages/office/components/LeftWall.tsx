/**
 * The back-left wall: the "Today at the office" notice board (answer,
 * book, web-search and source tallies on pinned cards, plus a row of
 * medals that turn gold as badges are earned), a wall clock showing the
 * real time, the persona's logo above the office's name, and the
 * assistant's "Employee of the Month" frame. The notice board and the
 * frame react when clicked.
 */
import { memo, useEffect, useState } from "react";
import type { JSX } from "react";
import { EasterEgg, OfficeBadge } from "@/models/office";
import type { OfficeStats } from "@/models/office";
import { ASSISTANT_PORTRAIT } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";
import { PlaneX, SignText } from "./IsoShapes";
import { OFFICE_ACCENT, OFFICE_ACCENT_DARK, OFFICE_PRIMARY } from "./OfficeRoom";
import styles from "./OfficeScene.module.css";

const CLOCK_REFRESH_MS = 30000;
const LOGO_CLIP_ID = "office-logo-clip";
const LOGO_SIZE = 44.8;
const WALL_NAME_SIZE = 7.4;
/** Room for the office's name on the wall between the clock and the pantry. */
const WALL_NAME_MAX_WIDTH = 64;
const BADGES: readonly OfficeBadge[] = Object.values(OfficeBadge);

interface BoardCard {
  readonly key: "answers" | "books" | "web" | "sources";
  readonly icon: string;
  readonly label: string;
  readonly paper: string;
  readonly pin: string;
  readonly tilt: number;
}

const CARDS: readonly BoardCard[] = [
  { key: "answers", icon: "💬", label: "ANSWERS", paper: "#ffffff", pin: "#e7685a", tilt: -3 },
  { key: "books", icon: "📚", label: "BOOKS", paper: "#fff4c2", pin: OFFICE_PRIMARY, tilt: 2 },
  { key: "web", icon: "🌐", label: "WEB", paper: "#ddf3f5", pin: "#e9b949", tilt: -2 },
  { key: "sources", icon: "🔖", label: "SOURCES", paper: "#ffe3da", pin: "#3e9f52", tilt: 3 },
];

function WallClock(): JSX.Element {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, CLOCK_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const minutes = now.getMinutes();
  const hours = (now.getHours() % 12) + minutes / 60;
  const ticks = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);
  return (
    <PlaneX x={0} y={4.3} z={2.98}>
      <circle cx={10} cy={10} r={9} fill="#ffffff" stroke={OFFICE_PRIMARY} strokeWidth={1.6} />
      {ticks.map((angle) => (
        <line
          key={angle}
          x1={10 + Math.sin(angle) * 7}
          y1={10 - Math.cos(angle) * 7}
          x2={10 + Math.sin(angle) * 8.2}
          y2={10 - Math.cos(angle) * 8.2}
          stroke="#5b6b7a"
          strokeWidth={0.8}
        />
      ))}
      <line
        data-testid="clock-hour"
        x1={10}
        y1={10}
        x2={10}
        y2={5.4}
        stroke="#203040"
        strokeWidth={1.3}
        strokeLinecap="round"
        transform={`rotate(${(hours * 30).toFixed(1)} 10 10)`}
      />
      <line
        data-testid="clock-minute"
        x1={10}
        y1={10}
        x2={10}
        y2={3.4}
        stroke="#203040"
        strokeWidth={0.9}
        strokeLinecap="round"
        transform={`rotate(${String(minutes * 6)} 10 10)`}
      />
      <circle cx={10} cy={10} r={1} fill={OFFICE_ACCENT} />
    </PlaneX>
  );
}

export interface LeftWallProps {
  readonly stats: OfficeStats;
  readonly onEasterEgg: (egg: EasterEgg) => void;
}

function LeftWallView({ stats, onEasterEgg }: LeftWallProps): JSX.Element {
  return (
    <g aria-hidden="true">
      <g
        className={styles.clickable}
        data-testid="wall-notice-board"
        onClick={() => {
          onEasterEgg(EasterEgg.NoticeBoard);
        }}
      >
        <PlaneX x={0} y={3.3} z={2.52}>
          <rect x={0} y={0} width={80} height={60} rx={2} fill="#9c6b43" />
          <rect x={3} y={3} width={74} height={54} rx={1} fill="#d9ac72" />
          <rect x={3} y={3} width={74} height={9} fill={OFFICE_PRIMARY} />
          <text x={40} y={9.6} textAnchor="middle" className={styles.boardTitle}>
            TODAY AT THE OFFICE
          </text>
          {CARDS.map((card, i) => {
            const x = 6 + i * 17.8;
            return (
              <g key={card.key} transform={`rotate(${String(card.tilt)} ${String(x + 7)} 28)`}>
                <rect x={x} y={15.5} width={15} height={23} rx={1} fill={card.paper} stroke="#c9b79a" strokeWidth={0.4} />
                <circle cx={x + 7.5} cy={16.8} r={1.4} fill={card.pin} />
                <text x={x + 7.5} y={24.6} textAnchor="middle" className={styles.boardIcon}>
                  {card.icon}
                </text>
                <text x={x + 7.5} y={33} textAnchor="middle" className={styles.boardNumber} data-testid={`board-${card.key}`}>
                  {stats[card.key]}
                </text>
                <text x={x + 7.5} y={36.8} textAnchor="middle" className={styles.boardLabel}>
                  {card.label}
                </text>
              </g>
            );
          })}
          {BADGES.map((badge, i) => (
            <circle
              key={badge}
              className={styles.medal}
              data-badge={badge}
              data-on={stats.badges.includes(badge) ? "true" : "false"}
              cx={10 + i * 10}
              cy={47.5}
              r={3.6}
            />
          ))}
        </PlaneX>
      </g>
      <WallClock />
      <PlaneX x={0} y={6.2} z={3.0}>
        <clipPath id={LOGO_CLIP_ID}>
          <rect x={0} y={0} width={LOGO_SIZE} height={LOGO_SIZE} rx={8} />
        </clipPath>
        <rect x={-2.5} y={-2.5} width={LOGO_SIZE + 5} height={LOGO_SIZE + 5} rx={9.5} fill="#ffffff" opacity={0.9} />
        <image
          href={PERSONA.branding.logo}
          x={0}
          y={0}
          width={LOGO_SIZE}
          height={LOGO_SIZE}
          clipPath={`url(#${LOGO_CLIP_ID})`}
          data-testid="office-logo"
        />
        <SignText
          x={LOGO_SIZE / 2}
          y={57}
          textAnchor="middle"
          className={styles.wallName}
          text={PERSONA.office.name}
          fontSize={WALL_NAME_SIZE}
          maxWidth={WALL_NAME_MAX_WIDTH}
          data-testid="office-sign"
        />
      </PlaneX>
      <g
        className={styles.clickable}
        data-testid="employee-of-the-month"
        onClick={() => {
          onEasterEgg(EasterEgg.EmployeeOfTheMonth);
        }}
      >
        <PlaneX x={0} y={11.35} z={2.62}>
          <rect x={0} y={0} width={44.8} height={56} rx={2} fill={OFFICE_ACCENT} stroke={OFFICE_ACCENT_DARK} strokeWidth={0.8} />
          <rect x={3} y={3} width={38.8} height={38.8} fill="#ffffff" />
          <image href={ASSISTANT_PORTRAIT} x={3.5} y={3.5} width={37.8} height={37.8} data-testid="employee-of-the-month-portrait" />
          <rect x={4.5} y={44} width={35.8} height={8.6} rx={1.5} fill={OFFICE_PRIMARY} />
          <text x={22.4} y={49.7} textAnchor="middle" className={styles.eomText}>
            EMPLOYEE OF THE MONTH
          </text>
        </PlaneX>
      </g>
    </g>
  );
}

export const LeftWall = memo(LeftWallView);
