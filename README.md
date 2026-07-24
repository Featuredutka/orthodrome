# orthodrome

Offline vector-map management for **React Native + MapLibre GL**.

Orthodrome takes pre-tiled map archives from your server and turns them into
ready-to-render offline maps on device: resumable chunked downloads, a
persistent download queue, single-flight archive extraction, and automatic
MapLibre style composition — all behind a small, typed API.

The core is **headless** (no Redux, SQLite, or UI dependencies) and every
side-effecting concern sits behind a swappable adapter, so it's fully
unit-testable off-device. Optional React hooks and a MapLibre view wrapper are
included.

## Pipeline

```
enqueue(region)
   → download   (resumable HTTP Range chunks → {region}.zip)
   → unpack     (extract {region}/{z}/{x}/{y}.pbf, rewrite tile metadata)
   → style      (merge region layers + vector source into style.json)
   → ready      (render with OfflineMapView / your own MapView)
```

Tiling itself runs **server-side** (e.g. tilemaker); the device only downloads
and unpacks the pre-split `.pbf` archives.

## Installation

```sh
npm install orthodrome
cd ios && pod install && cd ..
```

That's the whole install — the native dependencies (MapLibre, RNFS, blob-util,
zip-archive, MMKV + Nitro) come along automatically. **Requires the New
Architecture** and Android `minSdkVersion` ≥ 23.

See **[docs/INSTALLATION.md](./docs/INSTALLATION.md)** for platform setup and
**[docs/CONFIGURATION.md](./docs/CONFIGURATION.md)** for the full config
reference.

## Quick start (headless)

```ts
import { Orthodrome } from 'orthodrome';

const maps = new Orthodrome({
  serverBaseUrl: 'https://cdn.example.com/maps/',
  // archivePath defaults to `${id}/rlp.zip`
  regions: [{ id: 'germany', country: 'de', sizeMb: 100 }],
});

await maps.init(); // hydrate persisted state + resume interrupted downloads

maps.on('region:progress', ({ region, downloadProgress, unpackProgress }) => {
  console.log(region, downloadProgress, unpackProgress);
});
maps.on('region:ready', ({ region }) => console.log(region, 'is offline'));
maps.on('error', ({ region, error }) => console.warn(region, error));

maps.enqueue('germany');
// later: maps.pause('germany'); maps.resume('germany'); maps.remove('germany');
```

## React

```tsx
import { OrthodromeProvider, useRegion, OfflineMapView } from 'orthodrome';

function App() {
  return (
    <OrthodromeProvider config={{ serverBaseUrl: 'https://cdn.example.com/maps/', regions: [{ id: 'germany' }] }}>
      <MapScreen />
    </OrthodromeProvider>
  );
}

function MapScreen() {
  const germany = useRegion('germany'); // { status, downloadProgress, unpackProgress }
  return <OfflineMapView style={{ flex: 1 }} />;
}
```

`useOrthodrome()` exposes the full queue, all region states, and the
`enqueue/pause/resume/remove` controls.

## Style composition (optional)

Pass a base MapLibre style and a per-region layer template to have Orthodrome
compose the offline style for you (same approach as the reference app). Omit
`style` and it will download + unpack only, leaving rendering to you.

```ts
new Orthodrome({
  serverBaseUrl: '...',
  style: {
    template: require('./osm-liberty.json'),
    layerTemplate: require('./region_layers_template.json'),
    layerKeys: { germany: 6 }, // fills the LAYER_ID placeholder
  },
});
```

## Custom adapters

Inject any of `storage`, `fileSystem`, `network`, `archive` to replace the
defaults (e.g. AsyncStorage instead of MMKV, or in-memory fakes for tests):

```ts
import { Orthodrome, InMemoryStorageAdapter } from 'orthodrome';

new Orthodrome({
  serverBaseUrl: '...',
  adapters: { storage: new InMemoryStorageAdapter() },
});
```

## Status

`OfflineMapView` is a v1 scaffold (thin MapLibre wrapper). Offline-aware camera
bounds and marker helpers land in the next phase. See `IMPLEMENTATION_PLAN.md`.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
