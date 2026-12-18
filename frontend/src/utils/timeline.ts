import type { DataCoverageResponse, Granularity, MetricType } from '../types';
import { parseMetricDate } from './dates';

function toDateOnly(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Every frame between two dates at the given step (monthly frames start on the 1st). */
export function buildTimelineDates(start: Date, end: Date, granularity: Granularity): Date[] {
  const startDate = toDateOnly(start);
  const endDate = toDateOnly(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return [];
  if (startDate.getTime() > endDate.getTime()) return [];

  const dates: Date[] = [];
  if (granularity === 'monthly') {
    let current = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    while (current.getTime() <= endDate.getTime()) {
      dates.push(new Date(current));
      current = new Date(current.getFullYear(), current.getMonth() + 1, 1);
    }
    return dates;
  }

  const stepDays = granularity === 'weekly' ? 7 : 1;
  const current = new Date(startDate);
  while (current.getTime() <= endDate.getTime()) {
    dates.push(new Date(current));
    current.setDate(current.getDate() + stepDays);
  }
  return dates;
}

export type LayerCoverage = {
  /** The layer is a single snapshot; a timeline would show the same picture throughout. */
  isStatic: boolean;
  /** Newest date that has imagery, when known. */
  latest: Date | null;
};

export function getLayerCoverage(
  coverage: DataCoverageResponse | undefined,
  metric: MetricType,
  granularity: Granularity,
): LayerCoverage {
  const entry = coverage?.metrics?.[metric];
  if (!entry) return { isStatic: false, latest: null };
  const raw = entry.latest?.[granularity] ?? null;
  return { isStatic: entry.static, latest: raw ? parseMetricDate(raw) : null };
}

/** Drop frames newer than the newest imagery, so the timeline never ends on blank maps. */
export function clampToCoverage(dates: Date[], latest: Date | null): Date[] {
  if (!latest || dates.length === 0) return dates;
  const cutoff = latest.getTime();
  const kept = dates.filter((d) => d.getTime() <= cutoff);
  // If the whole requested range is newer than the data, keep the range as-is
  // rather than showing an empty timeline.
  return kept.length > 0 ? kept : dates;
}

const MONTH_LABEL = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const DAY_LABEL = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function formatFrameLabel(date: Date, granularity: Granularity): string {
  return (granularity === 'monthly' ? MONTH_LABEL : DAY_LABEL).format(date);
}

/** The frame the user picked if it is still on the timeline, otherwise the newest one. */
export function pickTimelineDate(dates: Date[], selectedTime: number | null): Date | null {
  if (dates.length === 0) return null;
  if (selectedTime === null) return dates[dates.length - 1];

  let best = dates[0];
  let bestDiff = Math.abs(best.getTime() - selectedTime);
  for (const date of dates) {
    const diff = Math.abs(date.getTime() - selectedTime);
    if (diff < bestDiff) {
      best = date;
      bestDiff = diff;
    }
  }
  return best;
}
