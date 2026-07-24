# Installation

Orthodrome ships its native dependencies (filesystem, network, zip, MMKV,
MapLibre) as regular dependencies, so a single install pulls everything in. You
still need the standard native build step (`pod install` + rebuild) that any
React Native library with native modules requires.

## Requirements

| Requirement | Value |
|---|---|
| React Native | ≥ 0.80 |
| Architecture | **New Architecture required** (MapLibre v11 is New-Arch only) |
| iOS | CocoaPods; a recent deployment target (per the MapLibre iOS SDK) |
| Android | `minSdkVersion` ≥ **23** |
| Node | ≥ 18 |

If your app is still on the old architecture, enable the New Architecture before
installing (it's the default on RN 0.76+).

## 1. Install

```sh
npm install orthodrome
# or
yarn add orthodrome
```

This transitively installs everything the default adapters use:
`@maplibre/maplibre-react-native`, `react-native-fs`, `react-native-blob-util`,
`react-native-zip-archive`, `react-native-mmkv`, and `react-native-nitro-modules`
(required by MMKV).

`react` and `react-native` are peer dependencies — they come from your app.

## 2. iOS

```sh
cd ios && pod install && cd ..
```

Then rebuild the app (a JS reload is not enough — native modules were added):

```sh
npx react-native run-ios
```

> On React Native ≥ 0.75 the `react-native` CLI no longer bundles the run
> commands. If `run-ios` reports "unknown command", use the community CLI:
> `npx @react-native-community/cli run-ios`.

## 3. Android

Ensure `minSdkVersion` is at least 23 in `android/build.gradle`:

```gradle
buildscript {
  ext {
    minSdkVersion = 23
    // ...
  }
}
```

Then rebuild:

```sh
npx react-native run-android
# or, if "unknown command":
npx @react-native-community/cli run-android
```

No custom Maven repositories or access tokens are needed — MapLibre publishes to
Maven Central.

## 4. Permissions (only if you show the user's location)

`OfflineMapView` renders offline tiles without any permissions. If you add
MapLibre's `UserLocation`, add the platform location permissions:

- **iOS** — `ios/<App>/Info.plist`:
  ```xml
  <key>NSLocationWhenInUseUsageDescription</key>
  <string>Show your position on the map.</string>
  ```
- **Android** — `android/app/src/main/AndroidManifest.xml`:
  ```xml
  <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
  ```

## 5. Verify

```tsx
import { Orthodrome } from 'orthodrome';

const maps = new Orthodrome({ serverBaseUrl: 'https://cdn.example.com/maps/' });
await maps.init();
console.log('Orthodrome ready');
```

If this runs without a red screen, the native modules are linked.

## Troubleshooting

**`Download interrupted.` on Android.** The default network adapter uses
`react-native-blob-util`, which can drop large streamed downloads on some
Android setups/emulators. Switch to the RNFS-backed adapter:

```ts
import { Orthodrome, RNFSNetworkAdapter } from 'orthodrome';

new Orthodrome({
  serverBaseUrl: '...',
  adapters: { network: new RNFSNetworkAdapter() },
});
```

**Map renders blank / no tiles.** Enable style composition (see
[CONFIGURATION.md](./CONFIGURATION.md#style-composition)) and confirm the region
finished downloading (`status === 'ready'`).

**Build fails referencing `:react-native-nitro-modules`.** MMKV 4 depends on
Nitro modules; it installs automatically with Orthodrome, but you must re-run
`pod install` and rebuild after installing.

**`unknown command 'run-android' / run-ios`.** Use
`npx @react-native-community/cli <command>` (RN ≥ 0.75 decoupled the CLI).

## Don't want the native deps?

Every side-effecting concern is behind an injectable adapter. If you provide your
own `storage`/`fileSystem`/`network`/`archive` adapters and don't use
`OfflineMapView`, none of the bundled native modules are required at runtime.
See [CONFIGURATION.md](./CONFIGURATION.md#custom-adapters).
