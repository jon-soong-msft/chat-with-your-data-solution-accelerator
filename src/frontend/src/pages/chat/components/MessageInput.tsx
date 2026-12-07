/**
 * Controlled chat input wired to the backend SSE feed.
 *
 * On submit:
 *   1. Dispatches an `add` action with the user message.
 *   2. Dispatches an `add` action with an assistant placeholder
 *      (`streaming: true`, empty `content`, empty `reasoning`).
 *   3. Calls `streamChat(history)` and folds each event into the
 *      placeholder via `append_answer` / `append_reasoning` /
 *      `append_citation` / `set_error` actions on `ChatContext`.
 *   4. Dispatches `finish_stream` once the iterator completes.
 *
 * Citation frames are narrowed via the local `parseCitation` helper
 * before dispatch so a malformed wire payload (missing `id`) is
 * dropped at the boundary rather than corrupting reducer state. Tool
 * frames are narrowed via `parseToolCall` and appended to the
 * assistant message's `toolCalls`, rendered by `<ToolTracePanel>`
 * behind a "Show traces" toggle that opens an animated swim-lane
 * dialog. `requestStartedAt` / `firstAnswerAt` / `finishedAt` are
 * stamped (`Date.now()`) on the message as the turn progresses so
 * that dialog can show end-to-end latency -- the full round trip from
 * send to the finished answer -- alongside each tool call's
 * client-measured duration.
 *
 * A prompt queued in `ChatContext` (`pendingPrompt`, set by the empty-state
 * suggestion cards) is consumed and sent through the same path as a typed
 * submit once no stream is in flight.
 *
 * Input + Send are disabled while a stream is in flight so the user
 * can't fire a second request mid-response. The mic toggle uses
 * Fluent's <ToggleButton>, which emits `aria-pressed` natively in line
 * with the existing test contract.
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from "react";
import { Button, ToggleButton } from "@fluentui/react-components";
import {
  Broom24Regular,
  Mic24Regular,
  MicOff24Regular,
  Send24Regular,
  Stop24Regular,
} from "@fluentui/react-icons";
import { useChat } from "@/pages/chat/ChatContext";
import { streamChat } from "@/api/streamChat";
import type {
  ChatMessage,
  Citation,
  StreamMessage,
  ToolCall,
} from "@/models/chat";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";
import styles from "./MessageInput.module.css";

function newId(): string {
  // crypto.randomUUID is available in modern browsers and jsdom 25+.
  return globalThis.crypto.randomUUID();
}

/**
 * `metadata.code` of the `reasoning` frame the backend emits when the
 * post-answer groundedness check rejects the drafted answer and
 * replaces it with its filter message.
 */
const GROUNDING_REJECTED_CODE = "post_prompt_filtered";

/**
 * Narrow a `citation` SSE frame's `metadata` payload into the typed
 * `Citation` shape. Returns `null` when the wire is missing the
 * required `id` field -- without an id the reducer can't dedupe, and
 * a panel section with no source identifier has no anchor to link
 * to, so dropping is safer than rendering a half-built section.
 * Missing optional fields fall back to the same defaults Pydantic v2
 * applies on the backend (`title=""`, `url=""`, `snippet=""`,
 * `score=None`, `metadata={}`).
 */
function parseCitation(metadata: Record<string, unknown>): Citation | null {
  const id = metadata.id;
  if (typeof id !== "string" || id.length === 0) return null;
  const rawScore = metadata.score;
  const score =
    typeof rawScore === "number" && Number.isFinite(rawScore)
      ? rawScore
      : null;
  const rawMeta = metadata.metadata;
  const inner =
    rawMeta !== null &&
    typeof rawMeta === "object" &&
    !Array.isArray(rawMeta)
      ? (rawMeta as Record<string, unknown>)
      : {};
  return {
    id,
    title: typeof metadata.title === "string" ? metadata.title : "",
    url: typeof metadata.url === "string" ? metadata.url : "",
    snippet:
      typeof metadata.snippet === "string" ? metadata.snippet : "",
    score,
    metadata: inner,
  };
}

/**
 * Narrow a `tool` SSE frame into the wire-derived portion of the
 * `ToolCall` shape (everything except the client-measured `elapsedMs`
 * / `stepMs`, which the caller attaches -- see `sendMessage`'s `tool`
 * case). `content` carries the tool/function name verbatim (e.g.
 * `web_search`, or the Foundry-IQ knowledge-base MCP tool name for AI
 * Search retrieval); `metadata.arguments` is the tool's raw argument
 * payload, defaulting to an empty string when the backend omits it
 * (e.g. a no-argument call). `metadata.id` (the backend's call id) is
 * preferred as the React key; a client-generated uuid is the fallback
 * so every entry still has a stable, unique key even when the wire
 * omits one.
 */
