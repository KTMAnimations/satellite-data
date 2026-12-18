import type { ReactNode } from 'react';
import type { DateRange, Granularity, MetricType } from '../types';
import {
  estimateBucketCount,
  METRICS_MAX_TIMESERIES_POINTS_DEFAULT,
  METRIC_OPTIONS,
} from '../config/metrics';
import { formatDateYYYYMMDD, parseMetricDate } from '../utils/dates';

export function FullscreenButton({ isFullscreen, onClick }: { isFullscreen: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="map-float-btn map-page-fullscreen-btn"
      onClick={onClick}
      aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {isFullscreen ? (
          <>
            <path d="M3 9h5V4" />
            <path d="M21 9h-5V4" />
            <path d="M3 15h5v5" />
            <path d="M21 15h-5v5" />
          </>
        ) : (
          <>
            <path d="M8 3H3v5" />
            <path d="M16 3h5v5" />
            <path d="M8 21H3v-5" />
            <path d="M16 21h5v-5" />
          </>
        )}
      </svg>
    </button>
  );
}

interface MapToolbarProps {
  /** Optional leading content, e.g. a back link and region name. */
  lead?: ReactNode;
  metric: MetricType;
  onMetricChange: (metric: MetricType) => void;
  granularity: Granularity;
  supportedGranularities: Granularity[];
  onGranularityChange: (granularity: Granularity) => void;
  dateRange: DateRange;
  onDateRangeChange: (range: DateRange) => void;
  showDates: boolean;
  overlayEnabled: boolean;
  onOverlayToggle: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function MapToolbar({
  lead,
  metric,
  onMetricChange,
  granularity,
  supportedGranularities,
  onGranularityChange,
  dateRange,
  onDateRangeChange,
  showDates,
  overlayEnabled,
  onOverlayToggle,
  onRefresh,
  refreshing,
}: MapToolbarProps) {
  const startValue = formatDateYYYYMMDD(dateRange.start) ?? '';
  const endValue = formatDateYYYYMMDD(dateRange.end) ?? '';

  return (
    <div className="map-toolbar">
      {lead && <div className="map-toolbar-lead">{lead}</div>}

      <select
        value={metric}
        onChange={(e) => onMetricChange(e.target.value as MetricType)}
        className="map-toolbar-layer metric-select"
        aria-label="Layer"
        title="Choose what to see"
      >
        {METRIC_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {showDates && supportedGranularities.length > 1 && (
        <div className="segmented" role="group" aria-label="Time step">
          {supportedGranularities.map((g) => {
            const withinLimit =
              estimateBucketCount(dateRange.start, dateRange.end, g) <= METRICS_MAX_TIMESERIES_POINTS_DEFAULT;
            const label = g.charAt(0).toUpperCase() + g.slice(1);
            return (
              <button
                key={g}
                type="button"
                className={`segmented-btn ${granularity === g ? 'active' : ''}`}
                onClick={() => onGranularityChange(g)}
                disabled={!withinLimit}
                aria-pressed={granularity === g}
                title={withinLimit ? `${label} frames` : `Shorten the date range to use ${label.toLowerCase()} frames`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {showDates && (
        <div className="map-toolbar-dates">
          <input
            type="date"
            aria-label="From"
            value={startValue}
            max={endValue || undefined}
            onChange={(e) => {
              const next = parseMetricDate(e.target.value);
              if (next) onDateRangeChange({ ...dateRange, start: next });
            }}
          />
          <span className="map-toolbar-date-sep">to</span>
          <input
            type="date"
            aria-label="To"
            value={endValue}
            min={startValue || undefined}
            onChange={(e) => {
              const next = parseMetricDate(e.target.value);
              if (next) onDateRangeChange({ ...dateRange, end: next });
            }}
          />
        </div>
      )}

      <div className="map-toolbar-spacer" />

      <label className="switch" title={overlayEnabled ? 'Hide the layer' : 'Show the layer'}>
        <input type="checkbox" checked={overlayEnabled} onChange={onOverlayToggle} />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">Layer</span>
      </label>

      <button
        type="button"
        className="btn btn-outline btn-icon map-toolbar-refresh"
        onClick={onRefresh}
        disabled={refreshing}
        aria-label="Reload this layer"
        title="Reload this layer"
      >
        <svg
          className={refreshing ? 'spinning' : ''}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 11a8 8 0 00-14.9-3" />
          <path d="M4 4v4.5h4.5" />
          <path d="M4 13a8 8 0 0014.9 3" />
          <path d="M20 20v-4.5h-4.5" />
        </svg>
      </button>
    </div>
  );
}
