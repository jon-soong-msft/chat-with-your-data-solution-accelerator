/**
 * Pure view logic for the Ingest Data pipeline tracker: merges this
 * session's in-browser submissions (files being uploaded, URLs being
 * fetched) with the backend's per-blob progress records, and maps each
 * document onto five pipeline stations so `IngestionPipeline` can
 * animate where it is.
 *
 * Station order mirrors the worker: Upload/Fetch -> Document
 * Intelligence (or plain text extraction) -> Chunk -> Embed -> Index.
 * Between Upload and extraction the worker first downloads the blob;
 * that shows as the extract station "preparing", and failures before
 * extraction starts are not pinned on any processing station.
 */
import type { DocumentIngestionStatus } from "@/models/admin";
import { IngestionStage } from "@/models/status";

export const PipelineStation = {
  Upload: "upload",
  Extract: "extract",
  Chunk: "chunk",
  Embed: "embed",
  Index: "index",
} as const;
export type PipelineStation =
  (typeof PipelineStation)[keyof typeof PipelineStation];

export const PIPELINE_STATIONS: readonly PipelineStation[] = [
  PipelineStation.Upload,
  PipelineStation.Extract,
  PipelineStation.Chunk,
  PipelineStation.Embed,
  PipelineStation.Index,
];

export const StationState = {
  Pending: "pending",
  Waiting: "waiting",
  Preparing: "preparing",
  Active: "active",
  Done: "done",
  Warning: "warning",
  Failed: "failed",
} as const;
export type StationState = (typeof StationState)[keyof typeof StationState];

export const TrackerTone = {
  Neutral: "neutral",
  Active: "active",
  Success: "success",
  Warning: "warning",
  Danger: "danger",
} as const;
export type TrackerTone = (typeof TrackerTone)[keyof typeof TrackerTone];

/** In-browser lifecycle of a submission before the backend owns it. */
export const LocalPhase = {
  Sending: "sending",
  Failed: "failed",
  Sent: "sent",
} as const;
export type LocalPhase = (typeof LocalPhase)[keyof typeof LocalPhase];

export const TrackerFilter = {
  All: "all",
  InFlight: "in_flight",
  Indexed: "indexed",
  Attention: "attention",
} as const;
export type TrackerFilter = (typeof TrackerFilter)[keyof typeof TrackerFilter];

/** A file upload or URL submission made from this page in this session. */
export interface LocalSubmission {
  id: string;
  isUrl: boolean;
  /** File name, or the URL as typed. */
  label: string;
  sizeBytes: number | null;
  createdAt: number;
  phase: LocalPhase;
  error: string | null;
  /** Blob name the backend stored the document under, once accepted. */
  filename: string | null;
  retryable: boolean;
}

/** One card in the tracker. */
export interface PipelineItem {
  key: string;
  title: string;
  subtitle: string | null;
  isUrl: boolean;
  filename: string | null;
  sizeBytes: number | null;
  local: LocalPhase | null;
  localError: string | null;
  retryable: boolean;
  record: DocumentIngestionStatus | null;
}

export interface PipelineView {
  stations: StationState[];
  label: string;
  tone: TrackerTone;
  /** Still moving (or about to retry) -- drives fast polling. */
  inFlight: boolean;
}

// Parser keys routed to Document Intelligence on the worker side.
const DOCUMENT_INTELLIGENCE_EXTENSIONS = new Set([
  "pdf",
  "docx",
  "jpg",
  "jpeg",
  "png",
]);

function extensionOf(filename: string | null): string {
  if (filename === null) return "";
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
}

export function usesDocumentIntelligence(filename: string | null): boolean {
  return DOCUMENT_INTELLIGENCE_EXTENSIONS.has(extensionOf(filename));
}

export function stationLabel(
  station: PipelineStation,
  item: Pick<PipelineItem, "isUrl" | "filename">,
): string {
  switch (station) {
    case PipelineStation.Upload:
      return item.isUrl ? "Fetch" : "Upload";
    case PipelineStation.Extract:
      return usesDocumentIntelligence(item.filename)
        ? "Doc Intelligence"
        : "Extract text";
    case PipelineStation.Chunk:
      return "Chunk";
    case PipelineStation.Embed:
      return "Embed";
    case PipelineStation.Index:
      return "Index";
  }
}

/**
 * Station a failure stamp points at, or `null` when the worker failed
 * before touching the document (while preparing, or downloading the
 * blob) -- no processing station is to blame for those.
 */
function failedStationIndex(stage: IngestionStage | null): number | null {
  switch (stage) {
    case IngestionStage.Extracting:
      return 1;
    case IngestionStage.Chunking:
      return 2;
    case IngestionStage.Embedding:
      return 3;
    case IngestionStage.Indexing:
    case IngestionStage.Indexed:
      return 4;
    default:
      return null;
  }
}

/** What the worker was doing when an attempt failed, for the card label. */
function failurePhase(
  stage: IngestionStage | null,
  station: PipelineStation | null,
  item: Pick<PipelineItem, "isUrl" | "filename">,
): string {
  if (station !== null) return `at ${stationLabel(station, item)}`;
  if (stage === IngestionStage.Downloading) {
    return "while downloading from storage";
  }
  return "before processing started";
}

/** `done` before `index`, `state` at `index`, `pending` after. */
function stationsAt(index: number, state: StationState): StationState[] {
  return PIPELINE_STATIONS.map((_station, i) => {
    if (i < index) return StationState.Done;
    if (i === index) return state;
    return StationState.Pending;
  });
}

function chunkSuffix(count: number | null): string {
  if (count === null) return "";
  return ` · ${count.toString()} chunk${count === 1 ? "" : "s"}`;
}

