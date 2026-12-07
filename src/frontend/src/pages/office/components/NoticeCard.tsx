/**
 * "Today at the office" card in the corner of the office stage: the
 * day's answers, books consulted, web searches and sources pinned, plus
 * the badge shelf (earned badges in colour, the rest greyed out, each
 * with its name and how to earn it). Pulses when `flash` changes, so a
 * click on the wall notice board points here.
 */
import type { JSX } from "react";
import { OfficeBadge } from "@/models/office";
import type { OfficeStats } from "@/models/office";
import { BADGE_INFO } from "@/pages/office/officeStats";
import styles from "./NoticeCard.module.css";

const BADGES: readonly OfficeBadge[] = Object.values(OfficeBadge);

interface Tally {
  readonly key: "answers" | "books" | "web" | "sources";
  readonly icon: string;
  readonly label: string;
}

const TALLIES: readonly Tally[] = [
  { key: "answers", icon: "💬", label: "answers" },
  { key: "books", icon: "📚", label: "books consulted" },
  { key: "web", icon: "🌐", label: "web searches" },
  { key: "sources", icon: "🔖", label: "sources pinned" },
];

export interface NoticeCardProps {
  readonly stats: OfficeStats;
  /** Changes each time the card should pulse. */
  readonly flash: number;
}

export function NoticeCard({ stats, flash }: NoticeCardProps): JSX.Element {
  return (
    <section className={styles.card} aria-label="Today at the office" data-testid="notice-card">
      {flash > 0 && <span key={flash} className={styles.flash} aria-hidden="true" data-testid="notice-flash" />}
      <h3 className={styles.title}>📌 Today at the office</h3>
      <ul className={styles.tallies}>
        {TALLIES.map((tally) => (
          <li key={tally.key} title={tally.label}>
            <span aria-hidden="true">{tally.icon}</span>
            <b>{stats[tally.key]}</b>
            <span className={styles.srOnly}>{tally.label}</span>
          </li>
        ))}
      </ul>
      <ul className={styles.badges} aria-label="Office badges">
        {BADGES.map((badge) => {
          const info = BADGE_INFO[badge];
          const earned = stats.badges.includes(badge);
          const label = `${info.name}: ${info.description} (${earned ? "earned" : "not earned yet"})`;
          return (
            <li
              key={badge}
              className={styles.badge}
              data-earned={earned ? "true" : "false"}
              title={label}
              aria-label={label}
            >
              <span aria-hidden="true">{info.icon}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
