/**
 * Animated "swim lane" timeline rendered inside the `<ToolTracePanel>`
 * trace dialog -- one horizontal lane per phase of the turn
 * ("Thinking", one lane per tool call, "Generating answer"), each
 * positioned and sized along a shared time axis (0 .. now-or-finished)
 * so the relative weight of each phase is visible at a glance, like a
 * waterfall / Gantt view. Every timestamp is `Date.now()` captured
 * client-side in `MessageInput.sendMessage` -- there is no backend
 * span/trace id to pull real server-side timing from -- so lane
 * boundaries are an approximation of wall-clock activity, not an
 * isolated per-call server duration.
 *
 * A lane whose `endMs` is still `null` (the turn hasn't reached that
 * milestone yet) renders as an "open" bar stretched to the current
 * instant with a diagonal-stripe animation, reading as "still running"
 * without needing a polling timer -- ordinary re-renders triggered by
 * the next SSE frame are enough to advance it.
 */
import type { ChatMessage } from "@/models/chat";
import styles from "./TraceTimeline.module.css";

export type TraceLaneKind = "thinking" | "tool" | "finalizing" | "answer";

export interface TraceLane {
  id: string;
  label: string;
  kind: TraceLaneKind;
  /** Offset in ms from `message.requestStartedAt`. */
  startMs: number;
  /** Offset in ms from `message.requestStartedAt`, or `null` while
   * this phase hasn't finished yet. */
  endMs: number | null;
}

/**
 * Pretty-print a tool call's raw argument payload when it parses as
 * JSON (the common case for function-call arguments), otherwise
 * return the raw string verbatim so a non-JSON payload still renders
 * instead of being dropped.
 */
export function formatToolArguments(args: string): string {
  if (args.length === 0) return "";
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
}

/** Format a millisecond duration as `"123ms"` below one second, else
 * `"1.2s"`. Negative / non-finite input (clock skew, a malformed
 * fixture) renders as `"0ms"` rather than a confusing negative value. */
export function formatDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (safeMs < 1000) return `${safeMs}ms`;
  return `${(safeMs / 1000).toFixed(1)}s`;
}

/**
 * Derive the swim lanes for one assistant message. Returns `[]` when
 * `requestStartedAt` is absent (a history-loaded message carries no
 * timing data -- in practice `toolCalls` is also absent/empty for
 * those, so `<ToolTracePanel>` never reaches this call).
 *
 * Lane order mirrors the turn's actual chronology: "Thinking" always
 * starts at offset 0 and ends at whichever milestone comes first (the
 * first tool call, else the first answer token, else stays open);
 * each tool call is its own lane positioned by
 * `elapsedMs - stepMs .. elapsedMs`. There is no SSE event for "the
 * model finished reading tool results and started composing the
 * answer" -- only the discrete milestones above and the eventual
 * first `answer` token -- so a real gap commonly opens up between the
 * last tool call's end and that first answer token (further model
 * inference with no visible output yet). Rather than leaving that gap
 * as unlabeled blank track space before "Generating answer", an
 * explicit "Finalizing answer" lane is inserted to cover it whenever
 * it is non-trivial, so every millisecond of the turn's total duration
 * is accounted for by a named lane. "Generating answer" itself spans
 * the first answer token to the stream's finish (or stays open while
 * still streaming).
 */