function parseToolCall(
  content: string,
  metadata: Record<string, unknown>,
): Omit<ToolCall, "elapsedMs" | "stepMs"> {
  const metaId = metadata.id;
  const id = typeof metaId === "string" && metaId.length > 0 ? metaId : newId();
  const args =
    typeof metadata.arguments === "string" ? metadata.arguments : "";
  return { id, name: content, arguments: args };
}

export function MessageInput() {
  const { state, dispatch } = useChat();
  const [draft, setDraft] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const speech = useSpeechRecognition();

  // Snapshot of the draft when the mic was pressed, so dictation appends
  // on top of already-typed text instead of replacing it.
  const baseDraftRef = useRef("");

  // The text field is disabled while a stream is in flight, which drops
  // focus. Hold a ref so focus can be returned to the field once the
  // stream finishes and the input re-enables, letting the user type the
  // next question without clicking back into the box.
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Holds the AbortController for the in-flight stream so the Cancel
  // button can abort it. Cleared in the submit `finally` so a stale
  // controller can't fire a no-op abort against a closed stream.
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!speech.isListening) return;
    const transcript = speech.transcript;
    const base = baseDraftRef.current;
    const separator = base.length > 0 && transcript.length > 0 ? " " : "";
    setDraft(base + separator + transcript);
  }, [speech.isListening, speech.transcript]);

  // Return focus to the text field once the stream ends and dictation is
  // idle, so the field re-enables under the cursor and the user can type
  // the next question immediately.
  useEffect(() => {
    if (!isStreaming && !speech.isListening) {
      inputRef.current?.focus();
    }
  }, [isStreaming, speech.isListening]);

  const trimmed = draft.trim();
  const canSend =
    trimmed.length > 0 && !isStreaming && !speech.isListening;
  const micDisabled = isStreaming || speech.error !== null;

  async function toggleMic() {
    if (speech.isListening) {
      await speech.stop();
      return;
    }
    baseDraftRef.current = draft;
    await speech.start();
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    await sendMessage(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();
    if (canSend) {
      void sendMessage(trimmed);
    }
  }

  async function sendMessage(text: string) {
    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content: text,
    };
    const assistantId = newId();
    // Anchors every timing field on this message (and every
    // `ToolCall.elapsedMs` / `stepMs`): the moment the user hit send,
    // captured once so the end-to-end latency shown in the trace
    // dialog (`finishedAt - requestStartedAt`) covers the full round
    // trip, not just time-in-stream.
    const requestStartedAt = Date.now();
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      reasoning: [],
      streaming: true,
      requestStartedAt,
    };

    // Snapshot history BEFORE the dispatch -- `state.messages` from this
    // closure is the pre-dispatch value, and we add the new user turn
    // ourselves to keep the wire payload aligned with what the user
    // actually saw on screen at submit time.
    const history: StreamMessage[] = [
      ...state.messages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: text },
    ];

    dispatch({ type: "add", message: userMessage });
    dispatch({ type: "add", message: assistantMessage });
    setDraft("");
    setIsStreaming(true);

    // Client-side trace timing (no backend timestamp exists per tool
    // call): `lastMilestoneTime` anchors `stepMs` as the gap since the
    // previous *milestone* -- a reasoning frame OR a tool call, in
    // whichever order they actually streamed -- not just the previous
    // tool call. Without this, a tool call's `stepMs` would always
    // equal its own `elapsedMs` for the first tool in the turn (no
    // earlier tool to diff against), making the swim lane's "Thinking"
    // segment collapse to 0ms even when the model visibly reasoned for
    // a while first: the whole gap would get misattributed as that
    // tool's own duration instead. Reasoning frames (including the
    // transient placeholder) update the same clock so "Thinking" ends
    // at the last reasoning frame actually seen, and each tool's
    // `stepMs` reflects only the gap since that point. Both are
    // `Date.now()`-based so they share the same epoch as
    // `requestStartedAt` / `firstAnswerAt` / `finishedAt` for the swim
    // lane timeline. `firstAnswerSeen` fires `firstAnswerAt` exactly
    // once per turn. All local to this call, not refs, since each
    // submit gets its own fresh clock.
    let lastMilestoneTime = requestStartedAt;
    let firstAnswerSeen = false;

    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      for await (const ev of streamChat(history, {
        // Continue the active thread when one exists; `null` starts a
        // fresh conversation -- the backend mints the id and returns it
        // on the terminal `conversation` control frame, surfaced via
        // `onConversationId` below.
        conversationId: state.conversationId,
        signal: controller.signal,
        // Record the backend-resolved id so the next turn appends to
        // the same conversation instead of starting another.
        onConversationId: (conversationId) => {
          dispatch({ type: "set_conversation_id", conversationId });
        },
      })) {
        switch (ev.channel) {
          case "answer":
            if (!firstAnswerSeen) {
              firstAnswerSeen = true;
              dispatch({
                type: "set_trace_timing",
                id: assistantId,
                patch: { firstAnswerAt: Date.now() },
              });
            }
            dispatch({
              type: "append_answer",
              id: assistantId,
              chunk: ev.content,
            });
            break;
          case "reasoning":
            // Every reasoning frame (including the placeholder) is a
            // timing milestone -- see `lastMilestoneTime` above --
            // marked before the dispatch below. A `placeholder`-marked
            // frame is the transient retrieval narration: it still
            // routes to the placeholder slot (shown only until real
            // reasoning lands) instead of the reasoning stream, so it
            // is dropped the instant a native frame arrives.
            lastMilestoneTime = Date.now();
            if (ev.metadata.code === GROUNDING_REJECTED_CODE) {
              dispatch({ type: "mark_grounding_rejected", id: assistantId });
            }
            if (ev.metadata.placeholder === true) {
              dispatch({
                type: "set_reasoning_placeholder",
                id: assistantId,
                text: ev.content,
              });
            } else {
              dispatch({
                type: "append_reasoning",
                id: assistantId,
                chunk: ev.content,
              });
            }
            break;
          case "error": {
            const code = ev.metadata.code;
            dispatch({
              type: "set_error",
              id: assistantId,
              error: ev.content,
              ...(typeof code === "string" ? { code } : {}),
            });
            break;
          }
          case "citation": {
            const citation = parseCitation(ev.metadata);
            if (citation !== null) {
              dispatch({
                type: "append_citation",
                id: assistantId,
                citation,
              });
            }
            break;
          }
          case "tool": {
            const now = Date.now();
            const elapsedMs = now - requestStartedAt;
            const stepMs = now - lastMilestoneTime;
            lastMilestoneTime = now;
            dispatch({
              type: "append_tool_call",
              id: assistantId,
              toolCall: {
                ...parseToolCall(ev.content, ev.metadata),
                elapsedMs,
                stepMs,
              },
            });
            break;
          }
        }
      }
      dispatch({
        type: "set_trace_timing",
        id: assistantId,
        patch: { finishedAt: Date.now() },
      });
      dispatch({ type: "finish_stream", id: assistantId });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User-initiated cancel -- keep whatever content streamed in,
        // mark the message done, do NOT surface an error toast.
        dispatch({
          type: "set_trace_timing",
          id: assistantId,
          patch: { finishedAt: Date.now() },
        });
        dispatch({ type: "finish_stream", id: assistantId });
      } else {
        const message = err instanceof Error ? err.message : String(err);
        dispatch({ type: "set_error", id: assistantId, error: message });
      }
    } finally {
      controllerRef.current = null;
      setIsStreaming(false);
    }
  }

  function handleCancel() {
    controllerRef.current?.abort();
  }

  function handleClear() {
    dispatch({ type: "reset" });
  }

  const clearDisabled = isStreaming || state.messages.length === 0;

  const micLabel =
    speech.error !== null
      ? `Microphone unavailable: ${speech.error}`
      : speech.isListening
        ? "Stop dictation"
        : "Start dictation";
  const micTitle =
    speech.error ?? (speech.isListening ? "Stop dictation" : "Start dictation");

  // Send a prompt queued from outside the composer (empty-state suggestion
  // cards) once no stream is in flight.
  const pendingPrompt = state.pendingPrompt;
  useEffect(() => {
    if (pendingPrompt === null || isStreaming) return;
    dispatch({ type: "consume_prompt" });
    void sendMessage(pendingPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sendMessage is recreated every render; only a new prompt should trigger a send.
  }, [pendingPrompt, isStreaming]);

  return (
    <>
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        data-testid="message-input"
        className={styles.form}
      >
        <label htmlFor="message-input-field" className={styles.label}>
          Message
        </label>
        <textarea
          ref={inputRef}
          id="message-input-field"
          rows={1}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type a message…"
          autoComplete="off"
          disabled={isStreaming || speech.isListening}
          className={styles.field}
        />
        <Button
          appearance="subtle"
          shape="circular"
          type="button"
          onClick={handleClear}
          disabled={clearDisabled}
          aria-label="New conversation"
          title="Clear conversation"
          data-testid="message-input-clear"
          icon={<Broom24Regular />}
          className={styles.mic}
        />
        <ToggleButton
          appearance="subtle"
          shape="circular"
          checked={speech.isListening}
          onClick={() => {
            void toggleMic();
          }}
          disabled={micDisabled}
          aria-label={micLabel}
          title={micTitle}
          data-testid="message-input-mic"
          icon={
            speech.isListening ? <MicOff24Regular /> : <Mic24Regular />
          }
          className={styles.mic}
        />
        {isStreaming ? (
          <Button
            appearance="primary"
            shape="circular"
            type="button"
            onClick={handleCancel}
            aria-label="Cancel"
            title="Stop generating"
            data-testid="message-input-cancel"
            icon={<Stop24Regular />}
            className={styles.send}
          />
        ) : (
          <Button
            appearance="primary"
            shape="circular"
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            title="Send"
            icon={<Send24Regular />}
            className={styles.send}
          />
        )}
      </form>
    </>
  );
}
