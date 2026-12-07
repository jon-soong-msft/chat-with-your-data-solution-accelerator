/**
 * SVG drawing of an office robot: the shared robot body dressed in an
 * employee's look (vest and trim colours, ear pods, shoes, head
 * accessory, chest emblem), plus every hand prop it may hold and the
 * open book it reads from. Drawn around the feet at the origin, facing
 * front-right; `Character` mirrors it for left-facing views, and the
 * pose, facing and held-prop attributes on the surrounding character
 * decide which limbs move and which parts show (see `Cast.module.css`).
 */
import type { JSX } from "react";
import { Accessory, Emblem, HeldProp } from "@/models/office";
import { shadeColor, star8Points } from "@/pages/office/iso";
import type { EmployeeLook } from "@/pages/office/officeRoster";
import { PERSONA } from "@/persona/persona";
import { SignText } from "./IsoShapes";
import { OFFICE_ACCENT, OFFICE_ACCENT_DARK, OFFICE_PRIMARY, OFFICE_PRIMARY_DEEP, OFFICE_PRIMARY_LIGHT } from "./OfficeRoom";
import styles from "./Cast.module.css";
import { cx } from "./cx";

const WHITE = "#f6f9fb";
const LINE = "#b8c6cf";
const ROBOT_SCALE = 0.86;

export interface RobotAvatarProps {
  readonly look: EmployeeLook;
  /** Text on the name tag worn with the star emblem. */
  readonly tag: string;
  /** Cover colour of the open book shown while reading. */
  readonly bookColor: string;
}

function AccessoryMark({ accessory }: { readonly accessory: Accessory }): JSX.Element {
  switch (accessory) {
    case Accessory.Antenna:
      return (
        <g data-accessory={accessory}>
          <line x1={0} y1={-76.5} x2={0} y2={-84.2} stroke={LINE} strokeWidth={1.4} strokeLinecap="round" />
          <circle cx={0} cy={-86.4} r={2.6} fill={OFFICE_ACCENT} stroke={OFFICE_ACCENT_DARK} strokeWidth={0.6} />
        </g>
      );
    case Accessory.Cap:
      return (
        <g data-accessory={accessory}>
          <path d="M-12.8,-72 L-11.6,-83 Q0,-85.8 11.6,-83 L12.8,-72 Q0,-69.8 -12.8,-72 Z" fill="#15171a" />
          <ellipse cx={0} cy={-83.3} rx={11.6} ry={2.4} fill="#2b2e33" />
          <path d="M-12.4,-75 Q0,-73 12.4,-75" stroke="#34383f" strokeWidth={0.9} fill="none" />
        </g>
      );
    case Accessory.HeartAntenna:
      return (
        <g data-accessory={accessory}>
          <line x1={0} y1={-76.5} x2={0} y2={-82} stroke={LINE} strokeWidth={1.3} />
          <path
            d="M0,-82.4 C-3.6,-85 -3.6,-88.8 -1.2,-88.8 C-0.4,-88.8 0,-88.2 0,-87.6 C0,-88.2 0.4,-88.8 1.2,-88.8 C3.6,-88.8 3.6,-85 0,-82.4 Z"
            fill="#ff7a8a"
          />
        </g>
      );
    case Accessory.Pencil:
      return (
        <g data-accessory={accessory} transform="rotate(-32 18 -70)">
          <rect x={16.4} y={-78} width={3.2} height={13} rx={0.6} fill="#f2c14e" stroke="#b98a1e" strokeWidth={0.5} />
          <path d="M16.4,-65 L18,-61.6 L19.6,-65 Z" fill="#e8d0a6" />
        </g>
      );
    case Accessory.Glasses:
      return (
        <g data-accessory={accessory} className={styles.frontOnly}>
          <circle cx={-3.6} cy={-64} r={4.3} fill="none" stroke="#d9ae45" strokeWidth={1.1} />
          <circle cx={5.6} cy={-64} r={4.3} fill="none" stroke="#d9ae45" strokeWidth={1.1} />
          <line x1={0.7} y1={-64.5} x2={1.3} y2={-64.5} stroke="#d9ae45" strokeWidth={1.1} />
        </g>
      );
    case Accessory.Helmet:
      return (
        <g data-accessory={accessory}>
          <path d="M-14.2,-70 Q-14.4,-86 0,-86.6 Q14.4,-86 14.2,-70 Z" fill="#f2b632" stroke="#b98410" strokeWidth={0.7} />
          <rect x={-15.5} y={-71.6} width={31} height={2.8} rx={1.4} fill="#e2a21b" />
          <path d="M-2,-86 L-2,-74 M2,-86 L2,-74" stroke="#e2a21b" strokeWidth={1.4} />
        </g>
      );
    case Accessory.Headset:
      return (
        <g data-accessory={accessory}>
          <path d="M-15.3,-62 Q-16,-82 0,-82.5 Q16,-82 15.3,-62" stroke="#2b3640" strokeWidth={1.8} fill="none" />
          <g className={styles.frontOnly}>
            <path d="M-14,-58 Q-12,-52 -5,-52.2" stroke="#2b3640" strokeWidth={1.2} fill="none" />
            <circle cx={-4.6} cy={-52.2} r={1.5} fill="#3e9f52" />
          </g>
        </g>
      );
  }
}

