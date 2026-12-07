/**
 * The Office view of the chat page: the persona's isometric office on a
 * stage, brought to life by the live chat, beside a chat drawer that
 * holds the same conversation as the classic view (messages, reasoning,
 * traces, citations and the composer).
 * - Clicking the assistant (or pressing Enter on it) opens the drawer,
 *   puts the cursor in the message box and makes it say hello.
 * - Clicking a colleague shows their "joining soon" card; clicking the
 *   cat earns a purr. The window switches day and night, and other
 *   scenery has small surprises.
 * - The drawer opens by itself once a conversation is under way, and
 *   its left edge can be dragged (or moved with the arrow keys) to
 *   resize it.
 * - A polite live region narrates what the assistant is doing, and new
 *   badges are announced as toasts.
 * The office root carries the persona's office palette as CSS custom
 * properties (`--office-primary`, `--office-primary-dark`,
 * `--office-primary-light`, `--office-accent`) for the stylesheets of
 * the scene, its overlay and the stage.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, JSX } from "react";
import { Button, Toast, ToastBody, ToastTitle, useToastController } from "@fluentui/react-components";
import { Chat20Regular, Dismiss20Regular } from "@fluentui/react-icons";
import { EasterEgg, EmployeeId, OFFICE_CAT_ID, OverlayEffectKind } from "@/models/office";
import type { ActorId, OfficeBadge, SceneState } from "@/models/office";
import { useChat } from "@/pages/chat/ChatContext";
import { MessageInput } from "@/pages/chat/components/MessageInput";
import { MessageList } from "@/pages/chat/components/MessageList";
import { PERSONA } from "@/persona/persona";
import { TOASTER_ID } from "@/theme/FluentThemeBridge";
import { Theme, useTheme } from "@/theme/themeContext";
import { NoticeCard } from "./components/NoticeCard";
import { OfficeOverlay } from "./components/OfficeOverlay";
import { OfficeScene } from "./components/OfficeScene";
import { OFFICE_VIEW_BOX, framePosition, headAnchor } from "./officeAnchors";
import { SAY_MS, easterEggEffects, heartEffects } from "./officeEffects";
import { ASSISTANT_PORTRAIT } from "./officeRoster";
import { BADGE_INFO } from "./officeStats";
import { DRAWER_MAX_WIDTH, DRAWER_MIN_WIDTH, STAGE_MIN_WIDTH, useDrawerResize } from "./useDrawerResize";
import { useOfficeDirector } from "./useOfficeDirector";
import { useOfficeStats } from "./useOfficeStats";
import { useOverlayEffects } from "./useOverlayEffects";
import styles from "./OfficeView.module.css";

/** How long a colleague's "joining soon" card stays up. */
export const JOIN_CARD_MS = 6000;
const CHAT_LABEL = `Chat with ${PERSONA.assistant.name}`;

type CssVars = CSSProperties & Record<`--${string}`, string>;

const FRAME_STYLE: CssVars = { "--office-aspect": String(OFFICE_VIEW_BOX.width / OFFICE_VIEW_BOX.height) };
const PALETTE_STYLE: CssVars = {
  "--office-primary": PERSONA.office.palette.primary,
  "--office-primary-dark": PERSONA.office.palette.primaryDark,
  "--office-primary-light": PERSONA.office.palette.primaryLight,
  "--office-accent": PERSONA.office.palette.accent,
};

function actorIn(scene: SceneState, id: ActorId) {
  return scene.actors.find((actor) => actor.id === id);
}

export interface OfficeViewProps {
  /** Start with the chat drawer open even when the conversation is empty. */
  defaultDrawerOpen?: boolean;
  /** Reports drawer open/close so a remount (e.g. New chat) can restore it. */
  onDrawerOpenChange?: (open: boolean) => void;
}

