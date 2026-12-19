import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATUS_LABELS,
} from '@corecheck/shared';
import { type DefectView, orderedDefects } from '../defects';
import {
  Badge,
  type BadgeTone,
  colors,
  EmptyState,
  Icon,
  Meta,
  styles,
  TopBar,
} from '../ui';
import { SyncCard, type SyncStatus } from './SyncCard';

const SEVERITY_TONES: Record<DefectView['defect']['severity'], BadgeTone> = {
  critical: 'danger',
  major: 'warning',
  minor: 'neutral',
};

const stateOf = (view: DefectView): { text: string; tone: BadgeTone } => {
  if (view.conflict) return { text: 'Choose work to keep', tone: 'danger' };
  if (view.notice) return { text: 'Needs attention', tone: 'danger' };
  if (view.localFiles.some((file) => file.failed))
    return { text: 'Photo not sent', tone: 'danger' };
  if (view.pendingChanges > 0)
    return { text: 'Waiting to sync', tone: 'warning' };
  return {
    text: DEFECT_STATUS_LABELS[view.status],
    tone: view.status === 'in_progress' ? 'info' : 'neutral',
  };
};

/** The Defects assigned to the user, kept on the device for offline work (FRD 21). */
export function DefectsScreen({
  views,
  status,
  pending,
  attention,
  onOpen,
  onSync,
  onOpenSync,
}: {
  views: DefectView[];
  status: SyncStatus;
  pending: number;
  attention: number;
  onOpen: (id: string) => void;
  onSync: () => void;
  onOpenSync: () => void;
}) {
  return (
    <View style={styles.screen}>
      <TopBar title="My Defects" subtitle="Repairs assigned to you" />
      <FlatList
        data={orderedDefects(views)}
        keyExtractor={(view) => view.defect.id}
        contentContainerStyle={local.list}
        refreshControl={
          <RefreshControl
            refreshing={status.syncing}
            onRefresh={onSync}
            colors={[colors.brand]}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={
          <SyncCard
            status={status}
            pending={pending}
            attention={attention}
            onSync={onSync}
            onOpen={onOpenSync}
          />
        }
        ListEmptyComponent={
          <EmptyState icon="tool" title="No Defects assigned to you">
            Defects assigned to you appear here and can be worked on without a
            signal. Pull down to sync.
          </EmptyState>
        }
        renderItem={({ item }) => {
          const state = stateOf(item);
          const { defect } = item;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${defect.ref}, ${DEFECT_SEVERITY_LABELS[defect.severity]}, ${defect.plant.name}, ${state.text}`}
              onPress={() => onOpen(defect.id)}
              style={({ pressed }) => [
                styles.card,
                local.card,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.flex1, styles.gap8]}>
                <View style={styles.rowBetween}>
                  <Text style={local.ref}>
                    {defect.plant.assetId} · {defect.ref}
                  </Text>
                  <Badge tone={state.tone} label={state.text} />
                </View>
                <Text style={styles.heading} numberOfLines={2}>
                  {defect.questionText}
                </Text>
                <View style={local.metaRow}>
                  <Badge
                    tone={SEVERITY_TONES[defect.severity]}
                    label={DEFECT_SEVERITY_LABELS[defect.severity]}
                  />
                  <Meta icon="pin">{defect.plant.site.name}</Meta>
                </View>
                <Meta icon="tool" color={colors.text}>
                  {defect.plant.name}
                </Meta>
              </View>
              <Icon name="chevron" color={colors.faint} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const local = StyleSheet.create({
  list: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ref: { fontSize: 12, fontWeight: '600', color: colors.muted, flexShrink: 1 },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
  },
});
