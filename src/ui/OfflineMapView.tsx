import { createElement, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { OrthodromeContext } from '../react/context';

export interface OfflineMapViewProps {
  /**
   * Explicit `file://` style URL. Defaults to the composed style from the
   * surrounding {@link OrthodromeProvider} (`Orthodrome.getStylePath()`).
   */
  styleUrl?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** Any extra props are forwarded to the underlying MapLibre `MapView`. */
  [key: string]: unknown;
}

let warned = false;

/**
 * SCAFFOLD (v1 stub) — thin wrapper around MapLibre's map component, bound to
 * the offline style Orthodrome composes.
 *
 * This intentionally covers only the essentials for now: it resolves the style
 * URL (from prop or provider) and forwards everything to
 * `@maplibre/maplibre-react-native`. The next phase fleshes this out with
 * offline-aware camera bounds, marker helpers, and lifecycle wiring. If the
 * MapLibre peer dependency isn't installed, it renders nothing (and warns once).
 */
export function OfflineMapView(props: OfflineMapViewProps) {
  const { styleUrl, style, children, ...rest } = props;
  const instance = useContext(OrthodromeContext);
  const resolvedStyle = styleUrl ?? instance?.getStylePath() ?? undefined;

  let MapLibre: { MapView?: unknown; Map?: unknown } | null = null;
  try {
    // @ts-ignore optional peer dependency, resolved by Metro at bundle time
    MapLibre = require('@maplibre/maplibre-react-native');
  } catch {
    MapLibre = null;
  }

  const MapComponent = (MapLibre?.MapView ?? MapLibre?.Map) as
    ((props: Record<string, unknown>) => ReactElement | null) | undefined;

  if (!MapComponent) {
    if (!warned) {
      warned = true;

      console.warn(
        '[orthodrome] OfflineMapView requires "@maplibre/maplibre-react-native". ' +
          'Install it to render the map.'
      );
    }
    return null;
  }

  return createElement(
    MapComponent,
    { mapStyle: resolvedStyle, style, ...rest },
    children
  );
}
