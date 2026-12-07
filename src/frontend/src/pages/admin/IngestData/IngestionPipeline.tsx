/**
 * Animated ingestion tracker for the admin Ingest Data page. One card
 * per document -- uploaded files and URLs alike. Collapsed (the default)
 * a card is a single row with the document and its status; expanding it
 * reveals the five-station pipeline (Upload/Fetch -> Doc Intelligence ->
 * Chunk -> Embed -> Index), the error detail, and job metadata.
 * Packets flow along the connector into the active station, finished
 * stations pop a check, failures shake, and a document that finishes
 * indexing while on screen gets a one-off celebration burst. All motion
 * is disabled under `prefers-reduced-motion`.
 *
 * Presentational only: the page owns polling and submission state and
 * hands in already-merged `PipelineItem`s (see `pipelineView.tsx`).
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import { Button } from "@fluentui/react-components";
import {
  ArrowClockwiseRegular,
  ArrowUploadRegular,
  BrainCircuitRegular,
  CheckmarkFilled,
  ChevronDownRegular,
  ChevronUpRegular,
  CutRegular,
  DatabaseSearchRegular,
  DismissFilled,
  DocumentPdfRegular,
  DocumentRegular,
  DocumentTextRegular,
  GlobeRegular,
  ScanTextRegular,
  WarningFilled,
  type FluentIcon,
} from "@fluentui/react-icons";
import { IngestionStage } from "@/models/status";
import {
  PIPELINE_STATIONS,
  PipelineStation,
  StationState,
  TrackerFilter,
  describePipeline,
  formatAgo,
  formatBytes,
  matchesFilter,
  stationLabel,
  type PipelineItem,
  type PipelineView,
} from "./pipelineView";
import styles from "./IngestionPipeline.module.css";

const PAGE_SIZE = 10;
const CELEBRATE_MS = 1800;

const FILTER_LABELS: Record<TrackerFilter, string> = {
  [TrackerFilter.All]: "All",
  [TrackerFilter.InFlight]: "In progress",
  [TrackerFilter.Indexed]: "Indexed",
  [TrackerFilter.Attention]: "Needs attention",
};

const STATE_LABELS: Record<StationState, string> = {
  [StationState.Pending]: "not started",
  [StationState.Waiting]: "waiting",
  [StationState.Preparing]: "starting",
  [StationState.Active]: "in progress",
  [StationState.Done]: "done",
  [StationState.Warning]: "needs attention",
  [StationState.Failed]: "failed",
};

export interface IngestionPipelineProps {
  items: readonly PipelineItem[];
  loadError: string | null;
  /** True while the page is polling quickly because work is in flight. */
  live: boolean;
  onRetry: (key: string) => void;
}

function stationIcon(station: PipelineStation, isUrl: boolean): FluentIcon {
  switch (station) {
    case PipelineStation.Upload:
      return isUrl ? GlobeRegular : ArrowUploadRegular;
    case PipelineStation.Extract:
      return ScanTextRegular;
    case PipelineStation.Chunk:
      return CutRegular;
    case PipelineStation.Embed:
      return BrainCircuitRegular;
    case PipelineStation.Index:
      return DatabaseSearchRegular;
  }
}

function documentIcon(item: PipelineItem): FluentIcon {
  if (item.isUrl) return GlobeRegular;
  const name = (item.filename ?? item.title).toLowerCase();
  if (name.endsWith(".pdf")) return DocumentPdfRegular;
  if (name.endsWith(".txt") || name.endsWith(".md")) return DocumentTextRegular;
  return DocumentRegular;
}

function stateBadge(state: StationState): FluentIcon | null {
  switch (state) {
    case StationState.Done:
      return CheckmarkFilled;
    case StationState.Failed:
      return DismissFilled;
    case StationState.Warning:
      return WarningFilled;
    default:
      return null;
  }
}

function stationCaption(
  station: PipelineStation,
  item: PipelineItem,
): string | null {
  if (station === PipelineStation.Upload) {
    if (item.isUrl) return "web page";
    return item.sizeBytes === null ? null : formatBytes(item.sizeBytes);
  }
  if (station === PipelineStation.Chunk) {
    const chunks = item.record?.chunk_count ?? null;
    if (chunks === null) return null;
    return `${chunks.toString()} chunk${chunks === 1 ? "" : "s"}`;
  }
  return null;
}

/**
 * Connector into a station, coloured by that station's outcome: packets
 * flow into whatever is being worked on, a finished hop is green, and
 * only the hop into the station with the problem turns amber/red.
 */