function EmblemMark({
  emblem,
  trim,
  tag,
}: {
  readonly emblem: Emblem;
  readonly trim: string;
  readonly tag: string;
}): JSX.Element {
  switch (emblem) {
    case Emblem.Star:
      return (
        <g data-emblem={emblem}>
          <polygon points={star8Points(-7.6, -36.5, 2.6)} fill={trim} />
          <rect x={3.8} y={-42} width={7.8} height={3.2} rx={0.8} fill={trim} />
          <SignText
            x={7.7}
            y={-39.6}
            textAnchor="middle"
            fontWeight={800}
            fill="#3e2a1d"
            text={tag}
            fontSize={2.3}
            maxWidth={7.2}
          />
          <SignText
            x={7.7}
            y={-31.5}
            textAnchor="middle"
            fontWeight={800}
            fill="#ffffff"
            text={PERSONA.office.badge}
            fontSize={3.6}
            maxWidth={9.6}
            data-testid="robot-badge"
          />
        </g>
      );
    case Emblem.Lanyard:
      return (
        <g data-emblem={emblem}>
          <path d="M-6,-46 L0,-33 L6,-46" stroke="#ffffff" strokeWidth={1} fill="none" />
          <rect x={-2.6} y={-34} width={5.2} height={6.2} rx={0.8} fill="#ffffff" stroke="#c7856f" strokeWidth={0.5} />
        </g>
      );
    case Emblem.Folder:
      return (
        <g data-emblem={emblem}>
          <path d="M-10.5,-38.5 h3 l1,1.2 h3 v4.6 h-7 Z" fill="#ffffff" opacity={0.9} />
        </g>
      );
    case Emblem.Scales:
      return (
        <g data-emblem={emblem}>
          <path
            d="M-8,-39.5 L-8,-33.6 M-11,-38.5 L-5,-38.5 M-11.6,-35.2 L-11,-38.5 L-10.4,-35.2 M-5.6,-35.2 L-5,-38.5 L-4.4,-35.2"
            stroke={trim}
            strokeWidth={0.8}
            fill="none"
          />
        </g>
      );
    case Emblem.Shield:
      return (
        <g data-emblem={emblem}>
          <path d="M-8,-40.5 L-4.4,-39 L-4.8,-35 Q-8,-32 -8,-32 Q-8,-32 -11.2,-35 L-11.6,-39 Z" fill="#ffffff" />
          <path d="M-9.6,-36.4 l1.2,1.2 l2.2,-2.4" stroke="#e2a21b" strokeWidth={0.9} fill="none" />
        </g>
      );
    case Emblem.Smile:
      return (
        <g data-emblem={emblem}>
          <circle cx={-7.8} cy={-36.5} r={2.8} fill="#ffffff" />
          <path d="M-9.2,-36 Q-7.8,-34.4 -6.4,-36" stroke="#3e9f52" strokeWidth={0.8} fill="none" />
        </g>
      );
  }
}

