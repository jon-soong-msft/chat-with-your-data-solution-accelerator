/**
 * Vitest suite for the pure pipeline-tracker view logic: stage ->
 * station mapping, session/record merging, filters, and formatting.
 */
import { describe, expect, it } from "vitest";
import type { DocumentIngestionStatus } from "@/models/admin";
import type { IngestionStage } from "@/models/status";
import {
  LocalPhase,
  StationState,
  TrackerFilter,
  TrackerTone,
  buildPipelineItems,
  describePipeline,
  formatAgo,
  matchesFilter,
  usesDocumentIntelligence,
  type LocalSubmission,
  type PipelineItem,
} from "@/pages/admin/IngestData/pipelineView";

function record(
  overrides: Partial<DocumentIngestionStatus> = {},
): DocumentIngestionStatus {
  return {
    filename: "doc.pdf",
    size_bytes: 10,
    last_modified: null,
    stage: null,
    ingestion_job_id: null,
    updated_at: null,
    chunk_count: null,
    attempt: null,
    max_attempts: null,
    failed_stage: null,
    error: null,
    ...overrides,
  };
}

function item(overrides: Partial<PipelineItem> = {}): PipelineItem {
  return {
    key: "k",
    title: "doc.pdf",
    subtitle: null,
    isUrl: false,
    filename: "doc.pdf",
    sizeBytes: 10,
    local: null,
    localError: null,
    retryable: false,
    record: null,
    ...overrides,
  };
}

function submission(overrides: Partial<LocalSubmission> = {}): LocalSubmission {
  return {
    id: "s1",
    isUrl: false,
    label: "doc.pdf",
    sizeBytes: 10,
    createdAt: 1,
    phase: LocalPhase.Sent,
    error: null,
    filename: "doc.pdf",
    retryable: false,
    ...overrides,
  };
}

const D = StationState.Done;
const P = StationState.Pending;

describe("describePipeline", () => {
  it.each<[IngestionStage, StationState[], string]>([
    ["queued", [D, StationState.Waiting, P, P, P], "Queued for processing"],
    ["downloading", [D, StationState.Preparing, P, P, P], "Downloading from storage"],
    ["extracting", [D, StationState.Active, P, P, P], "Reading with Document Intelligence"],
    ["chunking", [D, D, StationState.Active, P, P], "Chunking · 3 chunks"],
    ["embedding", [D, D, D, StationState.Active, P], "Embedding · 3 chunks"],
    ["indexing", [D, D, D, D, StationState.Active], "Indexing · 3 chunks"],
    ["indexed", [D, D, D, D, D], "Indexed · 3 chunks"],
    ["empty", [D, D, StationState.Warning, P, P], "No extractable text"],
  ])("maps %s onto the stations", (stage, stations, label) => {
    const view = describePipeline(
      item({ record: record({ stage, chunk_count: stage === "empty" ? 0 : 3 }) }),
    );
    expect(view.stations).toEqual(stations);
    expect(view.label).toBe(label);
  });

  it("labels plain-text extraction without Document Intelligence", () => {
    const view = describePipeline(
      item({ filename: "notes.txt", record: record({ stage: "extracting" }) }),
    );
    expect(view.label).toBe("Extracting text");
  });

  it("treats a failure with attempts left as a retrying warning", () => {
    const view = describePipeline(
      item({
        record: record({
          stage: "failed",
          failed_stage: "indexing",
          attempt: 2,
          max_attempts: 5,
        }),
      }),
    );
    expect(view.stations).toEqual([D, D, D, D, StationState.Warning]);
    expect(view.label).toBe("Attempt 2 of 5 failed at Index · retrying");
    expect(view.tone).toBe(TrackerTone.Warning);
    expect(view.inFlight).toBe(true);
  });

  it("treats a final failure as danger at the failing station", () => {
    const view = describePipeline(
      item({
        record: record({
          stage: "failed",
          failed_stage: "embedding",
          attempt: 5,
          max_attempts: 5,
        }),
      }),
    );
    expect(view.stations).toEqual([D, D, D, StationState.Failed, P]);
    expect(view.label).toBe("Failed at Embed");
    expect(view.tone).toBe(TrackerTone.Danger);
    expect(view.inFlight).toBe(false);
  });

  it("does not blame a processing station for worker setup failures", () => {
    const view = describePipeline(
      item({ record: record({ stage: "failed", failed_stage: "queued" }) }),
    );
    expect(view.stations).toEqual([D, P, P, P, P]);
    expect(view.label).toBe("Failed before processing started");
    expect(view.tone).toBe(TrackerTone.Danger);
  });

  it("reports download failures as such, not as extraction failures", () => {
    const view = describePipeline(
      item({
        record: record({
          stage: "failed",
          failed_stage: "downloading",
          attempt: 1,
          max_attempts: 5,
        }),
      }),
    );
    expect(view.stations).toEqual([D, P, P, P, P]);
    expect(view.label).toBe(
      "Attempt 1 of 5 failed while downloading from storage · retrying",
    );
    expect(view.inFlight).toBe(true);
  });

  it("pins chunking failures on the chunk station", () => {
    const view = describePipeline(
      item({ record: record({ stage: "failed", failed_stage: "chunking" }) }),
    );
    expect(view.stations).toEqual([D, D, StationState.Failed, P, P]);
    expect(view.label).toBe("Failed at Chunk");
  });

  it("shows local upload and fetch phases on the first station", () => {
    expect(describePipeline(item({ local: LocalPhase.Sending })).label).toBe(
      "Uploading…",
    );
    expect(
      describePipeline(item({ local: LocalPhase.Sending, isUrl: true })).label,
    ).toBe("Fetching URL…");
    const failed = describePipeline(item({ local: LocalPhase.Failed }));
    expect(failed.stations[0]).toBe(StationState.Failed);
    expect(failed.tone).toBe(TrackerTone.Danger);
  });

  it("treats an accepted submission without a record yet as queued", () => {
    const view = describePipeline(item({ local: LocalPhase.Sent }));
    expect(view.label).toBe("Queued for processing");
    expect(view.inFlight).toBe(true);
  });

  it("marks untracked blobs as having no pipeline record", () => {
    const view = describePipeline(item({ record: record() }));
    expect(view.label).toBe("No pipeline record");
    expect(view.stations.every((s) => s === P)).toBe(true);
    expect(view.inFlight).toBe(false);
  });
});

