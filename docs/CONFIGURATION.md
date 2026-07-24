# Configuration

Everything Orthodrome does is driven by a single typed config object passed to
`new Orthodrome(config)` (or the `<OrthodromeProvider config={...}>`). This page
is the full reference.

## Quick start (headless)

```ts
import { Orthodrome } from 'orthodrome';

const maps = new Orthodrome({
  serverBaseUrl: 'https://cdn.example.com/maps/',
  regions: [{ id: 'germany', country: 'de', sizeMb: 100 }],
});

await maps.init(); // hydrate persisted state + resume interrupted downloads

maps.on('region:progress', ({ region, downloadProgress, unpackProgress }) => {});
maps.on('region:ready', ({ region }) => {});
maps.on('error', ({ region, error }) => {});

maps.enqueue('germany');
// maps.pause('germany'); maps.resume('germany'); maps.remove('germany');
```

## Quick start (React)

```tsx
import { OrthodromeProvider, useRegion, OfflineMapView } from 'orthodrome';

export default function App() {
  return (
    <OrthodromeProvider
      config={{
        serverBaseUrl: 'https://cdn.example.com/maps/',
        regions: [{ id: 'germany' }],
      }}
    >
      <Screen />
    </OrthodromeProvider>
  );
}

function Screen() {
  const germany = useRegion('germany'); // { status, downloadProgress, unpackProgress }
  return <OfflineMapView style={{ flex: 1 }} center={[9.45, 48.16]} zoom={5} />;
}
```

## Config reference

| Option | Type | Default | Description |
|---|---|---|---|
| `serverBaseUrl` | `string` | — (required) | Base URL of the archive server. |
| `archivePath` | `(id) => string` | `` `${id}/rlp.zip` `` | Builds the archive path appended to `serverBaseUrl`. |
| `baseDir` | `string` | app documents dir | Where map data is stored on device. |
| `regions` | `RegionDescriptor[]` | `[]` | Static catalog of downloadable regions. |
| `chunkSize` | `number` (bytes) | `2 * 1024 * 1024` | Resumable download chunk size. |
| `maxRetries` | `number` | `5` | Retries per chunk (exponential backoff) before erroring. |
| `requestTimeoutMs` | `number` | `30000` | Per-request network timeout (default adapters). |
| `progressThrottleMs` | `number` | `500` | Min interval between progress events. |
| `progressDeltaPercent` | `number` | `3` | Min percent change between progress events. |
| `storageId` | `string` | `'orthodrome'` | MMKV instance id for the default storage adapter. |
| `debug` | `boolean` | `false` | Stream the whole pipeline to the console. |
| `logger` | `LogSink` | — | Custom log sink (implies logging on). |
| `style` | `StyleConfig` | — | Style composition (see below). |
| `adapters` | `AdapterOverrides` | — | Inject custom storage/fs/network/archive. |
| `verifyChecksum` | `boolean` | `false` | Reserved for archive integrity verification. |

### `RegionDescriptor`

```ts
interface RegionDescriptor {
  id: string;        // stable id; also the on-disk folder + style source name
  country?: string;  // optional flag/label for UI
  sizeMb?: number;   // optional advertised size for UI
  url?: string;      // explicit archive URL (overrides serverBaseUrl + archivePath)
}
```

### Building the download URL

The final URL is `serverBaseUrl + archivePath(id)`, unless a region provides an
explicit `url`.

```ts
// https://cdn.example.com/maps/germany/rlp.zip
{ serverBaseUrl: 'https://cdn.example.com/maps/', regions: [{ id: 'germany' }] }

// custom layout
{ archivePath: (id) => `countries/${id}/latest.zip` }

// per-region override
{ regions: [{ id: 'germany', url: 'https://cdn.example.com/de-2024.zip' }] }
```

## Region lifecycle

`RegionStatus`: `idle → queued → downloading → verifying → unpacking → ready`,
plus `paused` and `error`. Read it via `getRegionState(id)` or the `useRegion`
hook.

## Imperative API

```ts
await maps.init();
maps.enqueue(id);
maps.pause(id);              // keeps partial data for resume
maps.resume(id);
await maps.remove(id);       // deletes data + strips from style
maps.getRegionState(id);     // RegionState
maps.getRegionStates();      // RegionState[]
maps.getRegions();           // configured catalog
maps.getQueue();             // ordered ids
maps.getStylePath();         // file:// URL of the composed style (or null)
maps.on(event, cb);          // returns an unsubscribe fn
maps.destroy();              // detach listeners
```

