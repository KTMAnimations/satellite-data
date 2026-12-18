import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { Map as LeafletMap } from 'leaflet';

/** Fullscreen for a map panel; tells Leaflet to re-measure when the size changes. */
export function useFullscreen(targetRef: RefObject<HTMLElement>, map: LeafletMap | null) {
  const enabled = typeof document !== 'undefined' && document.fullscreenEnabled;
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggle = useCallback(async () => {
    const target = targetRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement === target) {
        await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement) await document.exitFullscreen();
      await target.requestFullscreen();
    } catch (err) {
      console.warn('Failed to toggle fullscreen:', err);
    }
  }, [targetRef]);

  useEffect(() => {
    if (!enabled) return;
    const handleChange = () => {
      const target = targetRef.current;
      setIsFullscreen(Boolean(target && document.fullscreenElement === target));
      if (map) requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    };
    document.addEventListener('fullscreenchange', handleChange);
    return () => document.removeEventListener('fullscreenchange', handleChange);
  }, [enabled, map, targetRef]);

  return { enabled, isFullscreen, toggle };
}
