/**
 * SVG drawing of the office cat: a cream cat with a collar in the
 * office's primary colour and an accent-coloured tag, a swaying tail and
 * "Zz" that float up while it naps. Drawn around its paws at the origin,
 * facing front-left in its own frame; `Character` mirrors it and its
 * pose attribute decides whether it naps, sits or walks (see
 * `Cast.module.css`).
 */
import type { JSX } from "react";
import { OFFICE_ACCENT, OFFICE_ACCENT_DARK, OFFICE_PRIMARY } from "./OfficeRoom";
import styles from "./Cast.module.css";
import { cx } from "./cx";

const CAT_SCALE = 0.95;
const FUR = "#fff7ea";
const FUR_LINE = "#d9c6a5";

export function CatAvatar(): JSX.Element {
  return (
    <g className={styles.cat} transform={`scale(${String(CAT_SCALE)})`} data-avatar="cat">
      <ellipse className={styles.shadow} cx={0} cy={0} rx={12} ry={4.2} />
      <ellipse className={styles.focusRing} cx={0} cy={0} rx={16} ry={6.5} />
      <g className={styles.rig}>
        <path
          className={styles.tail}
          d="M8,-6 C17,-7 18,-17 12.5,-21"
          stroke="#f1dfc2"
          strokeWidth={3.4}
          fill="none"
          strokeLinecap="round"
        />
        <g className={styles.catBody}>
          <ellipse cx={2} cy={-8.5} rx={10.5} ry={8.2} fill={FUR} stroke={FUR_LINE} strokeWidth={0.8} />
          <ellipse cx={5} cy={-9} rx={4.5} ry={3.2} fill="#f6d9b0" opacity={0.8} />
        </g>
        <ellipse
          className={cx(styles.catLeg, styles.pawL)}
          cx={-3.4}
          cy={-1.6}
          rx={2.4}
          ry={2}
          fill={FUR}
          stroke={FUR_LINE}
          strokeWidth={0.7}
        />
        <ellipse
          className={cx(styles.catLeg, styles.pawR)}
          cx={3}
          cy={-1.6}
          rx={2.4}
          ry={2}
          fill={FUR}
          stroke={FUR_LINE}
          strokeWidth={0.7}
        />
        <g className={styles.catHead}>
          <path
            d="M-11.6,-22 L-10,-30.8 L-5.4,-25.6 Z M-2.4,-25.6 L2.4,-30.8 L3.6,-22 Z"
            fill={FUR}
            stroke={FUR_LINE}
            strokeWidth={0.8}
            strokeLinejoin="round"
          />
          <path d="M-10.4,-23.6 L-9.6,-28.6 L-7,-25.6 Z M-0.6,-25.6 L1.8,-28.6 L2.4,-23.6 Z" fill="#f6b9a0" />
          <ellipse cx={-4} cy={-19} rx={9.2} ry={8} fill={FUR} stroke={FUR_LINE} strokeWidth={0.8} />
          <path
            d="M-9.2,-19.6 Q-7.6,-21.6 -6,-19.6 M-2,-19.6 Q-0.4,-21.6 1.2,-19.6"
            stroke="#4a3b2c"
            strokeWidth={1.15}
            fill="none"
            strokeLinecap="round"
          />
          <path d="M-4.8,-17.4 L-3.2,-17.4 L-4,-16.4 Z" fill="#f08ba0" />
          <path
            d="M-6.6,-15.6 Q-5.3,-14.2 -4,-15.6 Q-2.7,-14.2 -1.4,-15.6"
            stroke="#4a3b2c"
            strokeWidth={0.9}
            fill="none"
            strokeLinecap="round"
          />
          <ellipse cx={-10.2} cy={-16.6} rx={1.8} ry={1.1} fill="#f6a3b0" opacity={0.6} />
          <ellipse cx={2.2} cy={-16.6} rx={1.8} ry={1.1} fill="#f6a3b0" opacity={0.6} />
          <path
            d="M-13,-17 L-9.6,-16.6 M-13,-15 L-9.6,-15.6 M5,-17 L1.6,-16.6 M5,-15 L1.6,-15.6"
            stroke="#c9b79a"
            strokeWidth={0.5}
          />
          <path
            d="M-10.8,-12.6 Q-4,-10.2 2.8,-12.6"
            stroke={OFFICE_PRIMARY}
            strokeWidth={2.2}
            fill="none"
            strokeLinecap="round"
            data-testid="cat-collar"
          />
          <circle cx={-4} cy={-10.6} r={1.7} fill={OFFICE_ACCENT} stroke={OFFICE_ACCENT_DARK} strokeWidth={0.4} />
        </g>
      </g>
      <g className={styles.zzz} data-testid="cat-zzz">
        <text x={4} y={-26} className={styles.zzzText}>
          z
        </text>
        <text x={9} y={-33} className={cx(styles.zzzText, styles.zzzBig)}>
          Z
        </text>
      </g>
    </g>
  );
}