export function buildTraceLanes(message: ChatMessage): TraceLane[] {
  const start = message.requestStartedAt;
  if (start === undefined) return [];

  const toolCalls = message.toolCalls ?? [];
  const lanes: TraceLane[] = [];

  const firstToolCall = toolCalls[0];
  const firstToolStartMs =
    firstToolCall !== undefined
      ? firstToolCall.elapsedMs - firstToolCall.stepMs
      : undefined;
  const firstAnswerMs =
    message.firstAnswerAt !== undefined
      ? message.firstAnswerAt - start
      : undefined;
  const finishedMs =
    message.finishedAt !== undefined ? message.finishedAt - start : null;

  const thinkingEndMs = firstToolStartMs ?? firstAnswerMs ?? finishedMs;
  lanes.push({
    id: "thinking",
    label: "Thinking",
    kind: "thinking",
    startMs: 0,
    endMs: thinkingEndMs,
  });

  for (const toolCall of toolCalls) {
    lanes.push({
      id: toolCall.id,
      label: toolCall.name,
      kind: "tool",
      startMs: toolCall.elapsedMs - toolCall.stepMs,
      endMs: toolCall.elapsedMs,
    });
  }

  if (firstAnswerMs !== undefined) {
    const lastToolCall = toolCalls[toolCalls.length - 1];
    // Last known milestone before the answer started: the last tool
    // call's end if any ran, else the end of "Thinking" (which, with
    // no tool calls, already equals `firstAnswerMs` -- so the gap
    // computed below is naturally zero and no lane is added).
    const lastMilestoneMs = lastToolCall?.elapsedMs ?? thinkingEndMs ?? 0;
    if (firstAnswerMs > lastMilestoneMs) {
      lanes.push({
        id: "finalizing",
        label: "Finalizing answer",
        kind: "finalizing",
        startMs: lastMilestoneMs,
        endMs: firstAnswerMs,
      });
    }
    lanes.push({
      id: "answer",
      label: "Generating answer",
      kind: "answer",
      startMs: firstAnswerMs,
      endMs: finishedMs,
    });
  }

  return lanes;
}

/** End-to-end latency for the dialog header: the full round trip from
 * send to finish. `null` while still streaming (no `finishedAt` yet)
 * or for a message with no timing data. */
export function totalDurationMs(message: ChatMessage): number | null {
  if (message.requestStartedAt === undefined) return null;
  if (message.finishedAt === undefined) return null;
  return message.finishedAt - message.requestStartedAt;
}

export interface TraceTimelineProps {
  message: ChatMessage;
}

export function TraceTimeline({ message }: TraceTimelineProps) {
  const lanes = buildTraceLanes(message);

  if (lanes.length === 0) {
    return <p className={styles.empty}>No timing data for this turn.</p>;
  }

  const start = message.requestStartedAt ?? 0;
  const nowMs =
    message.finishedAt !== undefined
      ? message.finishedAt - start
      : Date.now() - start;
  const denominator = nowMs > 0 ? nowMs : 1;

  const toolCallsById = new Map(
    (message.toolCalls ?? []).map((toolCall) => [toolCall.id, toolCall]),
  );

  return (
    <div className={styles.timeline} data-testid={`trace-timeline-${message.id}`}>
      {lanes.map((lane) => {
        const open = lane.endMs === null;
        const end = lane.endMs ?? nowMs;
        const leftPct = (lane.startMs / denominator) * 100;
        // Floor the width so a near-zero-duration lane still renders
        // as a visible sliver instead of disappearing entirely.
        const widthPct = Math.max(
          ((end - lane.startMs) / denominator) * 100,
          0.6,
        );
        const toolCall = toolCallsById.get(lane.id);
        return (
          <div
            key={lane.id}
            className={styles.lane}
            data-testid={`trace-lane-${message.id}-${lane.id}`}
          >
            <div className={styles.laneHeader}>
              <span className={styles.laneLabel}>{lane.label}</span>
              <span
                className={styles.laneDuration}
                data-testid={`trace-lane-duration-${message.id}-${lane.id}`}
              >
                {open ? "In progress\u2026" : formatDuration(end - lane.startMs)}
              </span>
            </div>
            <div className={styles.track}>
              <div
                className={`${styles.bar} ${styles[lane.kind]} ${
                  open ? styles.open : ""
                }`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              />
            </div>
            {toolCall !== undefined && toolCall.arguments.length > 0 && (
              <pre className={styles.arguments}>
                {formatToolArguments(toolCall.arguments)}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}
