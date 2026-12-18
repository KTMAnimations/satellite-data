import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Map as LeafletMap } from 'leaflet';
import { useSearchParams } from 'react-router-dom';
import { MapView } from '../components/Map/MapContainer';
import { HeatmapLegend } from '../components/Map/HeatmapLegend';
import { TimeSlider } from '../components/Charts/TimeSlider';
import { useStore } from '../store';
import api from '../services/api';
import { telemetry } from '../services/telemetry';
import { useDataCoverage } from '../hooks/useDataCoverage';
import type { Granularity, MetricType } from '../types';
import {
  estimateBucketCount,
  getRecommendedGranularity,
  METRICS_MAX_TIMESERIES_POINTS_DEFAULT,
  METRIC_OPTIONS,
  METRIC_SUPPORTED_GRANULARITIES,
} from '../config/metrics';
import { formatDateYYYYMMDD } from '../utils/dates';
import {
  buildTimelineDates,
  clampToCoverage,
  formatFrameLabel,
  getLayerCoverage,
  pickTimelineDate,
} from '../utils/timeline';
import { useFullscreen } from '../hooks/useFullscreen';
import { FullscreenButton, MapToolbar } from './mapPageShared';
import './MapPage.css';

function metricFromParam(value: string | null): MetricType | null {
  const candidate = (value ?? '').trim();
  return METRIC_OPTIONS.some((opt) => opt.value === candidate) ? (candidate as MetricType) : null;
}

export function FullMapPage() {
  const dateRange = useStore((state) => state.dateRange);
  const setDateRange = useStore((state) => state.setDateRange);
  const queryClient = useQueryClient();
  const fullscreenTargetRef = useRef<HTMLDivElement>(null);
  const [searchParams] = useSearchParams();

  const [selectedMapMetric, setSelectedMapMetric] = useState<MetricType>(
    () => metricFromParam(searchParams.get('metric')) ?? 'nightlights'
  );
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

  const metricParam = metricFromParam(searchParams.get('metric'));
  useEffect(() => {
    if (metricParam) setSelectedMapMetric(metricParam);
  }, [metricParam]);

  useEffect(() => {
    if (!mapInstance) return;

    const rawLat = searchParams.get('lat');
    const rawLng = searchParams.get('lng');
    const rawZoom = searchParams.get('zoom');
    if (rawLat === null || rawLng === null || rawZoom === null) return;

    const lat = Number(rawLat.trim());
    const lng = Number(rawLng.trim());
    const zoom = Number(rawZoom.trim());
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(zoom)) return;

    mapInstance.setView([lat, lng], zoom, { animate: false });
    useStore.getState().updateMapState({ center: [lat, lng], zoom });
  }, [mapInstance, searchParams]);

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

  // Satellites publish with a delay (days to months, depending on the product).
  // Stop the timeline at the newest frame that actually has imagery.
  const coverageQuery = useDataCoverage();
  const coverageSettled = !coverageQuery.isPending;
  const layerCoverage = getLayerCoverage(coverageQuery.data, selectedMapMetric, granularity);
  const latestTime = layerCoverage.latest?.getTime() ?? null;

  const allDates = useMemo(
    () => buildTimelineDates(dateRange.start, dateRange.end, granularity),
    [dateRange.end, dateRange.start, granularity]
  );
  const timelineDates = useMemo(
    () => clampToCoverage(allDates, latestTime === null ? null : new Date(latestTime)),
    [allDates, latestTime]
  );
  const timelineIsClamped = timelineDates.length < allDates.length;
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
        region_id: null,
      });
      void queryClient.cancelQueries({ queryKey: ['tiles', 'template', selectedMapMetric] });
      setSelectedMapMetric(nextMetric);
      setSelectedGranularity(null);
      setIsTimelinePlaying(false);
    },
    [queryClient, selectedMapMetric]
  );

  const handleTimelineChange = useCallback((date: Date) => setSelectedTime(date.getTime()), []);

  const clearClientTileCache = useCallback(() => {
    setTileCacheBustByMetric((prev) => ({
      ...prev,
      [selectedMapMetric]: Date.now(),
    }));
    queryClient.resetQueries({ queryKey: ['tiles'] });
  }, [queryClient, selectedMapMetric]);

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

  // Hold the layer back until we know how recent the imagery is, so the first
  // thing drawn is a real frame rather than a blank month.
  const tileDate = coverageSettled
    ? (formatDateYYYYMMDD(currentTimelineDate) ?? formatDateYYYYMMDD(dateRange.end) ?? undefined)
    : undefined;
  const showTimeline = !layerCoverage.isStatic;

  return (
    <div className="map-page">
      <MapToolbar
        metric={selectedMapMetric}
        onMetricChange={handleMetricChange}
        granularity={granularity}
        supportedGranularities={supportedGranularities}
        onGranularityChange={setSelectedGranularity}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        showDates={showTimeline}
        overlayEnabled={overlayEnabled}
        onOverlayToggle={() => setOverlayEnabled((prev) => !prev)}
        onRefresh={() => {
          void handleClearCache();
        }}
        refreshing={isClearingTileCache}
      />

      <div className="map-page-body" ref={fullscreenTargetRef}>
        <div className="map-page-map">
          <MapView
            regions={[]}
            selectedMetric={selectedMapMetric}
            overlayEnabled={overlayEnabled}
            tileGranularity={granularity}
            tileDate={tileDate}
            tileCacheBustKey={tileCacheBustByMetric[selectedMapMetric]}
            onOverlayLoadingChange={setOverlayIsLoading}
            onMapReady={setMapInstance}
            selectedRegion={null}
          />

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
          {!showTimeline ? (
            <div className="map-page-hint">
              This layer is a single snapshot, so there is no timeline to play.
            </div>
          ) : !coverageSettled ? (
            <div className="map-page-timeline-skeleton" aria-hidden="true" />
          ) : currentTimelineDate ? (
            <TimeSlider
              dates={timelineDates}
              selectedDate={currentTimelineDate}
              onDateChange={handleTimelineChange}
              isPlaying={isTimelinePlaying}
              playbackBlocked={overlayEnabled && overlayIsLoading}
              onPlayPause={() => setIsTimelinePlaying((prev) => !prev)}
              note={
                timelineIsClamped
                  ? `Newest imagery: ${formatFrameLabel(timelineDates[timelineDates.length - 1], granularity)}`
                  : undefined
              }
            />
          ) : (
            <div className="map-page-hint">Pick a start date that comes before the end date.</div>
          )}
        </div>
      </div>
    </div>
  );
}