export function OfficeView({ defaultDrawerOpen = false, onDrawerOpenChange }: OfficeViewProps = {}): JSX.Element {
  const { state: chat } = useChat();
  const { theme, toggleTheme } = useTheme();
  const night = theme === Theme.Dark;
  const { dispatchToast } = useToastController(TOASTER_ID);
  const office = useOfficeDirector();
  const { greet, poke, scene, narration, reducedMotion } = office;

  const onBadge = useCallback(
    (badge: OfficeBadge): void => {
      const info = BADGE_INFO[badge];
      dispatchToast(
        <Toast>
          <ToastTitle>
            {info.icon} Badge unlocked · {info.name}
          </ToastTitle>
          <ToastBody>{info.description}</ToastBody>
        </Toast>,
        { intent: "success" },
      );
    },
    [dispatchToast],
  );
  const { stats, recordPet, recordMeet } = useOfficeStats({ night, onBadge });
  const { effects, play } = useOverlayEffects(scene.cues, reducedMotion);

  const hasConversation = chat.messages.length > 0;
  const [drawerOpen, setDrawerOpen] = useState(hasConversation || defaultDrawerOpen);
  const [started, setStarted] = useState(hasConversation || defaultDrawerOpen);
  const [joinCard, setJoinCard] = useState<EmployeeId | null>(null);
  const [flash, setFlash] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const drawerRef = useRef<HTMLElement | null>(null);
  const officeRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef(scene);
  const drawerId = useId();
  const drawerSize = useDrawerResize(officeRef);
  const officeStyle: CssVars = {
    ...PALETTE_STYLE,
    "--drawer-size": `${String(drawerSize.width)}px`,
    "--drawer-min": `${String(DRAWER_MIN_WIDTH)}px`,
    "--stage-min": `${String(STAGE_MIN_WIDTH)}px`,
  };

  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  useEffect(() => {
    onDrawerOpenChange?.(drawerOpen);
  }, [drawerOpen, onDrawerOpenChange]);

  useEffect(() => {
    if (!hasConversation) return;
    setDrawerOpen(true);
    setStarted(true);
  }, [hasConversation]);

  useEffect(() => {
    if (joinCard === null) return undefined;
    const timer = window.setTimeout(() => {
      setJoinCard(null);
    }, JOIN_CARD_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [joinCard]);

  useEffect(() => {
    if (focusRequest === 0) return;
    drawerRef.current?.querySelector("textarea")?.focus();
  }, [focusRequest]);

  const openChat = useCallback((): void => {
    setStarted(true);
    setDrawerOpen(true);
    setFocusRequest((n) => n + 1);
  }, []);

  const onActorActivate = useCallback(
    (id: ActorId): void => {
      if (id === EmployeeId.Assistant) {
        setJoinCard(null);
        openChat();
        greet();
        return;
      }
      poke(id);
      if (id === OFFICE_CAT_ID) {
        recordPet();
        const cat = actorIn(sceneRef.current, OFFICE_CAT_ID);
        if (cat !== undefined) play(heartEffects(framePosition(headAnchor(cat))));
        return;
      }
      recordMeet(id);
      setJoinCard(id);
    },
    [greet, openChat, play, poke, recordMeet, recordPet],
  );

  const onEasterEgg = useCallback(
    (egg: EasterEgg): void => {
      if (egg === EasterEgg.Window) {
        toggleTheme();
        return;
      }
      if (egg === EasterEgg.NoticeBoard) {
        setFlash((n) => n + 1);
        return;
      }
      play(easterEggEffects(egg));
      const assistant = actorIn(sceneRef.current, EmployeeId.Assistant);
      if (egg === EasterEgg.EmployeeOfTheMonth && sceneRef.current.activity === null && assistant !== undefined) {
        const at = framePosition(headAnchor(assistant));
        play([
          {
            kind: OverlayEffectKind.Say,
            text: PERSONA.office.lines.employeeOfTheMonth,
            from: at,
            to: at,
            durationMs: SAY_MS,
            delayMs: 0,
          },
        ]);
      }
    },
    [play, toggleTheme],
  );

  const busy = scene.activity !== null || chat.messages.at(-1)?.streaming === true;

  return (
    <div
      ref={officeRef}
      className={styles.office}
      style={officeStyle}
      data-drawer-open={drawerOpen ? "true" : "false"}
      data-resizing={drawerSize.resizing ? "true" : "false"}
      data-testid="office-view"
    >
      <div className={styles.stage} data-night={night ? "true" : "false"}>
        <div className={styles.frame} style={FRAME_STYLE}>
          <OfficeScene
            scene={scene}
            stats={stats}
            night={night}
            beckonAssistant={!started}
            onActorActivate={onActorActivate}
            onEasterEgg={onEasterEgg}
          />
          <OfficeOverlay
            scene={scene}
            night={night}
            showHint={!started && !drawerOpen}
            joinCard={joinCard}
            effects={effects}
          />
        </div>
        <NoticeCard stats={stats} flash={flash} />
        {!drawerOpen && (
          <Button className={styles.chatTab} appearance="primary" icon={<Chat20Regular />} onClick={openChat}>
            {CHAT_LABEL}
          </Button>
        )}
        <p className={styles.narration} role="status" aria-live="polite" data-testid="office-narration">
          {narration}
        </p>
      </div>
      <aside
        ref={drawerRef}
        id={drawerId}
        className={styles.drawer}
        data-open={drawerOpen ? "true" : "false"}
        aria-label={CHAT_LABEL}
        aria-hidden={!drawerOpen}
        inert={!drawerOpen}
        data-testid="office-drawer"
      >
        <div
          className={styles.resizeHandle}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize chat panel"
          aria-controls={drawerId}
          aria-valuemin={DRAWER_MIN_WIDTH}
          aria-valuemax={DRAWER_MAX_WIDTH}
          aria-valuenow={drawerSize.width}
          aria-valuetext={`${String(drawerSize.width)} pixels wide`}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onPointerDown={drawerSize.onPointerDown}
          onPointerMove={drawerSize.onPointerMove}
          onPointerUp={drawerSize.onPointerUp}
          onPointerCancel={drawerSize.onPointerUp}
          onKeyDown={drawerSize.onKeyDown}
          onDoubleClick={drawerSize.reset}
          data-testid="drawer-resize-handle"
        />
        <header className={styles.drawerHead}>
          <img src={ASSISTANT_PORTRAIT} alt="" className={styles.drawerAvatar} />
          <div className={styles.drawerWho}>
            <span className={styles.drawerName}>{PERSONA.assistant.name}</span>
            <span className={styles.drawerStatus} data-busy={busy ? "true" : "false"}>
              <span className={styles.statusDot} aria-hidden="true" />
              {busy ? "Working on your question" : "Available"}
            </span>
          </div>
          <Button
            appearance="subtle"
            icon={<Dismiss20Regular />}
            aria-label="Close chat"
            title="Close chat"
            onClick={() => {
              setDrawerOpen(false);
            }}
          />
        </header>
        <div className={styles.drawerBody}>
          <MessageList />
        </div>
        <div className={styles.drawerComposer}>
          <MessageInput />
        </div>
      </aside>
    </div>
  );
}