export function describePipeline(item: PipelineItem): PipelineView {
  if (item.local === LocalPhase.Sending) {
    return {
      stations: stationsAt(0, StationState.Active),
      label: item.isUrl ? "Fetching URL…" : "Uploading…",
      tone: TrackerTone.Active,
      inFlight: true,
    };
  }
  if (item.local === LocalPhase.Failed) {
    return {
      stations: stationsAt(0, StationState.Failed),
      label: item.isUrl ? "Could not fetch URL" : "Upload failed",
      tone: TrackerTone.Danger,
      inFlight: false,
    };
  }

  const record = item.record;
  // Accepted this session but not yet seen by a poll: it is queued.
  const stage =
    record?.stage ?? (item.local === LocalPhase.Sent ? IngestionStage.Queued : null);
  const chunks = record?.chunk_count ?? null;

  switch (stage) {
    case null:
      return {
        stations: PIPELINE_STATIONS.map(() => StationState.Pending),
        label: "No pipeline record",
        tone: TrackerTone.Neutral,
        inFlight: false,
      };
    case IngestionStage.Queued:
      return {
        stations: stationsAt(1, StationState.Waiting),
        label: "Queued for processing",
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Downloading:
      return {
        stations: stationsAt(1, StationState.Preparing),
        label: "Downloading from storage",
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Extracting:
      return {
        stations: stationsAt(1, StationState.Active),
        label: usesDocumentIntelligence(item.filename)
          ? "Reading with Document Intelligence"
          : "Extracting text",
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Chunking:
      return {
        stations: stationsAt(2, StationState.Active),
        label: `Chunking${chunkSuffix(chunks)}`,
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Embedding:
      return {
        stations: stationsAt(3, StationState.Active),
        label: `Embedding${chunkSuffix(chunks)}`,
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Indexing:
      return {
        stations: stationsAt(4, StationState.Active),
        label: `Indexing${chunkSuffix(chunks)}`,
        tone: TrackerTone.Active,
        inFlight: true,
      };
    case IngestionStage.Indexed:
      return {
        stations: stationsAt(PIPELINE_STATIONS.length, StationState.Done),
        label: `Indexed${chunkSuffix(chunks)}`,
        tone: TrackerTone.Success,
        inFlight: false,
      };
    case IngestionStage.Empty:
      return {
        stations: stationsAt(2, StationState.Warning),
        label: "No extractable text",
        tone: TrackerTone.Warning,
        inFlight: false,
      };
    case IngestionStage.Failed: {
      const attempt = record?.attempt ?? null;
      const maxAttempts = record?.max_attempts ?? null;
      const retrying =
        attempt !== null && maxAttempts !== null && attempt < maxAttempts;
      const failedStage = record?.failed_stage ?? null;
      const index = failedStationIndex(failedStage);
      const station =
        index === null ? null : (PIPELINE_STATIONS[index] ?? null);
      const phase = failurePhase(failedStage, station, item);
      return {
        stations:
          index === null
            ? stationsAt(1, StationState.Pending)
            : stationsAt(
                index,
                retrying ? StationState.Warning : StationState.Failed,
              ),
        label: retrying
          ? `Attempt ${attempt.toString()} of ${maxAttempts.toString()} failed ${phase} · retrying`
          : `Failed ${phase}`,
        tone: retrying ? TrackerTone.Warning : TrackerTone.Danger,
        inFlight: retrying,
      };
    }
  }
}

export function matchesFilter(view: PipelineView, filter: TrackerFilter): boolean {
  switch (filter) {
    case TrackerFilter.All:
      return true;
    case TrackerFilter.InFlight:
      return view.inFlight;
    case TrackerFilter.Indexed:
      return view.tone === TrackerTone.Success;
    case TrackerFilter.Attention:
      return (
        !view.inFlight &&
        (view.tone === TrackerTone.Danger || view.tone === TrackerTone.Warning)
      );
  }
}

/**
 * Merge this session's submissions (newest first) with the backend
 * records. A submission accepted by the backend is joined to its blob's
 * record by filename; when the same blob was submitted more than once
 * only the newest submission is shown. Records nobody submitted this
 * session follow as history, in the backend's newest-activity order.
 */
export function buildPipelineItems(
  submissions: readonly LocalSubmission[],
  records: readonly DocumentIngestionStatus[],
): PipelineItem[] {
  const byFilename = new Map(records.map((r) => [r.filename, r]));
  const claimed = new Set<string>();
  const items: PipelineItem[] = [];

  const newestFirst = [...submissions].sort((a, b) => b.createdAt - a.createdAt);
  for (const submission of newestFirst) {
    const { filename } = submission;
    if (filename !== null) {
      if (claimed.has(filename)) continue;
      claimed.add(filename);
    }
    const record = filename === null ? null : (byFilename.get(filename) ?? null);
    items.push({
      key: submission.id,
      title: submission.label,
      subtitle: submission.isUrl ? filename : null,
      isUrl: submission.isUrl,
      filename: filename ?? (submission.isUrl ? null : submission.label),
      sizeBytes: record?.size_bytes ?? submission.sizeBytes,
      local: submission.phase,
      localError: submission.error,
      retryable: submission.retryable,
      record,
    });
  }

  for (const record of records) {
    if (claimed.has(record.filename)) continue;
    items.push({
      key: `blob:${record.filename}`,
      title: record.filename,
      subtitle: null,
      isUrl: false,
      filename: record.filename,
      sizeBytes: record.size_bytes,
      local: null,
      localError: null,
      retryable: false,
      record,
    });
  }
  return items;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes.toString()} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Compact "how long ago" for an ISO timestamp, relative to `now` (ms). */
export function formatAgo(iso: string | null, now: number): string | null {
  if (iso === null) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds.toString()}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes.toString()}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours.toString()}h ago`;
  return new Date(then).toLocaleDateString();
}
