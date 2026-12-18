import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../services/api';
import type { Granularity, MetricType, TileTemplateResponse } from '../types';

/**
 * A tile template only differs between dates by the date segment of its URL,
 * so once we have one for a metric + granularity we can build the rest locally.
 * That makes scrubbing the timeline instant instead of one request per step.
 */
function templateForBucket(
  base: TileTemplateResponse | undefined,
  dateBucket: string | undefined,
): TileTemplateResponse | undefined {
  if (!base || !dateBucket) return undefined;
  if (base.date_bucket === dateBucket) return base;

  const segment = `/${base.date_bucket}/`;
  if (!base.tile_url.includes(segment)) return undefined;
  return {
    ...base,
    date_bucket: dateBucket,
    tile_url: base.tile_url.replace(segment, `/${dateBucket}/`),
  };
}

export function useTileTemplate(
  metric: MetricType | undefined,
  dateBucket: string | undefined,
  granularity: Granularity | undefined,
  options: { enabled?: boolean } = {},
) {
  const enabled = Boolean(metric && dateBucket && granularity) && (options.enabled ?? true);

  const baseQuery = useQuery({
    queryKey: ['tiles', 'template', metric, 'base', granularity],
    queryFn: ({ signal }) =>
      api.getTileTemplate(
        { metric: metric!, date_bucket: dateBucket!, granularity: granularity! },
        { signal },
      ),
    enabled,
    staleTime: 1000 * 60 * 10,
  });

  const derived = useMemo(
    () => templateForBucket(baseQuery.data, dateBucket),
    [baseQuery.data, dateBucket],
  );

  // Fallback for a URL shape we cannot rewrite: ask the server for this date.
  const exactQuery = useQuery({
    queryKey: ['tiles', 'template', metric, dateBucket, granularity],
    queryFn: ({ signal }) =>
      api.getTileTemplate(
        { metric: metric!, date_bucket: dateBucket!, granularity: granularity! },
        { signal },
      ),
    enabled: enabled && baseQuery.isSuccess && !derived,
    staleTime: 1000 * 60 * 10,
  });

  const data = derived ?? exactQuery.data;
  const isLoading = enabled && !data && (baseQuery.isLoading || exactQuery.isLoading);

  return {
    data,
    isLoading,
    isFetching: isLoading,
    isError: baseQuery.isError || exactQuery.isError,
    error: baseQuery.error ?? exactQuery.error,
  };
}
