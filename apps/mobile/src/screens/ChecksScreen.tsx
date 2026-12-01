import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CHECK_STATUS_LABELS } from '@corecheck/shared';
import type { CheckView, Rejection } from '../model';
import {
  Badge,
  type BadgeTone,
  Banner,
  Button,
  colors,
  EmptyState,
  Icon,
  IconButton,
  Meta,
  styles,
  Wordmark,
} from '../ui';

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  lastSyncedAt: Date | null;
  message: string | null;
}

const statusOf = (view: CheckView): { text: string; tone: BadgeTone } => {
  if (view.rejection) return { text: 'Needs attention', tone: 'danger' };
  if (view.submitQueued) return { text: 'Waiting to sync', tone: 'warning' };
  const status = view.check.displayStatus;
  return {
    text: CHECK_STATUS_LABELS[status],
    tone:
      status === 'overdue'
        ? 'danger'
        : status === 'returned'
          ? 'warning'
          : status === 'in_progress'
            ? 'info'
            : 'neutral',
  };
};

const ACCENTS: Record<BadgeTone, string> = {
  danger: colors.danger,
  warning: colors.warning,
  info: colors.brand,
  success: colors.success,
  neutral: colors.borderStrong,
};

/** Overdue first, then by due date; work with no due date last. */
const ordered = (views: CheckView[]) =>
  [...views].sort((a, b) => {
    const overdue = Number(b.check.overdue) - Number(a.check.overdue);
    if (overdue) return overdue;
    return (a.check.dueOn ?? '9999').localeCompare(b.check.dueOn ?? '9999');
  });

const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12
    ? 'Good morning'
    : hour < 18
      ? 'Good afternoon'
      : 'Good evening';
};