## Events

| Event | Payload |
|---|---|
| `queue:changed` | `{ queue: string[] }` |
| `region:progress` | `{ region, status, downloadProgress, unpackProgress }` |
| `region:ready` | `{ region }` |
| `region:removed` | `{ region }` |
| `error` | `{ region: string \| null, error: Error }` |

## React hooks

- `useOrthodrome()` → `{ instance, regions, queue, enqueue, pause, resume, remove }`
- `useRegion(id)` → the live `RegionState` for one region

Both must be used inside `<OrthodromeProvider>`. The provider accepts either a
`config` (it builds the instance) or a ready `instance`, and `autoInit`
(default `true`) hydrates + resumes on mount.

## Style composition

Provide a base MapLibre style and a per-region layer template, and Orthodrome
wires each downloaded region's local tiles into a composed `style.json` as it
becomes ready. Omit `style` and downloads still work — you just render the tiles
yourself.

```ts
new Orthodrome({
  serverBaseUrl: '...',
  style: {
    template: require('./assets/osm-liberty.json'),        // base style
    layerTemplate: require('./assets/region_layers.json'), // per-region layers
    layerKeys: { germany: 6, austria: 1 },                 // fills LAYER_ID placeholder
  },
});
```

Full `StyleConfig`:

| Field | Default | Description |
|---|---|---|
| `template` | — | Base MapLibre style object. |
| `layerTemplate` | — | Per-region layer array (with placeholders). |
| `layerKeys` | `{}` | Region id → value for the `LAYER_ID` placeholder. |
| `regionPlaceholder` | `'TEMPLATE_REGION'` | Placeholder replaced by region id. |
| `layerIdPlaceholder` | `'LAYER_ID'` | Placeholder replaced by the layer key. |
| `fileName` | `'style.json'` | Working style filename under `baseDir`. |
| `metadataFile` | `'metadata.json'` | Tile metadata filename inside a region folder. |
| `tilePattern` | `'{z}/{x}/{y}.pbf'` | Local tile path pattern. |

`getStylePath()` returns `file://…/style.json`; feed it to `OfflineMapView` (it
reads it from context automatically) or your own MapLibre `Map`.

## `OfflineMapView`

```tsx
<OfflineMapView
  style={{ flex: 1 }}
  center={[9.45, 48.16]}   // [lng, lat] — renders a Camera when set
  zoom={5}
  minZoom={4}
  maxZoom={16}
  markers={[
    { id: 'berlin', coordinate: [13.405, 52.52], children: <YourPin /> },
  ]}
/>
```

The style URL defaults to the surrounding provider's composed style. MapLibre is
loaded lazily; markers use `MarkerView`. Requires the New Architecture (see
[INSTALLATION.md](./INSTALLATION.md)).

## Custom adapters

Replace any side-effecting layer. Handy for tests, custom backends, or avoiding
a native dependency.

```ts
import {
  Orthodrome,
  RNFSNetworkAdapter,
  InMemoryStorageAdapter,
} from 'orthodrome';

new Orthodrome({
  serverBaseUrl: '...',
  adapters: {
    network: new RNFSNetworkAdapter(),        // more reliable on Android
    storage: new InMemoryStorageAdapter(),    // skip MMKV
    // fileSystem: new MyFileSystemAdapter(),
    // archive: new MyArchiveAdapter(),
  },
});
```

Adapter interfaces (`StorageAdapter`, `FileSystemAdapter`, `NetworkAdapter`,
`ArchiveAdapter`) are all exported.

## Logging

```ts
new Orthodrome({ serverBaseUrl: '...', debug: true }); // console

new Orthodrome({
  serverBaseUrl: '...',
  logger: (level, message, meta) => myLogger[level](message, meta), // custom sink
});
```

## Server requirements

The default (resumable) downloader needs the server to:

- answer `HEAD` with a `Content-Length`, and
- support HTTP `Range` requests (returning `206 Partial Content`).

If the server ignores `Range` (returns `200`), Orthodrome logs a warning; use a
server that supports ranges, or a network adapter that downloads the whole file.
