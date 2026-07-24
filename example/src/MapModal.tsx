import { useState } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  Linking,
  Platform,
} from 'react-native';
import {
  OfflineMapView,
  useOrthodrome,
  type OfflineMapMarker,
} from 'orthodrome';

interface MapModalProps {
  visible: boolean;
  onClose: () => void;
}

interface Position {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
}

/** A few sample points of interest per region. */
const POSITIONS: Position[] = [
  { id: 'berlin', name: 'Berlin', region: 'germany', lat: 52.52, lng: 13.405 },
  { id: 'munich', name: 'Munich', region: 'germany', lat: 48.135, lng: 11.582 },
  {
    id: 'hamburg',
    name: 'Hamburg',
    region: 'germany',
    lat: 53.551,
    lng: 9.993,
  },
  { id: 'vienna', name: 'Vienna', region: 'austria', lat: 48.208, lng: 16.373 },
  {
    id: 'salzburg',
    name: 'Salzburg',
    region: 'austria',
    lat: 47.811,
    lng: 13.055,
  },
  {
    id: 'zurich',
    name: 'Zürich',
    region: 'switzerland',
    lat: 47.376,
    lng: 8.541,
  },
  { id: 'bern', name: 'Bern', region: 'switzerland', lat: 46.948, lng: 7.447 },
];

/** Open the coordinate in the platform's maps app, with a web fallback. */
function openInMaps(pos: Position) {
  const label = encodeURIComponent(pos.name);
  const url =
    Platform.select({
      ios: `maps://?ll=${pos.lat},${pos.lng}&q=${label}`,
      android: `geo:${pos.lat},${pos.lng}?q=${pos.lat},${pos.lng}(${label})`,
    }) ?? '';
  const web = `https://www.google.com/maps/search/?api=1&query=${pos.lat},${pos.lng}`;
  Linking.openURL(url || web).catch(() => Linking.openURL(web));
}

/** Start turn-by-turn navigation to the coordinate. */
function openDirections(pos: Position) {
  const url =
    Platform.select({
      ios: `maps://?daddr=${pos.lat},${pos.lng}`,
      android: `google.navigation:q=${pos.lat},${pos.lng}`,
    }) ?? '';
  const web = `https://www.google.com/maps/dir/?api=1&destination=${pos.lat},${pos.lng}`;
  Linking.openURL(url || web).catch(() => Linking.openURL(web));
}

/**
 * Full-screen offline map, like the reference app's global map — now with
 * tappable markers and an info card that can open the location (or directions)
 * in the device's external maps app.
 */
export function MapModal({ visible, onClose }: MapModalProps) {
  const { regions } = useOrthodrome();
  const [selected, setSelected] = useState<Position | null>(null);

  const readyIds = new Set(
    regions.filter((r) => r.status === 'ready').map((r) => r.id)
  );
  const visiblePositions = POSITIONS.filter((p) => readyIds.has(p.region));

  const markers: OfflineMapMarker[] = visiblePositions.map((p) => ({
    id: p.id,
    coordinate: [p.lng, p.lat],
    children: (
      <Pressable
        hitSlop={10}
        onPress={() => setSelected(p)}
        style={styles.pinTouch}
      >
        <View
          style={[styles.pin, selected?.id === p.id && styles.pinSelected]}
        />
      </Pressable>
    ),
  }));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Offline map</Text>
          <Pressable style={styles.close} onPress={onClose}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>

        {readyIds.size === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              Download a region first — it will appear here with markers.
            </Text>
          </View>
        ) : (
          <View style={styles.map}>
            <OfflineMapView
              style={styles.map}
              center={[9.45, 48.16]}
              zoom={5}
              minZoom={4}
              maxZoom={16}
              markers={markers}
            />

            {selected && (
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.grow}>
                    <Text style={styles.cardTitle}>{selected.name}</Text>
                    <Text style={styles.cardSub}>
                      {selected.region} · {selected.lat.toFixed(4)},{' '}
                      {selected.lng.toFixed(4)}
                    </Text>
                  </View>
                  <Pressable
                    hitSlop={10}
                    onPress={() => setSelected(null)}
                    style={styles.cardClose}
                  >
                    <Text style={styles.cardCloseText}>✕</Text>
                  </Pressable>
                </View>

                <View style={styles.actions}>
                  <Pressable
                    style={[styles.action, styles.primary]}
                    onPress={() => openInMaps(selected)}
                  >
                    <Text style={styles.actionText}>Open in Maps</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.action, styles.secondary]}
                    onPress={() => openDirections(selected)}
                  >
                    <Text style={styles.actionText}>Directions</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f7' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 14,
    backgroundColor: 'white',
  },
  title: { fontSize: 20, fontWeight: '800', color: '#1a1a1a' },
  close: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#e0552b',
  },
  closeText: { color: 'white', fontSize: 13, fontWeight: '700' },
  map: { flex: 1 },
  grow: { flex: 1 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 14,
    color: '#6b6b6b',
    textAlign: 'center',
    lineHeight: 20,
  },
  pinTouch: { alignItems: 'center', justifyContent: 'center', padding: 4 },
  pin: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#e0552b',
    borderWidth: 3,
    borderColor: 'white',
  },
  pinSelected: {
    backgroundColor: '#1a1a1a',
    transform: [{ scale: 1.3 }],
  },
  card: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 24,
    backgroundColor: 'white',
    borderRadius: 14,
    padding: 16,
    gap: 14,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  cardTitle: { fontSize: 18, fontWeight: '800', color: '#1a1a1a' },
  cardSub: {
    fontSize: 12,
    color: '#6b6b6b',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  cardClose: { padding: 4 },
  cardCloseText: { fontSize: 16, color: '#9aa0a6', fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10 },
  action: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  primary: { backgroundColor: '#e0552b' },
  secondary: { backgroundColor: '#1a1a1a' },
  actionText: { color: 'white', fontSize: 14, fontWeight: '700' },
});
