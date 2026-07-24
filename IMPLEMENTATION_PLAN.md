# Orthodrome — Implementation Plan

Offline vector-map management for React Native + MapLibre GL. A headless,
framework-agnostic engine that downloads pre-tiled map archives, unpacks them to
local storage, wires them into a MapLibre style, and exposes progress/control to
any UI.

> Derived from the proven `rupo` pipeline, re-architected for reuse: no Redux,
> SQLite, i18n, or app globals in the core. Pluggable adapters, typed public API,
> resumable downloads, persistent queue, real error handling.

---

## 1. Confirmed decisions

| Area          | Decision |
|---------------|----------|
| Tiling model  | Server pre-tiles with tilemaker → device downloads pre-split `.zip` of `{z}/{x}/{y}.pbf`. No on-device tiling. |
| API style     | Headless TS core (event emitter + async API) + optional `useOrthodrome()` React hooks. Zero state-library dependency. |
| Storage       | Typed `init()` config object (optionally persisted to JSON) + MMKV for runtime queue/progress state, behind a swappable `StorageAdapter`. |
| v1 scope      | Full logic core now (Config, Queue, Engine, Downloader, Unpacker, StyleManager, ProgressStore). `OfflineMapView` MapLibre wrapper scaffolded as a thin stub for next phase. |
| Package       | Existing `create-react-native-library` scaffold (bob, `module` + `typescript` targets, pure JS/TS). |

---

## 2. The algorithm (what the core actually does)

Per region, driven by the queue:

1. **Resolve** the region descriptor → remote archive URL + local paths.
2. **Download (resumable):** `HEAD` for total size; read local partial size;
   `Range`-fetch fixed-size chunks; append to `{region}.zip`; emit throttled
   progress. Resume across restarts because the partial file + persisted queue
   survive.
3. **Verify:** optional checksum/size assertion before unpacking (new — closes a
   rupo gap where a truncated zip could be unpacked).
4. **Unpack:** extract `{region}/{z}/{x}/{y}.pbf` + `metadata.json` via
   `react-native-zip-archive`; rewrite `metadata.json.tiles[0]` to the local
   `file://` path. Single-flight unpack lock; further completed downloads queue
   behind it.
5. **Style:** merge the region's layer template into the working
   `style.json`, add a vector `source` pointing at the local metadata; write back
   atomically.
6. **Finalize:** delete the `.zip`, mark region `ready`, persist state, emit
   `region:ready`. Consumer points `OfflineMapView` (or their own MapLibre
   `MapView`) at the local style path.

Deletion reverses steps 4–6: remove tiles dir, strip the source + layers from the
style, clear persisted progress.

---

## 3. Architecture

```
orthodrome (headless core, pure TS)
├── config/
│   ├── OrthodromeConfig.ts      # typed config schema + defaults + validation
│   └── configStore.ts           # init(), get(), update(); optional JSON persist
├── queue/
│   ├── DownloadQueue.ts         # ordered, deduped, cancellable, persistent
│   └── types.ts                 # QueueItem, QueueState
├── engine/
│   ├── MapProcessor.ts          # orchestrator: drains queue, runs pipeline
│   ├── Downloader.ts            # resumable chunked Range download
│   ├── Unpacker.ts              # zip extract + metadata rewrite, single-flight
│   └── StyleManager.ts          # merge/remove region layers+sources in style.json
├── storage/
│   ├── StorageAdapter.ts        # interface: kv state + file ops
│   ├── MMKVStorageAdapter.ts    # default runtime state store
│   └── FileSystem.ts            # RNFS/blob-util wrapper (exists/size/read/write/rm)
├── progress/
│   └── ProgressStore.ts         # per-region download/unpack/status, persisted
├── events/
│   └── EventEmitter.ts          # typed emitter (region:progress, region:ready, error…)
├── react/
│   ├── OrthodromeProvider.tsx   # optional context
│   ├── useOrthodrome.ts         # queue + global state hook
│   └── useRegion.ts             # single-region progress hook
├── ui/
│   └── OfflineMapView.tsx       # STUB: thin MapLibre wrapper (next phase)
├── types.ts                     # public shared types
└── index.tsx                    # public surface (Orthodrome facade + exports)
```

### Design principles
- **Dependency inversion:** network, filesystem, storage, unzip each sit behind an
  interface. Defaults ship (blob-util, RNFS, MMKV, zip-archive) but are swappable —
  makes the core unit-testable without a device.
- **No global singletons:** one `Orthodrome` instance owns its queue/engine/state.
  A default instance is exported for convenience.
- **Everything async + event-driven:** the engine never touches UI. Consumers
  subscribe to events or use hooks.
- **Peer deps, not hard deps:** `@maplibre/maplibre-react-native`,
  `react-native-blob-util`, `react-native-fs`, `react-native-zip-archive`,
  `react-native-mmkv` declared as `peerDependencies`.

