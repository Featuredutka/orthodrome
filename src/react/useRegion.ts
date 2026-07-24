import { useContext, useEffect, useState } from 'react';
import { OrthodromeContext } from './context';
import type { RegionState } from '../types';

/**
 * Subscribe to a single region's live {@link RegionState}. Re-renders only when
 * that region changes. Must be used within an {@link OrthodromeProvider}.
 */
export function useRegion(regionId: string): RegionState {
  const instance = useContext(OrthodromeContext);
  if (!instance) {
    throw new Error(
      '[orthodrome] useRegion must be used within <OrthodromeProvider>.'
    );
  }

  const [state, setState] = useState<RegionState>(() =>
    instance.getRegionState(regionId)
  );

  useEffect(() => {
    const sync = () => setState(instance.getRegionState(regionId));
    sync();
    const unsubscribers = [
      instance.on('region:progress', (p) => {
        if (p.region === regionId) sync();
      }),
      instance.on('region:ready', (p) => {
        if (p.region === regionId) sync();
      }),
      instance.on('region:removed', (p) => {
        if (p.region === regionId) sync();
      }),
      instance.on('error', (p) => {
        if (p.region === regionId) sync();
      }),
    ];
    return () => unsubscribers.forEach((off) => off());
  }, [instance, regionId]);

  return state;
}
