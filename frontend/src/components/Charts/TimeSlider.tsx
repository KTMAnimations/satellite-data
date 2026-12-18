import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './TimeSlider.css';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const SPEEDS = [0.5, 1, 2, 4];
// While dragging, the label follows the thumb instantly but the (expensive)
// frame change is committed at most this often.
const DRAG_COMMIT_MS = 90;
// During playback, how long a frame that was slow to load still stays on screen.
const MIN_FRAME_VISIBLE_MS = 350;
// Minimum horizontal gap between tick labels, as a share of the track width.
const MIN_TICK_GAP = 0.11;

const MONTH_LABEL = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const DAY_LABEL = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const MONTH_ONLY = new Intl.DateTimeFormat(undefined, { month: 'short' });

interface TimeSliderProps {
  dates: Date[];
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  isPlaying?: boolean;
  /** True while the current frame is still loading; playback waits for it. */
  playbackBlocked?: boolean;
  onPlayPause?: () => void;
  playbackSpeed?: number;
  onSpeedChange?: (speed: number) => void;
  /** Short note shown on the right, e.g. "Latest imagery". */
  note?: string;
  /** @deprecated The slider now fills its container. */
  width?: number;
  /** @deprecated Kept for call-site compatibility. */
  density?: 'regular' | 'compact';
}

type Tick = { position: number; label: string };

function closestIndex(dates: Date[], target: Date): number {
  if (dates.length === 0) return 0;
  const t = target.getTime();
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < dates.length; i += 1) {
    const diff = Math.abs(dates[i].getTime() - t);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return best;
}

function buildTicks(dates: Date[], byMonth: boolean): Tick[] {
  const last = dates.length - 1;
  if (last < 1) return [];

  const ticks: Tick[] = [];
  let lastPosition = -Infinity;
  for (let i = 1; i <= last; i += 1) {
    const prev = dates[i - 1];
    const current = dates[i];
    const crossed = byMonth
      ? prev.getMonth() !== current.getMonth() || prev.getFullYear() !== current.getFullYear()
      : prev.getFullYear() !== current.getFullYear();
    if (!crossed) continue;

    const position = i / last;
    if (position - lastPosition < MIN_TICK_GAP) continue;
    ticks.push({
      position,
      label: byMonth ? MONTH_ONLY.format(current) : String(current.getFullYear()),
    });
    lastPosition = position;
  }
  return ticks;
}