---

## 4. Public API (draft)

```ts
import { Orthodrome } from 'orthodrome';

const maps = new Orthodrome({
  serverBaseUrl: 'https://cdn.example.com/maps/',
  archivePath:   (region) => `${region}/rlp.zip`,   // how to build the URL
  baseDir:       undefined,                          // defaults to DocumentDir
  styleTemplate: require('./osm-liberty.json'),      // base MapLibre style
  layerTemplate: require('./region_layers.json'),    // per-region layers
  regions: [{ id: 'germany', country: 'de', sizeMb: 100 }],
  chunkSize: 2 * 1024 * 1024,
  maxRetries: 5,
  verifyChecksum: false,
});

await maps.init();                    // hydrate persisted state
maps.enqueue('germany');              // add to download queue
maps.pause('germany');                // pause / resume / cancel
maps.remove('germany');               // delete downloaded map
maps.getRegionState('germany');       // { status, downloadProgress, unpackProgress }
maps.getStylePath();                  // file:// path to the live style
maps.on('region:progress', ({ region, downloadProgress, unpackProgress }) => {});
maps.on('region:ready',    ({ region }) => {});
maps.on('error',           ({ region, error }) => {});

// React
const { regions, enqueue, remove } = useOrthodrome();
const { status, downloadProgress } = useRegion('germany');
```

**Region status** enum: `idle → queued → downloading → verifying → unpacking → ready`
(plus `paused`, `error`).

---

## 5. Key improvements over rupo

| rupo pain point | Orthodrome fix |
|---|---|
| Config = hardcoded module constants | Typed `init()` config, validated, per-instance |
| Queue = array, O(n) remove, non-persistent | Ordered map-backed queue, O(1) ops, persisted to MMKV, survives restart |
| Engine couples network/fs/redux/DB/i18n | Separated Downloader / Unpacker / StyleManager behind interfaces |
| `failedAttempts` counter does nothing | Real retry w/ exponential backoff + `error` events + max-retry surfacing |
| No integrity check | Optional size/checksum verify before unpack |
| Global singletons in `App.tsx` | Encapsulated instance; default export for convenience |
| Progress in Redux + SQLite | Framework-agnostic ProgressStore + optional hooks |
| Non-atomic style writes | Write-temp-then-rename to avoid corrupt style on crash |
| Manual base64 chunk append | Kept (proven), but wrapped + tested + cancellation-safe |

---

## 6. Implementation phases

**Phase 0 — Foundations**
Clean scaffold (`multiply.tsx` → real modules), add peer deps + dev types, set up
`types.ts`, event emitter, `StorageAdapter` + `FileSystem` interfaces & default
impls. Unit-test harness with in-memory adapters.

**Phase 1 — Config + Storage**
`OrthodromeConfig` schema, defaults, validation; `configStore`; MMKV adapter;
JSON-persist option. Tests.

**Phase 2 — Queue + Progress**
`DownloadQueue` (enqueue/dedupe/remove/pause/persist) + `ProgressStore`. Tests for
ordering, cancellation, restart hydration.

**Phase 3 — Engine**
`Downloader` (resumable chunked Range + backoff), `Unpacker` (extract + metadata
rewrite + single-flight lock), `StyleManager` (atomic merge/strip). `MapProcessor`
orchestrator wiring queue → pipeline → events. Tests with mocked network/fs.

**Phase 4 — React layer**
`OrthodromeProvider`, `useOrthodrome`, `useRegion`. `OfflineMapView` stub exporting
a MapLibre `MapView` bound to the live style path.

**Phase 5 — Facade + polish**
`Orthodrome` class + `index.tsx` public surface. README with quickstart. Wire the
`example/` app to a demo region. `bob build` + `tsc` typecheck green.

---

## 7. Testing & verification
- Jest unit tests per module using in-memory Storage/FileSystem/Network adapters
  (no device needed) — queue ordering, resume math, backoff, style merge/strip,
  state hydration.
- `yarn typecheck` (tsc) and `yarn lint` clean.
- `bob build` produces `lib/module` + `lib/typescript`.
- Manual smoke path documented for the `example/` app against a real archive URL.

---

## 8. Open questions for you
1. **Style/layer templates:** ship rupo's `osm-liberty.json` +
   `region_layers_template.json` as bundled defaults, or require consumers to
   provide their own? (Plan assumes: consumer provides, with rupo's as an optional
   example export.)
2. **MMKV vs AsyncStorage default:** MMKV is fastest but is a native dep. OK as the
   default peer dep, with an AsyncStorage adapter as fallback?
3. **Region metadata source:** static list in config (like rupo's `mapSources`), or
   also support a remote "available maps" manifest URL?
```