/** Every item the right hand can hold; CSS shows the one in use. */
function HandProps(): JSX.Element {
  return (
    <>
      <g className={styles.prop} data-prop={HeldProp.Tablet}>
        <rect x={13.2} y={-32.5} width={9.5} height={12.5} rx={1.6} fill={OFFICE_PRIMARY} stroke={OFFICE_PRIMARY_DEEP} strokeWidth={0.6} />
        <rect x={14.4} y={-31.2} width={7.1} height={9.4} rx={0.8} fill={OFFICE_PRIMARY_LIGHT} />
        <circle cx={17.95} cy={-26.5} r={1.6} fill="#ffffff" opacity={0.85} />
      </g>
      <g className={styles.prop} data-prop="pen">
        <line x1={16} y1={-25.6} x2={18.4} y2={-17.6} stroke="#2b3640" strokeWidth={1.5} strokeLinecap="round" />
      </g>
      <g className={styles.prop} data-prop="cup">
        <rect x={13.2} y={-31.5} width={6.4} height={6.8} rx={1.2} fill="#ffffff" stroke={LINE} strokeWidth={0.6} />
        <ellipse cx={16.4} cy={-31.4} rx={3.1} ry={1} fill="#c98e5a" />
      </g>
      <g className={styles.prop} data-prop="magnifier">
        <line x1={16.1} y1={-25.6} x2={18.4} y2={-21.2} stroke="#5b6b7a" strokeWidth={1.6} />
        <circle cx={20} cy={-18.4} r={3.6} fill="#cfeff6" fillOpacity={0.6} stroke="#5b6b7a" strokeWidth={1.3} />
      </g>
      <g className={styles.prop} data-prop="stamp">
        <rect x={14.6} y={-24} width={3} height={3.6} fill="#5b3b26" />
        <rect x={13.2} y={-20.8} width={5.8} height={2.6} rx={0.6} fill="#7b2d3b" />
      </g>
      <g className={styles.prop} data-prop={HeldProp.Clipboard}>
        <rect x={13} y={-35} width={10} height={13} rx={1} fill="#c49a6c" />
        <rect x={14.2} y={-33.2} width={7.6} height={10} fill="#ffffff" />
      </g>
      <g className={styles.prop} data-prop={HeldProp.Folder}>
        <rect x={12.6} y={-33.5} width={11} height={9} rx={1} fill="#3e7bd6" stroke="#2a5ba6" strokeWidth={0.6} />
      </g>
      <g className={styles.prop} data-prop={HeldProp.Scroll}>
        <rect x={12.4} y={-29.6} width={10.5} height={4.4} rx={2} fill="#f3ead7" stroke="#b9a98a" strokeWidth={0.6} />
        <circle cx={22.6} cy={-27.4} r={2} fill="#d9ae45" />
      </g>
    </>
  );
}

function OpenBook({ color }: { readonly color: string }): JSX.Element {
  return (
    <g className={styles.openBook} data-testid="open-book">
      <path d="M-12.4,-41 L0,-38.8 L12.4,-41 L12.4,-27 L0,-24.8 L-12.4,-27 Z" fill={color} />
      <path d="M0,-38 L-11,-40 L-11,-28 L0,-26 Z" fill="#fffdf6" stroke="#b9a98a" strokeWidth={0.5} />
      <path d="M0,-38 L11,-40 L11,-28 L0,-26 Z" fill="#fffdf6" stroke="#b9a98a" strokeWidth={0.5} />
      {[-37, -34.5, -32].map((y) => (
        <g key={y}>
          <line x1={-9} y1={y - 1} x2={-2} y2={y + 0.2} stroke="#9db2b8" strokeWidth={0.6} />
          <line x1={2} y1={y + 0.2} x2={9} y2={y - 1} stroke="#9db2b8" strokeWidth={0.6} />
        </g>
      ))}
      <path className={styles.page} d="M0,-38 L10,-39.8 L10,-28.2 L0,-26 Z" fill="#f3ebda" stroke="#b9a98a" strokeWidth={0.5} />
    </g>
  );
}