const formatDue = (dueOn: string | null) => {
  if (!dueOn) return 'No due date';
  const date = new Date(`${dueOn}T00:00:00`);
  return `Due ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
};

/** The user's checks on this device, with connection and sync state (MOB-005). */
export function ChecksScreen({
  views,
  rejections,
  status,
  pending,
  userName,
  onOpen,
  onScan,
  onSync,
  onDismiss,
  onSignOut,
}: {
  views: CheckView[];
  rejections: Rejection[];
  status: SyncStatus;
  pending: number;
  userName: string;
  onOpen: (id: string) => void;
  onScan: () => void;
  onSync: () => void;
  onDismiss: (checkId: string) => void;
  onSignOut: () => void;
}) {
  const insets = useSafeAreaInsets();
  // Refusals for checks no longer on the device still need to be seen.
  const orphaned = rejections.filter(
    (rejection) => !views.some((view) => view.check.id === rejection.checkId),
  );
  const overdue = views.filter((view) => view.check.overdue).length;
  const returned = views.filter(
    (view) => view.check.status === 'returned',
  ).length;
  const initials = userName
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const header = (
    <View style={styles.gap16}>
      <View>
        <Text style={styles.dimmed}>{greeting()},</Text>
        <Text style={styles.title}>{userName.split(' ')[0]}</Text>
      </View>

      <View style={local.syncCard}>
        <View
          style={[
            local.syncIcon,
            {
              backgroundColor: status.online
                ? colors.successSoft
                : colors.warningSoft,
            },
          ]}
        >
          <Icon
            name={status.online ? 'cloud' : 'wifiOff'}
            color={status.online ? colors.success : colors.warning}
          />
        </View>
        <View style={styles.flex1}>
          <Text style={styles.strong}>
            {status.online ? 'Online' : 'Offline'}
            {pending > 0
              ? ` · ${pending} change${pending === 1 ? '' : 's'} to sync`
              : ' · All synced'}
          </Text>
          <Text style={styles.small}>
            {status.online
              ? status.lastSyncedAt
                ? `Last synced ${status.lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Not synced yet'
              : 'Work is saved on this device and syncs automatically.'}
          </Text>
        </View>
        {status.syncing ? (
          <View style={local.syncSpinner}>
            <ActivityIndicator color={colors.brand} />
          </View>
        ) : (
          <IconButton
            icon="refresh"
            label="Sync now"
            color={colors.brand}
            onPress={onSync}
            disabled={!status.online}
          />
        )}
      </View>

      {status.message && <Banner tone="warning">{status.message}</Banner>}
      {orphaned.map((rejection) => (
        <Banner
          key={rejection.checkId}
          tone="danger"
          title={rejection.ref}
          action={
            <Button
              title="Dismiss"
              variant="secondary"
              compact
              onPress={() => onDismiss(rejection.checkId)}
              style={local.dismiss}
            />
          }
        >
          {rejection.message}
        </Banner>
      ))}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Scan plant QR"
        onPress={onScan}
        style={({ pressed }) => [local.scan, pressed && styles.pressed]}
      >
        <View style={local.scanIcon}>
          <Icon name="qr" size={28} color={colors.brand} />
        </View>
        <View style={styles.flex1}>
          <Text style={local.scanTitle}>Scan plant QR</Text>
          <Text style={local.scanText}>
            Open a plant and its checks from its label
          </Text>
        </View>
        <Icon name="chevron" color="#fff" />
      </Pressable>

      <View style={styles.row}>
        <Stat label="My checks" value={views.length} color={colors.brand} />
        <Stat label="Overdue" value={overdue} color={colors.danger} />
        <Stat label="Returned" value={returned} color={colors.warning} />
      </View>

      <Text style={styles.sectionTitle}>My checks</Text>
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={[local.bar, { paddingTop: insets.top + 10 }]}>
        <Wordmark width={136} />
        <View style={styles.row}>
          <View style={local.avatar}>
            <Text style={local.avatarText}>{initials}</Text>
          </View>
          <IconButton icon="logout" label="Sign out" onPress={onSignOut} />
        </View>
      </View>
      <FlatList
        data={ordered(views)}
        keyExtractor={(view) => view.check.id}
        contentContainerStyle={[
          local.list,
          { paddingBottom: insets.bottom + 32 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={status.syncing}
            onRefresh={onSync}
            colors={[colors.brand]}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={header}
        ListEmptyComponent={
          <EmptyState icon="clipboard" title="No checks right now">
            Checks assigned to you, your teams or disciplines appear here. Pull
            down to sync, or scan a plant QR code.
          </EmptyState>
        }
        renderItem={({ item }) => {
          const label = statusOf(item);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.check.plant.name}, ${item.check.template.name}, ${label.text}`}
              onPress={() => onOpen(item.check.id)}
              style={({ pressed }) => [
                styles.card,
                local.checkCard,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[local.accent, { backgroundColor: ACCENTS[label.tone] }]}
              />
              <View style={[styles.flex1, styles.gap8]}>
                <View style={styles.rowBetween}>
                  <Text style={local.assetId}>
                    {item.check.plant.assetId} · {item.check.ref}
                  </Text>
                  <Badge tone={label.tone} label={label.text} />
                </View>
                <Text style={styles.heading} numberOfLines={1}>
                  {item.check.plant.name}
                </Text>
                <Meta icon="clipboard" color={colors.text}>
                  {item.check.template.name}
                </Meta>
                <View style={local.metaRow}>
                  <Meta icon="pin">{item.check.plant.site.name}</Meta>
                  <Meta
                    icon="calendar"
                    color={
                      item.check.overdue ? colors.dangerText : colors.muted
                    }
                  >
                    {formatDue(item.check.dueOn)}
                  </Meta>
                </View>
                {item.pendingChanges > 0 && !item.submitQueued && (
                  <Text style={local.pending}>
                    {item.pendingChanges} change
                    {item.pendingChanges === 1 ? '' : 's'} saved on this device
                  </Text>
                )}
              </View>
              <Icon name="chevron" color={colors.faint} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const Stat = ({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) => (
  <View style={local.stat}>
    <Text style={[local.statValue, { color }]}>{value}</Text>
    <Text style={styles.small}>{label}</Text>
  </View>
);

const local = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.brand, fontWeight: '700', fontSize: 14 },
  list: { padding: 16, gap: 12 },
  syncCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
  },
  syncIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncSpinner: { width: 40, alignItems: 'center' },
  dismiss: { alignSelf: 'flex-start', marginTop: 8 },
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.brand,
    borderRadius: 18,
    padding: 18,
    shadowColor: colors.brand,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  scanIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanTitle: { color: '#fff', fontSize: 18, fontWeight: '700' },
  scanText: { color: '#D4E5FD', fontSize: 14, marginTop: 2 },
  stat: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 2,
  },
  statValue: { fontSize: 24, fontWeight: '800' },
  checkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 20,
    overflow: 'hidden',
  },
  accent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  assetId: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.muted,
    flexShrink: 1,
  },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  pending: { fontSize: 12, fontWeight: '600', color: colors.warningText },
});
