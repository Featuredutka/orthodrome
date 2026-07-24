import { createElement, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { OrthodromeContext } from '../react/context';

/** A point marker rendered on the map at `coordinate` (`[longitude, latitude]`). */
export interface OfflineMapMarker {
  id: string;
  coordinate: [number, number];
  /** The marker's visual (e.g. a pressable pin). Supply your own look + tap. */
  children?: ReactNode;
}

export interface OfflineMapViewProps {
  /**
   * Explicit `file://` style URL. Defaults to the composed style from the
   * surrounding {@link OrthodromeProvider} (`Orthodrome.getStylePath()`).
   */
  styleUrl?: string;
  style?: StyleProp<ViewStyle>;
  /** Initial map center as `[longitude, latitude]`. Renders a Camera when set. */
  center?: [number, number];
  /** Initial zoom level (used with `center`). */
  zoom?: number;
  /** Optional camera zoom clamps. */
  minZoom?: number;
  maxZoom?: number;
  /** Markers to render. Each supplies its own visual via `children`. */
  markers?: OfflineMapMarker[];
  children?: ReactNode;
  /** Any extra props are forwarded to the underlying MapLibre map component. */
  [key: string]: unknown;
}

type MapLibreModule = {
  MapView?: unknown;
  Map?: unknown;
  Camera?: unknown;
  MarkerView?: unknown;
  PointAnnotation?: unknown;
};
type Renderable = (props: Record<string, unknown>) => ReactElement | null;

let warned = false;

/**
 * Thin wrapper around MapLibre's map component, bound to the offline style
 * Orthodrome composes.
 *
 * Resolves the style URL (from prop or the surrounding provider) and, when a
 * `center` is given, renders a MapLibre `Camera` for you — so the example and
 * most apps need no direct `@maplibre/maplibre-react-native` import. MapLibre is
 * loaded lazily: if the peer dependency isn't installed, this renders nothing
 * (and warns once) rather than breaking the bundle.
 *
 * Targets `@maplibre/maplibre-react-native` v11 (Camera `initialViewState`).
 */
export function OfflineMapView(props: OfflineMapViewProps) {
  const {
    styleUrl,
    style,
    center,
    zoom,
    minZoom,
    maxZoom,
    markers,
    children,
    ...rest
  } = props;
  const instance = useContext(OrthodromeContext);
  const resolvedStyle = styleUrl ?? instance?.getStylePath() ?? undefined;

  let MapLibre: MapLibreModule | null = null;
  try {
    // @ts-ignore optional peer dependency, resolved by Metro at bundle time
    MapLibre = require('@maplibre/maplibre-react-native') as MapLibreModule;
  } catch {
    MapLibre = null;
  }

  const MapComponent = (MapLibre?.MapView ?? MapLibre?.Map) as
    Renderable | undefined;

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

  const CameraComponent = MapLibre?.Camera as Renderable | undefined;
  const cameraElement =
    center && CameraComponent
      ? createElement(CameraComponent, {
          key: 'orthodrome-camera',
          minZoom,
          maxZoom,
          initialViewState: { center, zoom: zoom ?? 5 },
        })
      : null;

  // Prefer MarkerView (a live RN view, best for interactivity); fall back to
  // PointAnnotation on older MapLibre builds.
  const usesMarkerView = Boolean(MapLibre?.MarkerView);
  const MarkerComponent = (MapLibre?.MarkerView ??
    MapLibre?.PointAnnotation) as Renderable | undefined;
  const markerElements =
    markers && MarkerComponent
      ? markers.map((marker) =>
          createElement(
            MarkerComponent,
            usesMarkerView
              ? { key: marker.id, coordinate: marker.coordinate }
              : {
                  key: marker.id,
                  id: marker.id,
                  coordinate: marker.coordinate,
                },
            marker.children
          )
        )
      : null;

  return createElement(
    MapComponent,
    { mapStyle: resolvedStyle, style, ...rest },
    cameraElement,
    markerElements,
    children
  );
}
