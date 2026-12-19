import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, Icon, IconButton, styles } from '../ui';

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  lastSyncedAt: Date | null;
  message: string | null;
}

/**
 * Connection and sync state, shown at the top of the home screens
 * (MOB-005). Pressing it opens the sync details; anything needing the
 * user is counted in red.
 */
export function SyncCard({
  status,
  pending,
  attention,
  onSync,
  onOpen,
}: {
  status: SyncStatus;
  pending: number;
  /** Failed photos, refusals and conflicts for the user to deal with. */
  attention: number;
  onSync: () => void;
  onOpen: () => void;
}) {
  const time = status.lastSyncedAt?.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sync details"
      onPress={onOpen}
      style={({ pressed }) => [
        local.card,
        attention > 0 && local.attention,
        pressed && styles.pressed,
      ]}
    >
      <View
        style={[
          local.icon,
          {
            backgroundColor:
              attention > 0
                ? colors.dangerSoft
                : status.online
                  ? colors.successSoft
                  : colors.warningSoft,
          },
        ]}
      >
        <Icon
          name={attention > 0 ? 'warning' : status.online ? 'cloud' : 'wifiOff'}
          color={
            attention > 0
              ? colors.danger
              : status.online
                ? colors.success
                : colors.warning
          }
        />
      </View>
      <View style={styles.flex1}>
        <Text style={styles.strong}>
          {status.online ? 'Online' : 'Offline'}
          {pending > 0
            ? ` · ${pending} change${pending === 1 ? '' : 's'} to sync`
            : ' · All synced'}
        </Text>
        <Text style={[styles.small, attention > 0 && local.attentionText]}>
          {attention > 0
            ? `${attention} item${attention === 1 ? ' needs' : 's need'} your attention`
            : status.online
              ? time
                ? `Last synced ${time}`
                : 'Not synced yet'
              : 'Work is saved on this device and syncs automatically.'}
        </Text>
      </View>
      {status.syncing ? (
        <View style={local.spinner}>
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
    </Pressable>
  );
}

const local = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
  },
  attention: { borderColor: colors.dangerBorder },
  attentionText: { color: colors.dangerText, fontWeight: '600' },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: { width: 40, alignItems: 'center' },
});
