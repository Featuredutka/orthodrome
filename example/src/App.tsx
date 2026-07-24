import { useState } from 'react';
import {
  Text,
  View,
  StyleSheet,
  Pressable,
  ScrollView,
  StatusBar,
} from 'react-native';
import {
  OrthodromeProvider,
  useOrthodrome,
  useRegion,
  type RegionDescriptor,
  type RegionStatus,
} from 'orthodrome';
import { createDemoConfig, DEMO_REGIONS } from './mockBackend';
import { MapModal } from './MapModal';

// Build the config (with the mock backend) once for the app's lifetime.
const config = createDemoConfig();

const STATUS_COLOR: Record<RegionStatus, string> = {
  idle: '#9aa0a6',
  queued: '#f4b400',
  downloading: '#4285f4',
  verifying: '#4285f4',
  unpacking: '#a142f4',
  ready: '#0f9d58',
  paused: '#f4b400',
  error: '#db4437',
};

function progressOf(
  status: RegionStatus,
  download: number,
  unpack: number
): number {
  if (status === 'ready') return 1;
  if (status === 'unpacking' || status === 'verifying') return unpack;
  return download;
}

function RegionCard({ region }: { region: RegionDescriptor }) {
  const state = useRegion(region.id);
  const { enqueue, pause, remove } = useOrthodrome();

  const fraction = progressOf(
    state.status,
    state.downloadProgress,
    state.unpackProgress
  );
  const pct = Math.round(fraction * 100);
  const busy =
    state.status === 'downloading' ||
    state.status === 'unpacking' ||
    state.status === 'verifying' ||
    state.status === 'queued';

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={styles.grow}>
          <Text style={styles.cardTitle}>{region.id}</Text>
          <View style={styles.statusLine}>
            <View
              style={[
                styles.dot,
                { backgroundColor: STATUS_COLOR[state.status] },
              ]}
            />
            <Text style={styles.cardSubtitle}>
              {state.status}
              {busy ? ` · ${pct}%` : ''}
              {state.status === 'error' && state.error
                ? ` · ${state.error}`
                : ''}
            </Text>
          </View>
        </View>

        {state.status === 'ready' ? (
          <Pressable
            style={[styles.button, styles.danger]}
            onPress={() => remove(region.id)}
          >
            <Text style={styles.buttonText}>Remove</Text>
          </Pressable>
        ) : busy ? (
          <Pressable
            style={[styles.button, styles.warn]}
            onPress={() => pause(region.id)}
          >
            <Text style={styles.buttonText}>Pause</Text>
          </Pressable>
        ) : (
          <Pressable style={styles.button} onPress={() => enqueue(region.id)}>
            <Text style={styles.buttonText}>
              {state.status === 'paused' ? 'Resume' : 'Download'}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${pct}%`, backgroundColor: STATUS_COLOR[state.status] },
          ]}
        />
      </View>
    </View>
  );
}

function Screen() {
  const { queue } = useOrthodrome();
  const [mapOpen, setMapOpen] = useState(false);

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleRow}>
          <View style={styles.grow}>
            <Text style={styles.header}>Orthodrome</Text>
            <Text style={styles.tagline}>
              Offline map manager · {queue.length} in queue
            </Text>
          </View>
          <Pressable style={styles.mapButton} onPress={() => setMapOpen(true)}>
            <Text style={styles.mapButtonText}>Map</Text>
          </Pressable>
        </View>

        {DEMO_REGIONS.map((region) => (
          <RegionCard key={region.id} region={region} />
        ))}

        <Text style={styles.note}>
          Download a region, then tap Map to see it rendered offline from the
          local tiles. Tap Download on several regions to watch them queue and
          process one at a time.
        </Text>
      </ScrollView>

      <MapModal visible={mapOpen} onClose={() => setMapOpen(false)} />
    </>
  );
}

export default function App() {
  return (
    <OrthodromeProvider config={config}>
      <StatusBar barStyle="dark-content" />
      <Screen />
    </OrthodromeProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f5f5f7' },
  grow: { flex: 1 },
  container: { padding: 20, paddingTop: 64, gap: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  header: { fontSize: 28, fontWeight: '800', color: '#1a1a1a' },
  tagline: { fontSize: 13, color: '#6b6b6b', marginBottom: 8 },
  mapButton: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#1a1a1a',
  },
  mapButtonText: { color: 'white', fontSize: 14, fontWeight: '700' },
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1a1a1a',
    textTransform: 'capitalize',
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cardSubtitle: { fontSize: 12, color: '#6b6b6b', textTransform: 'capitalize' },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ececf0',
    overflow: 'hidden',
  },
  fill: { height: 6, borderRadius: 3 },
  button: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#e0552b',
  },
  warn: { backgroundColor: '#f4b400' },
  danger: { backgroundColor: '#db4437' },
  buttonText: { color: 'white', fontSize: 13, fontWeight: '700' },
  note: {
    fontSize: 12,
    color: '#8a8a8a',
    lineHeight: 18,
    marginTop: 8,
  },
});
