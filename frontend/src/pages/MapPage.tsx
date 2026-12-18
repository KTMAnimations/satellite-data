import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Map as LeafletMap } from 'leaflet';
import { MapView } from '../components/Map/MapContainer';
import { HeatmapLegend } from '../components/Map/HeatmapLegend';
import { TimeSlider } from '../components/Charts/TimeSlider';
import { useRegion } from '../hooks/useRegion';
import { useStore } from '../store';
import api from '../services/api';
import { telemetry } from '../services/telemetry';
import type { Granularity, MetricType } from '../types';
import {
  estimateBucketCount,
  getRecommendedGranularity,
  METRICS_MAX_TIMESERIES_POINTS_DEFAULT,
  METRIC_SUPPORTED_GRANULARITIES,
} from '../config/metrics';
import { formatApiError } from '../utils/errors';
import { formatDateYYYYMMDD, parseMetricDate } from '../utils/dates';
import { pickTimelineDate } from '../utils/timeline';
import { useFullscreen } from '../hooks/useFullscreen';
import { FullscreenButton, MapToolbar } from './mapPageShared';
import './MapPage.css';

export function MapPage() {
  const { regionId } = useParams<{ regionId: string }>();
  const dateRange = useStore((state) => state.dateRange);
  const setDateRange = useStore((state) => state.setDateRange);
  const queryClient = useQueryClient();
  const fullscreenTargetRef = useRef<HTMLDivElement>(null);

  const [selectedMapMetric, setSelectedMapMetric] = useState<MetricType>('nightlights');
  const [selectedGranularity, setSelectedGranularity] = useState<Granularity | null>(null);
  const [overlayEnabled, setOverlayEnabled] = useState(true);
  const [isTimelinePlaying, setIsTimelinePlaying] = useState(false);
  // What the user picked on the timeline; null means "the newest frame".
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const [overlayIsLoading, setOverlayIsLoading] = useState(false);
  const [isClearingTileCache, setIsClearingTileCache] = useState(false);
  const [tileCacheBustByMetric, setTileCacheBustByMetric] = useState<Partial<Record<MetricType, number>>>({});
  const [mapInstance, setMapInstance] = useState<LeafletMap | null>(null);
  const fullscreen = useFullscreen(fullscreenTargetRef, mapInstance);

  const { data: region, isError: regionIsError, error: regionError } = useRegion(regionId);

  const supportedGranularities = METRIC_SUPPORTED_GRANULARITIES[selectedMapMetric];
  const recommendedGranularity = getRecommendedGranularity(selectedMapMetric, dateRange);
  const selectedGranularityAllowed = Boolean(
    selectedGranularity
      && supportedGranularities.includes(selectedGranularity)
      && estimateBucketCount(dateRange.start, dateRange.end, selectedGranularity) <= METRICS_MAX_TIMESERIES_POINTS_DEFAULT
  );
  const granularity = selectedGranularityAllowed
    ? (selectedGranularity as Granularity)
    : recommendedGranularity;

  const startDate = formatDateYYYYMMDD(dateRange.start);
  const endDate = formatDateYYYYMMDD(dateRange.end);

  // The region's own time series tells us exactly which dates have data here.
  const {
    data: metrics,
    isLoading: metricsLoading,
    isError: metricsIsError,
    error: metricsError,
  } = useQuery({
    queryKey: ['metrics', regionId, granularity, startDate, endDate, selectedMapMetric],
    queryFn: ({ signal }) =>
      api.getMetrics(regionId!, {
        start_date: startDate!,
        end_date: endDate!,
        metrics: [selectedMapMetric],
        granularity,
      }, { signal }),
    enabled: Boolean(regionId && startDate && endDate),
  });

  const timelineDates = useMemo(() => {
    const series = metrics?.metrics[selectedMapMetric]?.data;
    if (!series) return [];
    return series
      .map((d) => parseMetricDate(d.date))
      .flatMap((d) => (d && !Number.isNaN(d.getTime()) ? [d] : []))
      .sort((a, b) => a.getTime() - b.getTime())
      .filter((d, i, arr) => i === 0 || d.getTime() !== arr[i - 1].getTime());
  }, [metrics, selectedMapMetric]);

  const currentTimelineDate = useMemo(
    () => pickTimelineDate(timelineDates, selectedTime),
    [timelineDates, selectedTime]
  );

  const handleMetricChange = useCallback(
    (nextMetric: MetricType) => {
      if (nextMetric === selectedMapMetric) return;
      const { center, zoom } = useStore.getState().mapState;
      telemetry.log('map_metric_select', {
        metric: nextMetric,
        prev_metric: selectedMapMetric,
        center,
        zoom,
        region_id: regionId ?? null,
      });
      // Stop backend work for the layer we are leaving.
      if (regionId) void queryClient.cancelQueries({ queryKey: ['metrics', regionId] });
      void queryClient.cancelQueries({ queryKey: ['tiles', 'template', selectedMapMetric] });
      setSelectedMapMetric(nextMetric);
      setSelectedGranularity(null);
      setIsTimelinePlaying(false);
    },
    [queryClient, regionId, selectedMapMetric]
  );

  const handleTimelineChange = useCallback((date: Date) => setSelectedTime(date.getTime()), []);

  const clearClientTileCache = useCallback(() => {
    setTileCacheBustByMetric((prev) => ({
      ...prev,
      [selectedMapMetric]: Date.now(),
    }));
    queryClient.resetQueries({ queryKey: ['tiles'] });
    if (regionId) queryClient.resetQueries({ queryKey: ['metrics', regionId] });
  }, [queryClient, regionId, selectedMapMetric]);

  const handleClearCache = useCallback(async () => {
    if (isClearingTileCache) return;
    setIsClearingTileCache(true);
    try {
      await api.clearTileCacheMetric(selectedMapMetric);
    } catch (err) {
      console.warn(`Failed to clear tile cache for ${selectedMapMetric}:`, err);
    } finally {
      clearClientTileCache();
      setIsClearingTileCache(false);
    }
  }, [clearClientTileCache, isClearingTileCache, selectedMapMetric]);

  if (!regionId) {
    return (
      <div className="map-page">
        <div className="map-page-empty">
          <h2>No region selected</h2>
          <p>Pick a region to see it on the map.</p>
          <Link to="/regions" className="btn btn-primary">Browse regions</Link>
        </div>
      </div>
    );
  }

  // While the time series loads, show the end of the chosen range so the map
  // is never empty.
  const tileDate = formatDateYYYYMMDD(currentTimelineDate) ?? endDate ?? undefined;

  return (
    <div className="map-page">
      <MapToolbar
        lead={
          <>
            <Link to={`/analysis/${regionId}`} className="btn btn-outline map-page-back-btn">
              Back
            </Link>
            <div className="map-page-name">
              {regionIsError ? `Error: ${formatApiError(regionError)}` : (region?.name ?? 'Loading…')}
            </div>
          </>
        }
        metric={selectedMapMetric}
        onMetricChange={handleMetricChange}
        granularity={granularity}
        supportedGranularities={supportedGranularities}
        onGranularityChange={setSelectedGranularity}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        showDates
        overlayEnabled={overlayEnabled}
        onOverlayToggle={() => setOverlayEnabled((prev) => !prev)}
        onRefresh={() => {
          void handleClearCache();
        }}
        refreshing={isClearingTileCache}
      />

      <div className="map-page-body" ref={fullscreenTargetRef}>
        <div className="map-page-map">
          {region && (
            <MapView
              regions={[region]}
              selectedMetric={selectedMapMetric}
              overlayEnabled={overlayEnabled}
              tileGranularity={granularity}
              tileDate={tileDate}
              tileCacheBustKey={tileCacheBustByMetric[selectedMapMetric]}
              onOverlayLoadingChange={setOverlayIsLoading}
              onMapReady={setMapInstance}
            />
          )}

          {fullscreen.enabled && (
            <FullscreenButton isFullscreen={fullscreen.isFullscreen} onClick={fullscreen.toggle} />
          )}

          {overlayEnabled && (
            <div className="map-page-legend">
              <HeatmapLegend
                metric={selectedMapMetric}
                showValues={false}
                tileDate={tileDate}
                tileGranularity={granularity}
              />
            </div>
          )}
        </div>

        <div className="map-page-timeline">
          {metricsLoading ? (
            <div className="map-page-timeline-skeleton" aria-hidden="true" />
          ) : metricsIsError ? (
            <div className="map-page-hint">Couldn't load the timeline: {formatApiError(metricsError)}</div>
          ) : currentTimelineDate ? (
            <TimeSlider
              dates={timelineDates}
              selectedDate={currentTimelineDate}
              onDateChange={handleTimelineChange}
              isPlaying={isTimelinePlaying}
              playbackBlocked={overlayEnabled && overlayIsLoading}
              onPlayPause={() => setIsTimelinePlaying((prev) => !prev)}
            />
          ) : (
            <div className="map-page-hint">No data for this layer in the chosen dates.</div>
          )}
        </div>
      </div>
    </div>
  );
}