export function RobotAvatar({ look, tag, bookColor }: RobotAvatarProps): JSX.Element {
  const earLight = shadeColor(look.ear, 0.35);
  return (
    <g className={styles.robot} transform={`scale(${String(ROBOT_SCALE)})`} data-avatar="robot">
      <ellipse className={styles.shadow} cx={0} cy={0} rx={15} ry={5.5} />
      <ellipse className={styles.focusRing} cx={0} cy={0} rx={21} ry={8.5} />
      <g className={styles.seat}>
        <g className={styles.rig}>
          <g className={cx(styles.leg, styles.legL)}>
            <rect x={-9} y={-22} width={7} height={18} rx={3.5} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <rect x={-10.5} y={-6.5} width={10} height={6.5} rx={3.2} fill={look.shoe} />
          </g>
          <g className={cx(styles.leg, styles.legR)}>
            <rect x={2} y={-22} width={7} height={18} rx={3.5} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <rect x={0.5} y={-6.5} width={10} height={6.5} rx={3.2} fill={look.shoe} />
          </g>
          <g>
            <rect x={-13} y={-47} width={26} height={28} rx={9} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <g className={styles.frontOnly}>
              <path d="M-13,-37 Q-13,-46.5 -5.5,-46.5 L-2.4,-46.5 L-2.4,-19.2 L-9,-19.2 Q-13,-19.2 -13,-24 Z" fill={look.vest} />
              <path
                d="M13,-37 Q13,-46.5 5.5,-46.5 L2.4,-46.5 L2.4,-19.2 L9,-19.2 Q13,-19.2 13,-24 Z"
                fill={shadeColor(look.vest, -0.1)}
              />
              <path
                d="M-2.4,-46.5 L-2.4,-19.6 M2.4,-46.5 L2.4,-19.6 M-12.6,-21.4 L-2.4,-21.4 M2.4,-21.4 L12.6,-21.4"
                stroke={look.trim}
                strokeWidth={1.3}
                fill="none"
                strokeLinecap="round"
              />
              <EmblemMark emblem={look.emblem} trim={look.trim} tag={tag} />
            </g>
            <g className={styles.backOnly}>
              <path
                d="M-13,-37 Q-13,-46.5 -5.5,-46.5 L5.5,-46.5 Q13,-46.5 13,-37 L13,-24 Q13,-19.2 9,-19.2 L-9,-19.2 Q-13,-19.2 -13,-24 Z"
                fill={look.vest}
              />
              <path d="M0,-46 L0,-20 M-12.6,-21.4 L12.6,-21.4" stroke={look.trim} strokeWidth={1.1} fill="none" />
            </g>
          </g>
          <OpenBook color={bookColor} />
          <g className={cx(styles.arm, styles.armL)}>
            <rect x={-19.6} y={-45.5} width={7} height={19} rx={3.5} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <rect x={-19.6} y={-31.5} width={7} height={3} fill={look.vest} />
            <circle cx={-16.1} cy={-25.6} r={3.9} fill="#ffffff" stroke={LINE} strokeWidth={0.8} />
          </g>
          <g className={cx(styles.arm, styles.armR)}>
            <rect x={12.6} y={-45.5} width={7} height={19} rx={3.5} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <rect x={12.6} y={-31.5} width={7} height={3} fill={look.vest} />
            <circle cx={16.1} cy={-25.6} r={3.9} fill="#ffffff" stroke={LINE} strokeWidth={0.8} />
            <HandProps />
          </g>
          <g className={styles.head}>
            <rect x={-4} y={-51.5} width={8} height={6} rx={2} fill="#cbd6de" />
            {[-1, 1].map((side) => (
              <g key={side}>
                <circle cx={side * 15.3} cy={-62} r={5.4} fill={look.ear} />
                <circle cx={side * 15.3} cy={-62} r={3.2} fill={earLight} />
                <circle cx={side * 15.3} cy={-62} r={1.3} fill="#ffffff" />
              </g>
            ))}
            <rect x={-14} y={-76.5} width={28} height={27.5} rx={11.5} fill={WHITE} stroke={LINE} strokeWidth={0.8} />
            <path d="M6,-75.4 Q13.6,-72 13.6,-62.5 Q13.4,-52.4 6,-49.4 Q11,-56 11,-62.5 Q11,-70 6,-75.4 Z" fill="#e2e9ee" />
            <g className={styles.frontOnly} data-testid="robot-face">
              <rect x={-10} y={-71.5} width={21} height={16.5} rx={7.5} fill="#0b1c2c" />
              <path
                d="M-7,-69.4 Q-2,-71 3,-70.3"
                stroke="#ffffff"
                strokeOpacity={0.35}
                strokeWidth={1.2}
                fill="none"
                strokeLinecap="round"
              />
              <g className={styles.eyes}>
                <ellipse cx={-3.6} cy={-64} rx={2.6} ry={3.3} fill="#4be3f3" />
                <ellipse cx={5.6} cy={-64} rx={2.6} ry={3.3} fill="#4be3f3" />
                <circle cx={-2.8} cy={-65.2} r={0.8} fill="#ffffff" />
                <circle cx={6.4} cy={-65.2} r={0.8} fill="#ffffff" />
              </g>
              <path d="M-1,-59.2 Q1,-57.2 3,-59.2" stroke="#4be3f3" strokeWidth={1.2} fill="none" strokeLinecap="round" />
            </g>
            <g className={styles.backOnly}>
              <path d="M-12,-60 Q0,-57.5 12,-60" stroke="#cbd6de" strokeWidth={0.9} fill="none" />
              {[-3, 0, 3].map((x) => (
                <line key={x} x1={x} y1={-55.5} x2={x} y2={-52.5} stroke={LINE} strokeWidth={0.9} />
              ))}
            </g>
            <AccessoryMark accessory={look.accessory} />
          </g>
        </g>
      </g>
    </g>
  );
}