export function TimeSlider({
  dates,
  selectedDate,
  onDateChange,
  isPlaying = false,
  playbackBlocked = false,
  onPlayPause,
  playbackSpeed,
  onSpeedChange,
  note,
}: TimeSliderProps) {
  const sortedDates = useMemo(
    () => [...dates].sort((a, b) => a.getTime() - b.getTime()),
    [dates]
  );
  const lastIndex = sortedDates.length - 1;
  const selectedIndex = useMemo(
    () => closestIndex(sortedDates, selectedDate),
    [sortedDates, selectedDate]
  );

  // While the thumb is being dragged, show where it is rather than where the
  // map has caught up to.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const shownIndex = Math.min(dragIndex ?? selectedIndex, Math.max(lastIndex, 0));

  const [internalSpeed, setInternalSpeed] = useState(1);
  const speed = playbackSpeed ?? internalSpeed;

  const spanDays = lastIndex > 0
    ? (sortedDates[lastIndex].getTime() - sortedDates[0].getTime()) / MS_PER_DAY
    : 0;
  const stepDays = lastIndex > 0 ? spanDays / lastIndex : 30;
  const isMonthly = stepDays > 14;
  const labelFormat = isMonthly ? MONTH_LABEL : DAY_LABEL;
  const ticks = useMemo(
    () => buildTicks(sortedDates, !isMonthly && spanDays <= 200),
    [sortedDates, isMonthly, spanDays]
  );

  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingIndex = useRef<number | null>(null);
  const lastCommitAt = useRef(0);

  const commit = useCallback(
    (index: number) => {
      const date = sortedDates[index];
      if (!date) return;
      lastCommitAt.current = Date.now();
      pendingIndex.current = null;
      if (date.getTime() !== selectedDate.getTime()) onDateChange(date);
    },
    [onDateChange, selectedDate, sortedDates]
  );

  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flushPending = useCallback(() => {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    if (pendingIndex.current !== null) commitRef.current(pendingIndex.current);
  }, []);

  useEffect(() => () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
  }, []);

  const handleSliderInput = (index: number) => {
    setDragIndex(index);
    pendingIndex.current = index;
    const wait = DRAG_COMMIT_MS - (Date.now() - lastCommitAt.current);
    if (wait <= 0) {
      flushPending();
      return;
    }
    if (!commitTimer.current) {
      commitTimer.current = setTimeout(() => {
        commitTimer.current = null;
        if (pendingIndex.current !== null) commitRef.current(pendingIndex.current);
      }, wait);
    }
  };

  const endDrag = () => {
    flushPending();
    setDragIndex(null);
  };

  const step = (delta: number) => {
    if (lastIndex < 1) return;
    const next = (shownIndex + delta + lastIndex + 1) % (lastIndex + 1);
    setDragIndex(null);
    commit(next);
  };

  // Playback keeps a steady beat measured from when a frame was requested, so
  // time spent loading counts toward the beat instead of being added to it.
  // A frame that loaded late still stays up long enough to be seen. Loops back
  // to the start at the end.
  const frameRequestedAt = useRef(Date.now());
  useEffect(() => {
    frameRequestedAt.current = Date.now();
  }, [selectedIndex, isPlaying]);

  useEffect(() => {
    if (!isPlaying || playbackBlocked || lastIndex < 1 || dragIndex !== null) return;
    const beat = 1000 / speed;
    const elapsed = Date.now() - frameRequestedAt.current;
    const timer = setTimeout(() => {
      const next = (selectedIndex + 1) % (lastIndex + 1);
      onDateChange(sortedDates[next]);
    }, Math.max(MIN_FRAME_VISIBLE_MS / speed, beat - elapsed));
    return () => clearTimeout(timer);
  }, [dragIndex, isPlaying, lastIndex, onDateChange, playbackBlocked, selectedIndex, sortedDates, speed]);

  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    if (onSpeedChange) onSpeedChange(next);
    else setInternalSpeed(next);
  };

  if (sortedDates.length === 0) return null;

  const shownDate = sortedDates[shownIndex];
  const progress = lastIndex > 0 ? shownIndex / lastIndex : 1;
  const isLoading = playbackBlocked && dragIndex === null;

  return (
    <div className="time-slider" role="group" aria-label="Timeline">
      <div className="time-slider-transport">
        {onPlayPause && (
          <button
            type="button"
            className={`time-slider-play ${isPlaying ? 'playing' : ''}`}
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause' : 'Play through time'}
            disabled={lastIndex < 1}
          >
            {isPlaying ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.14v13.72a1 1 0 001.54.84l10.6-6.86a1 1 0 000-1.68L9.54 4.3A1 1 0 008 5.14z" />
              </svg>
            )}
          </button>
        )}

        <button
          type="button"
          className="time-slider-step"
          onClick={() => step(-1)}
          aria-label="Previous"
          title="Previous"
          disabled={lastIndex < 1}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>

        <div className={`time-slider-date ${isMonthly ? '' : 'wide'}`} aria-live="polite">
          <span className="time-slider-date-text">{labelFormat.format(shownDate)}</span>
          <span className={`time-slider-spinner ${isLoading ? 'visible' : ''}`} aria-hidden="true" />
        </div>

        <button
          type="button"
          className="time-slider-step"
          onClick={() => step(1)}
          aria-label="Next"
          title="Next"
          disabled={lastIndex < 1}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      <div className="time-slider-track">
        <input
          type="range"
          className="time-slider-range"
          min={0}
          max={Math.max(lastIndex, 1)}
          step={1}
          value={shownIndex}
          disabled={lastIndex < 1}
          onChange={(e) => handleSliderInput(Number(e.target.value))}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyUp={endDrag}
          onBlur={endDrag}
          aria-label="Date"
          aria-valuetext={labelFormat.format(shownDate)}
          style={{ '--progress': `${progress * 100}%` } as React.CSSProperties}
        />
        <div className="time-slider-ticks" aria-hidden="true">
          <span className="time-slider-tick edge start">{labelFormat.format(sortedDates[0])}</span>
          {ticks
            .filter((tick) => tick.position > MIN_TICK_GAP && tick.position < 1 - MIN_TICK_GAP)
            .map((tick) => (
              <span
                key={`${tick.position}-${tick.label}`}
                className="time-slider-tick"
                style={{ left: `${tick.position * 100}%` }}
              >
                {tick.label}
              </span>
            ))}
          <span className="time-slider-tick edge end">{labelFormat.format(sortedDates[lastIndex])}</span>
        </div>
      </div>

      <div className="time-slider-extras">
        {note && <span className="time-slider-note">{note}</span>}
        {onPlayPause && (
          <button
            type="button"
            className="time-slider-speed"
            onClick={cycleSpeed}
            aria-label={`Playback speed ${speed}x`}
            title="Playback speed"
          >
            {speed}×
          </button>
        )}
      </div>
    </div>
  );
}
