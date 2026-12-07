/**
 * "Show traces" trigger + popup for one assistant turn. Clicking the
 * trigger opens a Fluent v9 `<Dialog>` containing an animated
 * swim-lane `<TraceTimeline>` -- "Thinking", one lane per tool call
 * (AI Search / knowledge-base retrieval, web search, etc.), and
 * "Generating answer" -- positioned along a shared time axis, plus
 * the end-to-end latency (the full round trip from when the user sent
 * the message to when the answer finished streaming) in the dialog
 * title.
 *
 * While the owning message is still streaming, the trigger shows a
 * pulsing "live" indicator; an already-open dialog keeps animating as
 * new `tool` / `answer` SSE frames land, via ordinary React
 * re-renders (no polling timer).
 *
 * Empty / absent `toolCalls` short-circuits to `null` so the trigger
 * adds zero DOM noise to messages that invoked no tools.
 */
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
} from "@fluentui/react-components";
import type { ChatMessage } from "@/models/chat";
import { formatDuration, totalDurationMs, TraceTimeline } from "./TraceTimeline";
import styles from "./ToolTracePanel.module.css";

export interface ToolTracePanelProps {
  message: ChatMessage;
}

export function ToolTracePanel({ message }: ToolTracePanelProps) {
  const [open, setOpen] = useState(false);
  const toolCalls = message.toolCalls ?? [];

  if (toolCalls.length === 0) return null;

  const streaming = message.streaming === true;
  const total = totalDurationMs(message);
  const totalLabel =
    total !== null
      ? `${formatDuration(total)} total`
      : streaming
        ? "In progress\u2026"
        : "";

  return (
    <Dialog
      open={open}
      onOpenChange={(_event, data) => {
        setOpen(data.open);
      }}
    >
      <DialogTrigger disableButtonEnhancement>
        <button
          type="button"
          className={styles.toggle}
          data-testid={`tool-trace-toggle-${message.id}`}
        >
          <span className={styles.toggleLabel}>
            {`Show traces (${toolCalls.length})`}
          </span>
          {streaming && (
            <span
              className={styles.liveDots}
              aria-hidden="true"
              data-testid={`tool-trace-live-${message.id}`}
            >
              <span />
              <span />
              <span />
            </span>
          )}
        </button>
      </DialogTrigger>
      <DialogSurface data-testid={`tool-trace-dialog-${message.id}`}>
        <DialogBody>
          <DialogTitle
            action={
              totalLabel.length > 0 ? (
                <span
                  className={styles.totalDuration}
                  data-testid={`tool-trace-total-${message.id}`}
                >
                  {totalLabel}
                </span>
              ) : null
            }
          >
            Trace
          </DialogTitle>
          <DialogContent>
            <TraceTimeline message={message} />
          </DialogContent>
          <DialogActions>
            <DialogTrigger disableButtonEnhancement action="close">
              <Button appearance="secondary">Close</Button>
            </DialogTrigger>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

