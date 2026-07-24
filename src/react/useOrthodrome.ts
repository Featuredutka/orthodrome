import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { OrthodromeContext } from './context';
import type { Orthodrome } from '../Orthodrome';
import type { RegionState } from '../types';

export interface UseOrthodromeResult {
  /** The underlying instance, for advanced/imperative use. */
  instance: Orthodrome;
  /** Live durable state for every known region. */
  regions: RegionState[];
  /** Ordered ids currently in the download queue. */
  queue: string[];
  enqueue: (regionId: string) => void;
  pause: (regionId: string) => Promise<void>;
  resume: (regionId: string) => void;
  remove: (regionId: string) => Promise<void>;
}

/**
 * Access the queue + all region states and the imperative controls, re-rendering
 * as progress events arrive. Must be used within an {@link OrthodromeProvider}.
 */
export function useOrthodrome(): UseOrthodromeResult {
  const instance = useContext(OrthodromeContext);
  if (!instance) {
    throw new Error(
      '[orthodrome] useOrthodrome must be used within <OrthodromeProvider>.'
    );
  }

  const [regions, setRegions] = useState<RegionState[]>(() =>
    instance.getRegionStates()
  );
  const [queue, setQueue] = useState<string[]>(() => instance.getQueue());

  useEffect(() => {
    const refreshRegions = () => setRegions(instance.getRegionStates());
    const unsubscribers = [
      instance.on('region:progress', refreshRegions),
      instance.on('region:ready', refreshRegions),
      instance.on('region:removed', refreshRegions),
      instance.on('error', refreshRegions),
      instance.on('queue:changed', ({ queue: next }) => setQueue(next)),
    ];
    // Sync once in case state changed between render and effect.
    refreshRegions();
    setQueue(instance.getQueue());
    return () => unsubscribers.forEach((off) => off());
  }, [instance]);

  const enqueue = useCallback((id: string) => instance.enqueue(id), [instance]);
  const pause = useCallback((id: string) => instance.pause(id), [instance]);
  const resume = useCallback((id: string) => instance.resume(id), [instance]);
  const remove = useCallback((id: string) => instance.remove(id), [instance]);

  return useMemo(
    () => ({ instance, regions, queue, enqueue, pause, resume, remove }),
    [instance, regions, queue, enqueue, pause, resume, remove]
  );
}