describe("buildPipelineItems", () => {
  it("joins submissions to records by filename and lists the rest as history", () => {
    const items = buildPipelineItems(
      [submission()],
      [
        record({ filename: "older.pdf", stage: "indexed" }),
        record({ filename: "doc.pdf", stage: "embedding" }),
      ],
    );
    expect(items.map((i) => i.key)).toEqual(["s1", "blob:older.pdf"]);
    expect(items[0]?.record?.stage).toBe("embedding");
  });

  it("shows only the newest submission when the same blob was sent twice", () => {
    const items = buildPipelineItems(
      [
        submission({ id: "old", createdAt: 1 }),
        submission({ id: "new", createdAt: 2 }),
      ],
      [],
    );
    expect(items.map((i) => i.key)).toEqual(["new"]);
  });

  it("titles URL submissions with the URL and subtitles the blob name", () => {
    const [urlItem] = buildPipelineItems(
      [
        submission({
          isUrl: true,
          label: "https://example.com/page",
          filename: "example.com_page.html",
          sizeBytes: null,
        }),
      ],
      [],
    );
    expect(urlItem?.title).toBe("https://example.com/page");
    expect(urlItem?.subtitle).toBe("example.com_page.html");
  });

  it("keeps in-flight submissions that have no blob yet", () => {
    const items = buildPipelineItems(
      [submission({ phase: LocalPhase.Sending, filename: null })],
      [],
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.filename).toBe("doc.pdf");
  });
});

describe("matchesFilter", () => {
  it("routes views to the in-progress, indexed and attention buckets", () => {
    const active = describePipeline(item({ record: record({ stage: "embedding" }) }));
    const indexed = describePipeline(item({ record: record({ stage: "indexed" }) }));
    const empty = describePipeline(item({ record: record({ stage: "empty" }) }));

    expect(matchesFilter(active, TrackerFilter.InFlight)).toBe(true);
    expect(matchesFilter(active, TrackerFilter.Attention)).toBe(false);
    expect(matchesFilter(indexed, TrackerFilter.Indexed)).toBe(true);
    expect(matchesFilter(empty, TrackerFilter.Attention)).toBe(true);
    expect(matchesFilter(empty, TrackerFilter.All)).toBe(true);
  });
});

describe("formatting helpers", () => {
  it("knows which extensions go through Document Intelligence", () => {
    expect(usesDocumentIntelligence("a.PDF")).toBe(true);
    expect(usesDocumentIntelligence("a.docx")).toBe(true);
    expect(usesDocumentIntelligence("a.txt")).toBe(false);
    expect(usesDocumentIntelligence(null)).toBe(false);
  });

  it("formats relative times", () => {
    const now = Date.parse("2026-01-01T01:00:00Z");
    expect(formatAgo(null, now)).toBeNull();
    expect(formatAgo("not a date", now)).toBeNull();
    expect(formatAgo("2026-01-01T00:59:58Z", now)).toBe("just now");
    expect(formatAgo("2026-01-01T00:59:30Z", now)).toBe("30s ago");
    expect(formatAgo("2026-01-01T00:55:00Z", now)).toBe("5m ago");
    expect(formatAgo("2025-12-31T22:00:00Z", now)).toBe("3h ago");
  });
});
