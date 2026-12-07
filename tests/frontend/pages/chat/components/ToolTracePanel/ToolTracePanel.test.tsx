/**
 * Vitest coverage for `<ToolTracePanel>` -- the "Show traces" trigger
 * that opens a dialog containing the animated swim-lane timeline. The
 * swim-lane rendering itself (`<TraceTimeline>`) has its own test
 * file; this suite covers the trigger button, the live indicator, the
 * dialog open/close wiring, and the end-to-end latency badge in the
 * dialog title.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { ToolTracePanel } from "@/pages/chat/components/ToolTracePanel/ToolTracePanel";
import type { ChatMessage, ToolCall } from "@/models/chat";

const REQUEST_STARTED_AT = 1_000_000;

const webSearch: ToolCall = {
  id: "call-1",
  name: "web_search",
  arguments: '{"query":"employee benefits policy"}',
  elapsedMs: 450,
  stepMs: 450,
};
const kbSearch: ToolCall = {
  id: "call-2",
  name: "search_knowledge_base",
  arguments: "",
  elapsedMs: 900,
  stepMs: 450,
};

function baseMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m1",
    role: "assistant",
    content: "answer",
    toolCalls: [webSearch, kbSearch],
    requestStartedAt: REQUEST_STARTED_AT,
    firstAnswerAt: REQUEST_STARTED_AT + 1200,
    finishedAt: REQUEST_STARTED_AT + 1600,
    ...overrides,
  };
}

/** `baseMessage` with `finishedAt` entirely absent (not set to
 * `undefined` -- `exactOptionalPropertyTypes` forbids that) and
 * `streaming: true`, for "still in progress" test cases. */
function streamingMessage(): ChatMessage {
  const { finishedAt: _finishedAt, ...rest } = baseMessage();
  return { ...rest, streaming: true };
}

function renderPanel(message: ChatMessage) {
  return render(
    <FluentProvider theme={webLightTheme}>
      <ToolTracePanel message={message} />
    </FluentProvider>,
  );
}

function toggleButton(messageId: string): HTMLButtonElement {
  return screen.getByTestId(
    `tool-trace-toggle-${messageId}`,
  ) as HTMLButtonElement;
}

describe("ToolTracePanel", () => {
  it("renders nothing when toolCalls is empty or absent", () => {
    renderPanel(baseMessage({ toolCalls: [] }));
    expect(screen.queryByTestId("tool-trace-toggle-m1")).toBeNull();
  });

  it("renders a 'Show traces (N)' trigger and no dialog until clicked", () => {
    renderPanel(baseMessage());
    expect(toggleButton("m1")).toHaveTextContent("Show traces (2)");
    expect(screen.queryByTestId("tool-trace-dialog-m1")).toBeNull();
  });

  it("opens the trace dialog when the trigger is clicked", () => {
    renderPanel(baseMessage());
    fireEvent.click(toggleButton("m1"));
    expect(screen.getByTestId("tool-trace-dialog-m1")).toBeInTheDocument();
    expect(screen.getByTestId("trace-timeline-m1")).toBeInTheDocument();
  });

  it("closes the dialog when the Close button is clicked", () => {
    renderPanel(baseMessage());
    fireEvent.click(toggleButton("m1"));
    expect(screen.getByTestId("tool-trace-dialog-m1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("tool-trace-dialog-m1")).toBeNull();
  });

  it("shows the end-to-end latency badge once the turn has finished", () => {
    renderPanel(baseMessage());
    fireEvent.click(toggleButton("m1"));
    expect(screen.getByTestId("tool-trace-total-m1")).toHaveTextContent(
      "1.6s total",
    );
  });

  it("shows 'In progress…' for the latency badge while still streaming", () => {
    renderPanel(streamingMessage());
    fireEvent.click(toggleButton("m1"));
    expect(screen.getByTestId("tool-trace-total-m1")).toHaveTextContent(
      "In progress\u2026",
    );
  });

  it("shows a live pulsing indicator on the trigger while streaming", () => {
    renderPanel(streamingMessage());
    expect(screen.getByTestId("tool-trace-live-m1")).toBeInTheDocument();
  });

  it("does not show the live indicator once the message has finished streaming", () => {
    renderPanel(baseMessage({ streaming: false }));
    expect(screen.queryByTestId("tool-trace-live-m1")).toBeNull();
  });
});

