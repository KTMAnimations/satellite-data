import { queryOptions, useQuery } from '@tanstack/react-query';
import api from '../services/api';

/** How recent each layer's imagery is. Changes a few times a day at most. */
export const dataCoverageQuery = queryOptions({
  queryKey: ['tiles', 'coverage'],
  queryFn: ({ signal }) => api.getDataCoverage({ signal }),
  staleTime: 1000 * 60 * 15,
  gcTime: 1000 * 60 * 60,
  retry: 1,
});

export function useDataCoverage() {
  return useQuery(dataCoverageQuery);
}