function connectorState(state: StationState): string {
  switch (state) {
    case StationState.Active:
    case StationState.Waiting:
    case StationState.Preparing:
      return "flowing";
    case StationState.Done:
      return "done";
    case StationState.Warning:
      return "warning";
    case StationState.Failed:
      return "failed";
    case StationState.Pending:
      return "empty";
  }
}

function Station({
  item,
  station,
  state,
  index,
}: {
  item: PipelineItem;
  station: PipelineStation;
  state: StationState;
  index: number;
}): JSX.Element {
  const Icon = stationIcon(station, item.isUrl);
  const Badge = stateBadge(state);
  const label = stationLabel(station, item);
  const caption = stationCaption(station, item);
  return (
    <li
      className={styles.station}
      data-state={state}
      data-testid={`pipeline-station-${item.key}-${station}`}
      aria-label={`${label}: ${STATE_LABELS[state]}`}
    >
      {index > 0 ? (
        <span
          className={styles.connector}
          data-state={connectorState(state)}
          aria-hidden="true"
        />
      ) : null}
      <span className={styles.node} aria-hidden="true">
        <Icon />
        {Badge !== null ? (
          <span className={styles.badge}>
            <Badge />
          </span>
        ) : null}
      </span>
      <span className={styles.stationLabel}>{label}</span>
      {caption !== null ? (
        <span className={styles.stationCaption}>{caption}</span>
      ) : null}
    </li>
  );
}

