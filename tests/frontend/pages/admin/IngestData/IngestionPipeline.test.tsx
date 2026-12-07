/**
 * Vitest suite for the animated ingestion tracker component: filters,
 * retry wiring, paging, and the one-off celebration when a document
 * finishes indexing while on screen.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { DocumentIngestionStatus } from "@/models/admin";
import type { IngestionStage } from "@/models/status";
import { IngestionPipeline } from "@/pages/admin/IngestData/IngestionPipeline";
import {
  LocalPhase,
  type PipelineItem,
} from "@/pages/admin/IngestData/pipelineView";

function item(
  key: string,
  stage: IngestionStage | null,
  overrides: Partial<PipelineItem> = {},
): PipelineItem {
  const record: DocumentIngestionStatus = {
    filename: `${key}.pdf`,
    size_bytes: 10,
    last_modified: null,
    stage,
    ingestion_job_id: "abcdef0123456789",
    updated_at: null,
    chunk_count: null,
    attempt: null,
    max_attempts: null,
    failed_stage: null,
    error: null,
  };
  return {
    key,
    title: `${key}.pdf`,
    subtitle: null,
    isUrl: false,
    filename: `${key}.pdf`,
    sizeBytes: 10,
    local: null,
    localError: null,
    retryable: false,
    record,
    ...overrides,
  };
}

function renderPipeline(
  items: PipelineItem[],
  onRetry: (key: string) => void = vi.fn(),
): ReturnType<typeof render> {
  return render(
    <IngestionPipeline items={items} loadError={null} live={false} onRetry={onRetry} />,
  );
}

describe("IngestionPipeline", () => {
  it("counts and filters documents by bucket", () => {
    renderPipeline([
      item("a", "embedding"),
      item("b", "indexed"),
      item("c", "empty"),
    ]);

    expect(screen.getByTestId("pipeline-filter-all")).toHaveTextContent("3");
    expect(screen.getByTestId("pipeline-filter-in_flight")).toHaveTextContent("1");
    expect(screen.getByTestId("pipeline-filter-indexed")).toHaveTextContent("1");
    expect(screen.getByTestId("pipeline-filter-attention")).toHaveTextContent("1");

    fireEvent.click(screen.getByTestId("pipeline-filter-indexed"));

    expect(screen.getByTestId("pipeline-filter-indexed")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("pipeline-item-b")).toBeInTheDocument();
    expect(screen.queryByTestId("pipeline-item-a")).toBeNull();
    expect(screen.queryByTestId("pipeline-item-c")).toBeNull();
  });

  it("exposes each station's state accessibly", () => {
    renderPipeline([item("a", "embedding")]);

    const card = screen.getByTestId("pipeline-item-a");
    expect(card).toHaveAttribute("data-inflight", "true");
    expect(
      within(card).getByLabelText("Doc Intelligence: done"),
    ).toBeInTheDocument();
    expect(within(card).getByLabelText("Embed: in progress")).toBeInTheDocument();
    expect(within(card).getByLabelText("Index: not started")).toBeInTheDocument();
  });

  it("fires onRetry with the card key for retryable failures", () => {
    const onRetry = vi.fn();
    renderPipeline(
      [
        item("a", null, {
          record: null,
          local: LocalPhase.Failed,
          localError: "uploadDocument: request failed with status 503",
          retryable: true,
        }),
      ],
      onRetry,
    );

    expect(screen.getByTestId("pipeline-error-a")).toHaveTextContent(/503/);
    fireEvent.click(screen.getByTestId("pipeline-retry-a"));

    expect(onRetry).toHaveBeenCalledWith("a");
  });

  it("pages long histories behind a show-more button", () => {
    const items = Array.from({ length: 13 }, (_, i) =>
      item(`d${i.toString()}`, "indexed"),
    );
    renderPipeline(items);

    expect(screen.getAllByTestId(/^pipeline-item-/)).toHaveLength(10);
    fireEvent.click(screen.getByTestId("pipeline-show-more"));
    expect(screen.getAllByTestId(/^pipeline-item-/)).toHaveLength(13);
  });

  it("celebrates once when a document finishes indexing on screen", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = renderPipeline([item("a", "indexing")]);
      expect(screen.getByTestId("pipeline-item-a")).toHaveAttribute(
        "data-celebrate",
        "false",
      );

      rerender(
        <IngestionPipeline
          items={[item("a", "indexed")]}
          loadError={null}
          live={false}
          onRetry={vi.fn()}
        />,
      );
      expect(screen.getByTestId("pipeline-item-a")).toHaveAttribute(
        "data-celebrate",
        "true",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("colours each connector by the station it leads into, not the card", () => {
    renderPipeline([
      item("empty", "empty"),
      item("retry", "failed", {
        record: {
          ...item("retry", "failed").record!,
          failed_stage: "embedding",
          attempt: 1,
          max_attempts: 5,
        },
      }),
    ]);

    const connectorInto = (key: string, station: string): string | null =>
      screen
        .getByTestId(`pipeline-station-${key}-${station}`)
        .querySelector("span[aria-hidden='true'][data-state]")
        ?.getAttribute("data-state") ?? null;

    // No text found: extraction succeeded, only the hop into Chunk is amber.
    expect(connectorInto("empty", "extract")).toBe("done");
    expect(connectorInto("empty", "chunk")).toBe("warning");
    expect(connectorInto("empty", "embed")).toBe("empty");
    // Retrying at Embed: earlier hops stay green.
    expect(connectorInto("retry", "chunk")).toBe("done");
    expect(connectorInto("retry", "embed")).toBe("warning");
  });

  it("does not celebrate documents that were already indexed", () => {
    renderPipeline([item("a", "indexed")]);

    expect(screen.getByTestId("pipeline-item-a")).toHaveAttribute(
      "data-celebrate",
      "false",
    );
  });

  it("starts collapsed: only the status row is visible", () => {
    renderPipeline([item("a", "embedding")]);

    const toggle = screen.getByTestId("pipeline-toggle-a");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("pipeline-details-a")).not.toBeVisible();
    expect(screen.getByTestId("pipeline-label-a")).toBeVisible();
    expect(screen.getByTestId("pipeline-label-a")).toHaveTextContent(/^Embedding/);
    expect(toggle.getAttribute("aria-controls")).toBe(
      screen.getByTestId("pipeline-details-a").id,
    );
  });

  it("expands a card on click and keeps it open across status refreshes", () => {
    const { rerender } = renderPipeline([item("a", "embedding"), item("b", "indexed")]);

    fireEvent.click(screen.getByTestId("pipeline-toggle-a"));

    expect(screen.getByTestId("pipeline-toggle-a")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("pipeline-details-a")).toBeVisible();
    expect(screen.getByTestId("pipeline-details-b")).not.toBeVisible();

    rerender(
      <IngestionPipeline
        items={[item("a", "indexing"), item("b", "indexed")]}
        loadError={null}
        live={true}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByTestId("pipeline-details-a")).toBeVisible();

    fireEvent.click(screen.getByTestId("pipeline-toggle-a"));
    expect(screen.getByTestId("pipeline-details-a")).not.toBeVisible();
  });

  it("expands and collapses every shown card at once", () => {
    renderPipeline([item("a", "embedding"), item("b", "indexed")]);
    const toggleAll = screen.getByTestId("pipeline-toggle-all");
    expect(toggleAll).toHaveTextContent("Expand all");

    fireEvent.click(toggleAll);
    expect(screen.getByTestId("pipeline-details-a")).toBeVisible();
    expect(screen.getByTestId("pipeline-details-b")).toBeVisible();
    expect(toggleAll).toHaveTextContent("Collapse all");

    fireEvent.click(toggleAll);
    expect(screen.getByTestId("pipeline-details-a")).not.toBeVisible();
    expect(screen.getByTestId("pipeline-details-b")).not.toBeVisible();
  });

  it("keeps Retry reachable while the card is collapsed", () => {
    renderPipeline([
      item("a", null, {
        record: null,
        local: LocalPhase.Failed,
        localError: "boom",
        retryable: true,
      }),
    ]);

    expect(screen.getByTestId("pipeline-details-a")).not.toBeVisible();
    expect(screen.getByTestId("pipeline-retry-a")).toBeVisible();
  });

  it("uses a singular caption for a one-chunk document", () => {
    renderPipeline([
      item("a", "indexed", {
        record: { ...item("a", "indexed").record!, chunk_count: 1 },
      }),
    ]);

    expect(
      within(screen.getByTestId("pipeline-station-a-chunk")).getByText("1 chunk"),
    ).toBeInTheDocument();
  });
});
