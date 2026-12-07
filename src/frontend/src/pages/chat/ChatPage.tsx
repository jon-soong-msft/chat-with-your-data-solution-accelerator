/**
 * Composes the chat shell: <ChatProvider> + <HistoryPanel> +
 * <MessageList> + <MessageInput>. The body is a CSS Modules grid: an
 * optional sidebar (driven by `historyOpen` from the parent App shell)
 * docked on the LEFT + a centered main column with scrolling messages
 * above the composer. Page height is governed by the parent
 * `<CoralShellRow>` (flex:1 / min-height:0); this shell just fills
 * 100% and lets its grid cells handle their own overflow.
 *
 * With `officeView` the main cell shows the Office view instead: the
 * isometric office plus a chat drawer holding the same conversation.
 * It is loaded on first use so the classic view never downloads it.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "@fluentui/react-components";
import { fetchConversation } from "@/api/conversationHistory";
import { ChatProvider, useChat } from "./ChatContext";
import { PanelLeft } from "@/components/CoralShell/PanelLeft";
import { ErrorBoundary } from "@/components/ErrorBoundary/ErrorBoundary";
import { PERSONA } from "@/persona/persona";
import { HistoryPanel } from "./components/HistoryPanel";
import { MessageList } from "./components/MessageList";
import { MessageInput } from "./components/MessageInput";
import { CitationDetailPanel } from "./components/CitationDetailPanel/CitationDetailPanel";
import styles from "./ChatPage.module.css";

const OfficeView = lazy(() =>
  import("@/pages/office/OfficeView").then((module) => ({ default: module.OfficeView })),
);

export interface ChatPageProps {
  historyOpen?: boolean;
  /** Show the Office view instead of the classic transcript. */
  officeView?: boolean;
  /** Open the Office chat drawer on mount (kept across New chat). */
  officeDrawerOpen?: boolean;
  onOfficeDrawerOpenChange?: (open: boolean) => void;
}

interface ChatShellProps {
  historyOpen: boolean;
  officeView: boolean;
  officeDrawerOpen: boolean;
  onOfficeDrawerOpenChange: ((open: boolean) => void) | undefined;
}

/**
 * Context-reading body. Lives inside <ChatProvider> so it can read the
 * active citation and drive the `data-citation-open` flag that widens
 * the right-hand source detail column. The chat `.main` cell is `1fr`,
 * so opening the column narrows the conversation (push layout) instead
 * of overlaying it.
 */
function ChatShell({
  historyOpen,
  officeView,
  officeDrawerOpen,
  onOfficeDrawerOpenChange,
}: ChatShellProps) {
  const { state, dispatch } = useChat();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const prevConversationIdRef = useRef<string | null>(state.conversationId);
  const citationOpen = state.activeCitation !== null;

  // A brand-new conversation is "inserted" when the backend mints its
  // id at the end of the first persisted turn, flipping conversationId
  // null -> non-null. Bumping `historyReloadKey` on that transition
  // makes the history panel silently re-fetch so the new entry appears.
  // Selecting a past conversation from an empty chat also flips
  // null -> non-null; that yields one harmless silent refetch.
  useEffect(() => {
    if (
      prevConversationIdRef.current === null &&
      state.conversationId !== null
    ) {
      setHistoryReloadKey((key) => key + 1);
    }
    prevConversationIdRef.current = state.conversationId;
  }, [state.conversationId]);

  // Selecting a past conversation rehydrates its stored transcript +
  // persisted citations: highlight the row, fetch the saved messages,
  // then replace the live transcript via `load_conversation`.
  const handleSelect = useCallback(
    (id: string): void => {
      setSelectedId(id);
      void fetchConversation(id)
        .then((loaded) => {
          dispatch({
            type: "load_conversation",
            conversationId: loaded.conversationId,
            messages: loaded.messages,
          });
        })
        .catch(() => {
          // A failed load leaves the current transcript intact; the row
          // stays highlighted so re-selecting retries.
        });
    },
    [dispatch],
  );

  return (
    <section
      aria-label="chat"
      data-testid="chat-page"
      className={styles.shell}
      data-history-open={historyOpen ? "true" : "false"}
      data-citation-open={citationOpen ? "true" : "false"}
      data-view={officeView ? "office" : "classic"}
    >
      <h2 className={styles.srOnly}>Chat</h2>
      <PanelLeft
        aria-label="conversation history"
        className={styles.sidebar}
      >
        <HistoryPanel
          selectedId={selectedId}
          onSelect={handleSelect}
          reloadKey={historyReloadKey}
        />
      </PanelLeft>
      <div className={styles.main}>
        {officeView ? (
          <Suspense
            fallback={
              <div className={styles.officeLoading}>
                <Spinner label={`Opening ${PERSONA.assistant.name}'s office…`} />
              </div>
            }
          >
            <OfficeView
              defaultDrawerOpen={officeDrawerOpen}
              {...(onOfficeDrawerOpenChange !== undefined
                ? { onDrawerOpenChange: onOfficeDrawerOpenChange }
                : {})}
            />
          </Suspense>
        ) : (
          <>
            <div className={styles.scroll}>
              <div className={styles.column}>
                <MessageList />
              </div>
            </div>
            <div className={styles.composer}>
              <div className={styles.composerColumn}>
                <MessageInput />
              </div>
            </div>
          </>
        )}
      </div>
      <div className={styles.citationColumn}>
        <CitationDetailPanel />
      </div>
    </section>
  );
}

export function ChatPage({
  historyOpen = false,
  officeView = false,
  officeDrawerOpen = false,
  onOfficeDrawerOpenChange,
}: ChatPageProps = {}) {
  return (
    <ChatProvider>
      <ErrorBoundary>
        <ChatShell
          historyOpen={historyOpen}
          officeView={officeView}
          officeDrawerOpen={officeDrawerOpen}
          onOfficeDrawerOpenChange={onOfficeDrawerOpenChange}
        />
      </ErrorBoundary>
    </ChatProvider>
  );
}
