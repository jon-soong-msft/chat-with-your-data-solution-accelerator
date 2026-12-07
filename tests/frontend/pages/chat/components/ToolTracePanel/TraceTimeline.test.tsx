/**
 * Vitest coverage for the swim-lane timeline logic + rendering:
 * `buildTraceLanes`, `totalDurationMs`, `formatDuration`,
 * `formatToolArguments`, and `<TraceTimeline>` itself.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import {
  buildTraceLanes,
  formatDuration,
  formatToolArguments,
  totalDurationMs,
  TraceTimeline,
} from "@/pages/chat/components/ToolTracePanel/TraceTimeline";
import type { ChatMessage, ToolCall } from "@/models/chat";

const REQUEST_STARTED_AT = 1_000_000;

const kbCall: ToolCall = {
  id: "call-kb",
  name: "search_knowledge_base",
  arguments: '{"query":"leave policy"}',
  elapsedMs: 600,
  stepMs: 600,
};
const webCall: ToolCall = {
  id: "call-web",
  name: "web_search",
  arguments: "",
  elapsedMs: 1100,
  stepMs: 500,
};

function finishedMessage(): ChatMessage {
  return {
    id: "m1",
    role: "assistant",
    content: "answer",
    toolCalls: [kbCall, webCall],
    requestStartedAt: REQUEST_STARTED_AT,
    firstAnswerAt: REQUEST_STARTED_AT + 1300,
    finishedAt: REQUEST_STARTED_AT + 1800,
  };
}

describe("buildTraceLanes", () => {
  it("returns [] when the message has no requestStartedAt", () => {
    const message: ChatMessage = { id: "m1", role: "assistant", content: "" };
    expect(buildTraceLanes(message)).toEqual([]);
  });

  it("builds Thinking / tool / Finalizing / Generating answer lanes in chronological order", () => {
    const lanes = buildTraceLanes(finishedMessage());
    // webCall ends at 1100ms, firstAnswerAt is at 1300ms -- a real
    // 200ms gap, so a "finalizing" lane fills it.
    expect(lanes.map((lane) => lane.id)).toEqual([
      "thinking",
      "call-kb",
      "call-web",
      "finalizing",
      "answer",
    ]);
    expect(lanes.map((lane) => lane.kind)).toEqual([
      "thinking",
      "tool",
      "tool",
      "finalizing",
      "answer",
    ]);
  });

  it("positions the Thinking lane from 0 to the first tool call's start", () => {
    const thinking = buildTraceLanes(finishedMessage())[0]!;
    expect(thinking.startMs).toBe(0);
    // kbCall.elapsedMs(600) - kbCall.stepMs(600) = 0
    expect(thinking.endMs).toBe(0);
  });

  it("positions each tool lane by elapsedMs - stepMs .. elapsedMs", () => {
    const lanes = buildTraceLanes(finishedMessage());
    const kbLane = lanes.find((lane) => lane.id === "call-kb")!;
    const webLane = lanes.find((lane) => lane.id === "call-web")!;
    expect(kbLane.startMs).toBe(0);
    expect(kbLane.endMs).toBe(600);
    expect(webLane.startMs).toBe(600);
    expect(webLane.endMs).toBe(1100);
  });

  it("positions the Generating answer lane from firstAnswerAt to finishedAt", () => {
    const lanes = buildTraceLanes(finishedMessage());
    const answerLane = lanes.find((lane) => lane.id === "answer")!;
    expect(answerLane.startMs).toBe(1300);
    expect(answerLane.endMs).toBe(1800);
  });

  it("omits the Generating answer lane when no answer token has arrived yet", () => {
    const { firstAnswerAt: _firstAnswerAt, finishedAt: _finishedAt, ...rest } =
      finishedMessage();
    const lanes = buildTraceLanes(rest);
    expect(lanes.some((lane) => lane.id === "answer")).toBe(false);
  });

  it("leaves the Generating answer lane open (endMs null) while still streaming", () => {
    const { finishedAt: _finishedAt, ...rest } = finishedMessage();
    const message: ChatMessage = { ...rest, streaming: true };
    const answerLane = buildTraceLanes(message).find(
      (lane) => lane.id === "answer",
    )!;
    expect(answerLane.endMs).toBeNull();
  });

  it("leaves the Thinking lane open when no tool call or answer has happened yet", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "",
      streaming: true,
      requestStartedAt: REQUEST_STARTED_AT,
    };
    const thinking = buildTraceLanes(message)[0]!;
    expect(thinking.endMs).toBeNull();
  });

  it("includes tool calls even with no answer yet (still thinking/calling tools)", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "",
      streaming: true,
      requestStartedAt: REQUEST_STARTED_AT,
      toolCalls: [kbCall],
    };
    const lanes = buildTraceLanes(message);
    expect(lanes.map((lane) => lane.id)).toEqual(["thinking", "call-kb"]);
  });
});

describe("buildTraceLanes 'Finalizing answer' lane", () => {
  it("fills the real gap between the last tool call's end and the first answer token", () => {
    const lanes = buildTraceLanes(finishedMessage());
    const finalizing = lanes.find((lane) => lane.id === "finalizing")!;
    // webCall ends at 1100ms; firstAnswerAt is at 1300ms.
    expect(finalizing.startMs).toBe(1100);
    expect(finalizing.endMs).toBe(1300);
  });

  it("is omitted when the answer starts immediately after the last tool call (no gap)", () => {
    const message: ChatMessage = {
      ...finishedMessage(),
      firstAnswerAt: REQUEST_STARTED_AT + webCall.elapsedMs,
    };
    const lanes = buildTraceLanes(message);
    expect(lanes.some((lane) => lane.id === "finalizing")).toBe(false);
  });

  it("is omitted when there are no tool calls (the gap is already inside Thinking)", () => {
    const { toolCalls: _toolCalls, ...rest } = finishedMessage();
    const lanes = buildTraceLanes(rest);
    expect(lanes.some((lane) => lane.id === "finalizing")).toBe(false);
    // The whole pre-answer time is attributed to "Thinking" instead.
    const thinking = lanes[0]!;
    expect(thinking.endMs).toBe(1300);
  });

  it("is omitted while still streaming with no answer token yet (nothing to fill a gap up to)", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "",
      streaming: true,
      requestStartedAt: REQUEST_STARTED_AT,
      toolCalls: [kbCall],
    };
    const lanes = buildTraceLanes(message);
    expect(lanes.some((lane) => lane.id === "finalizing")).toBe(false);
  });
});

describe("totalDurationMs", () => {
  it("returns the full round trip once finished", () => {
    expect(totalDurationMs(finishedMessage())).toBe(1800);
  });

  it("returns null while still streaming (no finishedAt)", () => {
    const { finishedAt: _finishedAt, ...message } = finishedMessage();
    expect(totalDurationMs(message)).toBeNull();
  });

  it("returns null when there is no timing data at all", () => {
    const message: ChatMessage = { id: "m1", role: "assistant", content: "" };
    expect(totalDurationMs(message)).toBeNull();
  });
});

describe("formatDuration", () => {
  it("formats sub-second durations in milliseconds", () => {
    expect(formatDuration(0)).toBe("0ms");
    expect(formatDuration(999)).toBe("999ms");
  });

  it("formats durations of one second or more in seconds, one decimal", () => {
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(12936)).toBe("12.9s");
  });

  it("clamps negative / non-finite input to 0ms", () => {
    expect(formatDuration(-50)).toBe("0ms");
    expect(formatDuration(Number.NaN)).toBe("0ms");
  });
});

describe("formatToolArguments", () => {
  it("returns an empty string unchanged", () => {
    expect(formatToolArguments("")).toBe("");
  });

  it("pretty-prints a JSON object with 2-space indentation", () => {
    expect(formatToolArguments('{"a":1}')).toBe('{\n  "a": 1\n}');
  });

  it("returns non-JSON input verbatim", () => {
    expect(formatToolArguments("plain text")).toBe("plain text");
  });
});

describe("<TraceTimeline>", () => {
  function renderTimeline(message: ChatMessage) {
    return render(
      <FluentProvider theme={webLightTheme}>
        <TraceTimeline message={message} />
      </FluentProvider>,
    );
  }

  it("renders a fallback message when there is no timing data", () => {
    const message: ChatMessage = { id: "m1", role: "assistant", content: "" };
    renderTimeline(message);
    expect(screen.getByText("No timing data for this turn.")).toBeInTheDocument();
  });

  it("renders one lane row per phase with its duration", () => {
    renderTimeline(finishedMessage());

    expect(screen.getByTestId("trace-lane-m1-thinking")).toHaveTextContent(
      "Thinking",
    );
    expect(
      screen.getByTestId("trace-lane-duration-m1-thinking"),
    ).toHaveTextContent("0ms");

    expect(screen.getByTestId("trace-lane-m1-call-kb")).toHaveTextContent(
      "search_knowledge_base",
    );
    expect(
      screen.getByTestId("trace-lane-duration-m1-call-kb"),
    ).toHaveTextContent("600ms");

    expect(screen.getByTestId("trace-lane-m1-call-web")).toHaveTextContent(
      "web_search",
    );
    expect(
      screen.getByTestId("trace-lane-duration-m1-call-web"),
    ).toHaveTextContent("500ms");

    expect(screen.getByTestId("trace-lane-m1-answer")).toHaveTextContent(
      "Generating answer",
    );
    expect(
      screen.getByTestId("trace-lane-duration-m1-answer"),
    ).toHaveTextContent("500ms");
  });

  it("shows the tool call's pretty-printed arguments under its lane", () => {
    renderTimeline(finishedMessage());
    const lane = screen.getByTestId("trace-lane-m1-call-kb");
    expect(lane.querySelector("pre")?.textContent).toContain('"query"');
  });

  it("omits the arguments block for a tool call with no arguments", () => {
    renderTimeline(finishedMessage());
    const lane = screen.getByTestId("trace-lane-m1-call-web");
    expect(lane.querySelector("pre")).toBeNull();
  });

  it("renders the Finalizing answer lane for the gap after the last tool call", () => {
    renderTimeline(finishedMessage());
    expect(screen.getByTestId("trace-lane-m1-finalizing")).toHaveTextContent(
      "Finalizing answer",
    );
    expect(
      screen.getByTestId("trace-lane-duration-m1-finalizing"),
    ).toHaveTextContent("200ms");
  });

  it("shows 'In progress…' for an open (still-running) lane", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "",
      streaming: true,
      requestStartedAt: REQUEST_STARTED_AT,
    };
    renderTimeline(message);
    expect(
      screen.getByTestId("trace-lane-duration-m1-thinking"),
    ).toHaveTextContent("In progress\u2026");
  });
});