function PipelineCard({
  item,
  view,
  celebrating,
  expanded,
  now,
  onToggle,
  onRetry,
}: {
  item: PipelineItem;
  view: PipelineView;
  celebrating: boolean;
  expanded: boolean;
  now: number;
  onToggle: (key: string) => void;
  onRetry: (key: string) => void;
}): JSX.Element {
  const DocIcon = documentIcon(item);
  const record = item.record;
  const updated = formatAgo(record?.updated_at ?? record?.last_modified ?? null, now);
  const error = item.localError ?? record?.error ?? null;
  const detailsId = useId();
  return (
    <li
      className={styles.card}
      data-tone={view.tone}
      data-inflight={view.inFlight ? "true" : "false"}
      data-celebrate={celebrating ? "true" : "false"}
      data-expanded={expanded ? "true" : "false"}
      data-stage={record?.stage ?? item.local ?? "none"}
      data-testid={`pipeline-item-${item.key}`}
    >
      <div className={styles.cardHeader}>
        <button
          type="button"
          className={styles.cardToggle}
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => {
            onToggle(item.key);
          }}
          data-testid={`pipeline-toggle-${item.key}`}
        >
          <span className={styles.docIcon} aria-hidden="true">
            <DocIcon />
          </span>
          <span className={styles.titleBlock}>
            <span className={styles.title} title={item.title}>
              {item.title}
            </span>
            {item.subtitle !== null ? (
              <span className={styles.subtitle} title={item.subtitle}>
                {item.subtitle}
              </span>
            ) : null}
          </span>
          <span
            className={styles.pill}
            data-testid={`pipeline-label-${item.key}`}
          >
            {view.inFlight ? (
              <span className={styles.pillDot} aria-hidden="true" />
            ) : null}
            {view.label}
          </span>
          <span className={styles.chevron} aria-hidden="true">
            <ChevronDownRegular />
          </span>
        </button>
        {item.retryable ? (
          <Button
            appearance="secondary"
            size="small"
            icon={<ArrowClockwiseRegular />}
            onClick={() => {
              onRetry(item.key);
            }}
            data-testid={`pipeline-retry-${item.key}`}
          >
            Retry
          </Button>
        ) : null}
      </div>

      <div
        id={detailsId}
        className={styles.details}
        hidden={!expanded}
        data-testid={`pipeline-details-${item.key}`}
      >
        <ol className={styles.track} aria-label={`Pipeline for ${item.title}`}>
          {PIPELINE_STATIONS.map((station, index) => (
            <Station
              key={station}
              item={item}
              station={station}
              state={view.stations[index] ?? StationState.Pending}
              index={index}
            />
          ))}
        </ol>

        {error !== null ? (
          <p
            className={styles.error}
            data-testid={`pipeline-error-${item.key}`}
          >
            {error}
          </p>
        ) : null}

        <div className={styles.cardFooter}>
          {updated !== null ? (
            <span className={styles.meta}>{`Updated ${updated}`}</span>
          ) : null}
          {record?.ingestion_job_id ? (
            <span className={styles.meta} title={record.ingestion_job_id}>
              {`Job ${record.ingestion_job_id.slice(0, 8)}`}
            </span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function IngestionPipeline({
  items,
  loadError,
  live,
  onRetry,
}: IngestionPipelineProps): JSX.Element {
  const [filter, setFilter] = useState<TrackerFilter>(TrackerFilter.All);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [celebrating, setCelebrating] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const previousStages = useRef(new Map<string, IngestionStage | null>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const views = useMemo(
    () => items.map((item) => ({ item, view: describePipeline(item) })),
    [items],
  );

  useEffect(() => {
    const finished: string[] = [];
    for (const item of items) {
      const stage = item.record?.stage ?? null;
      const before = previousStages.current.get(item.key);
      if (
        before !== undefined &&
        before !== IngestionStage.Indexed &&
        stage === IngestionStage.Indexed
      ) {
        finished.push(item.key);
      }
      previousStages.current.set(item.key, stage);
    }
    if (finished.length === 0) return;
    setCelebrating((current) => new Set([...current, ...finished]));
    timers.current.push(
      setTimeout(() => {
        setCelebrating((current) => {
          const next = new Set(current);
          for (const key of finished) next.delete(key);
          return next;
        });
      }, CELEBRATE_MS),
    );
  }, [items]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
    };
  }, []);

  const counts = useMemo(() => {
    const result: Record<TrackerFilter, number> = {
      [TrackerFilter.All]: 0,
      [TrackerFilter.InFlight]: 0,
      [TrackerFilter.Indexed]: 0,
      [TrackerFilter.Attention]: 0,
    };
    for (const { view } of views) {
      for (const key of Object.values(TrackerFilter)) {
        if (matchesFilter(view, key)) result[key] += 1;
      }
    }
    return result;
  }, [views]);

  const visible = views.filter(({ view }) => matchesFilter(view, filter));
  const shown = visible.slice(0, limit);
  const now = Date.now();
  const allShownExpanded =
    shown.length > 0 && shown.every(({ item }) => expanded.has(item.key));

  const toggleCard = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleAll = (): void => {
    setExpanded((current) => {
      const next = new Set(current);
      for (const { item } of shown) {
        if (allShownExpanded) next.delete(item.key);
        else next.add(item.key);
      }
      return next;
    });
  };

  return (
    <section
      aria-label="ingestion pipeline"
      data-testid="pipeline-section"
      className={styles.panel}
    >
      <header className={styles.panelHeader}>
        <div>
          <h3 className={styles.panelTitle}>Ingestion pipeline</h3>
          <p className={styles.panelHint}>
            Every uploaded file and URL, live from upload to searchable.
          </p>
        </div>
        <span
          className={styles.live}
          data-live={live ? "true" : "false"}
          data-testid="pipeline-live"
        >
          <span className={styles.liveDot} aria-hidden="true" />
          {live ? "Live" : "Idle"}
        </span>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Filter documents">
          {Object.values(TrackerFilter).map((key) => (
            <button
              key={key}
              type="button"
              className={styles.filter}
              aria-pressed={filter === key}
              data-filter={key}
              data-testid={`pipeline-filter-${key}`}
              onClick={() => {
                setFilter(key);
                setLimit(PAGE_SIZE);
              }}
            >
              {FILTER_LABELS[key]}
              <span className={styles.filterCount}>{counts[key]}</span>
            </button>
          ))}
        </div>
        {shown.length > 0 ? (
          <Button
            appearance="subtle"
            size="small"
            icon={
              allShownExpanded ? <ChevronUpRegular /> : <ChevronDownRegular />
            }
            onClick={toggleAll}
            data-testid="pipeline-toggle-all"
          >
            {allShownExpanded ? "Collapse all" : "Expand all"}
          </Button>
        ) : null}
      </div>

      {loadError !== null ? (
        <p className={styles.loadError} data-testid="pipeline-load-error">
          {`Could not refresh pipeline status: ${loadError}`}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <div className={styles.empty} data-testid="pipeline-empty">
          <span className={styles.emptyFlow} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <p>
            {items.length === 0
              ? "Nothing ingested yet. Upload a file or add a URL to watch it flow through the pipeline."
              : "No documents match this filter."}
          </p>
        </div>
      ) : (
        <ol className={styles.cards}>
          {shown.map(({ item, view }) => (
            <PipelineCard
              key={item.key}
              item={item}
              view={view}
              celebrating={celebrating.has(item.key)}
              expanded={expanded.has(item.key)}
              now={now}
              onToggle={toggleCard}
              onRetry={onRetry}
            />
          ))}
        </ol>
      )}

      {visible.length > shown.length ? (
        <Button
          appearance="subtle"
          onClick={() => {
            setLimit((current) => current + PAGE_SIZE);
          }}
          data-testid="pipeline-show-more"
        >
          {`Show more (${(visible.length - shown.length).toString()} remaining)`}
        </Button>
      ) : null}
    </section>
  );
}
