/**
 * The pantry along the back-left wall: its sign, the wall cupboard and
 * counter, the drinks machine with a waiting cup (click it for a fresh
 * pour), mugs and a biscuit jar, and the water cooler.
 */
import { memo } from "react";
import type { JSX } from "react";
import { EasterEgg } from "@/models/office";
import { shadeColor } from "@/pages/office/iso";
import { IsoBox, IsoCylinder, PlaneX } from "./IsoShapes";
import { OFFICE_ACCENT, OFFICE_PRIMARY, OFFICE_PRIMARY_DARK, OFFICE_PRIMARY_LIGHT, OFFICE_PRIMARY_MID } from "./OfficeRoom";
import styles from "./OfficeScene.module.css";

const CUPBOARD_DOOR = shadeColor(OFFICE_PRIMARY_LIGHT, 0.35);

export interface PantryProps {
  readonly onEasterEgg: (egg: EasterEgg) => void;
}

function PantryView({ onEasterEgg }: PantryProps): JSX.Element {
  return (
    <g aria-hidden="true">
      <PlaneX x={0} y={8.4} z={3.05}>
        <text x={32} y={8} textAnchor="middle" className={styles.signDark}>
          PANTRY
        </text>
      </PlaneX>
      <IsoBox x={0} y={6.5} z={2.0} width={0.42} depth={2.2} height={0.6} right="#ffffff" left="#e3ebee" top="#eef3f5" stroke="#b9c8cd" />
      <IsoBox
        x={0}
        y={6.4}
        width={0.9}
        depth={2.4}
        height={0.92}
        right={OFFICE_PRIMARY_MID}
        left={OFFICE_PRIMARY}
        top="#e6cfa9"
        stroke={OFFICE_PRIMARY_DARK}
      />
      <PlaneX x={0.9} y={8.8} z={0.86}>
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x={3 + i * 25.6} y={3} width={22} height={27} rx={1.5} fill="none" stroke={CUPBOARD_DOOR} strokeWidth={0.8} />
            <rect x={12.6 + i * 25.6} y={6} width={3} height={1.2} rx={0.6} fill={OFFICE_ACCENT} />
          </g>
        ))}
      </PlaneX>
      <g
        className={styles.clickable}
        data-testid="pantry-machine"
        onClick={() => {
          onEasterEgg(EasterEgg.PantryMachine);
        }}
      >
        <IsoBox
          x={0.14}
          y={6.62}
          z={0.92}
          width={0.56}
          depth={0.52}
          height={0.6}
          left="#b3c0c8"
          right="#9aa9b2"
          top="#dde5ea"
          stroke="#7d8c96"
        />
        <PlaneX x={0.7} y={7.14} z={1.5}>
          <rect x={1.6} y={2} width={13.4} height={7} rx={1} fill={OFFICE_PRIMARY} />
          <path d="M6.3,3.6 h3.6 v2.1 a1.5,1.5 0 0 1 -1.5,1.5 h-0.6 a1.5,1.5 0 0 1 -1.5,-1.5 Z" fill="#ffffff" />
          <path d="M9.9,4.2 h0.5 a0.9,0.9 0 0 1 0,1.8 h-0.5" stroke="#ffffff" strokeWidth={0.5} fill="none" />
          <rect x={6.5} y={12} width={3.6} height={4} fill="#5b6b7a" />
        </PlaneX>
        <IsoCylinder x={0.47} y={6.9} z={0.92} radius={0.07} height={0.13} color="#ffffff" top="#c98e5a" />
      </g>
      <IsoCylinder x={0.42} y={7.55} z={0.92} radius={0.06} height={0.12} color="#ffffff" top="#c98e5a" />
      <IsoCylinder x={0.42} y={7.82} z={0.92} radius={0.06} height={0.12} color={OFFICE_ACCENT} />
      <IsoCylinder x={0.45} y={8.35} z={0.92} radius={0.14} height={0.24} color="#eaf6f7" top="#f6d27a" />
      <IsoBox x={0.15} y={9.0} width={0.55} depth={0.5} height={0.95} right="#dce6ea" left="#eef3f5" top="#ffffff" stroke="#afc0c6" />
      <IsoCylinder x={0.42} y={9.25} z={0.95} radius={0.17} height={0.42} color="#9ed8ee" top="#c9ecf7" />
    </g>
  );
}

export const Pantry = memo(PantryView);
