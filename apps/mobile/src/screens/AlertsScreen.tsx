import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { NotificationItem } from '@corecheck/shared';
import {
  Badge,
  Banner,
  Button,
  colors,
  EmptyState,
  styles,
  TopBar,
} from '../ui';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * The user's in-app notifications (NTF-001, NTF-002): what happened, how
 * urgent it is and what to do. Selecting one marks it read and opens its
 * record. The last list fetched is kept for when there is no signal.
 */
export function AlertsScreen({
  items,
  unread,
  loading,
  online,
  onRefresh,
  onOpen,
  onMarkAllRead,
}: {
  items: NotificationItem[];
  unread: number;
  loading: boolean;
  online: boolean;
  onRefresh: () => void;
  onOpen: (item: NotificationItem) => void;
  onMarkAllRead: () => void;
}) {
  return (
    <View style={styles.screen}>
      <TopBar
        title="Alerts"
        subtitle={unread ? `${unread} unread` : 'All read'}
        right={
          unread > 0 && online ? (
            <Button
              title="Mark all read"
              compact
              variant="ghost"
              onPress={onMarkAllRead}
            />
          ) : undefined
        }
      />
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={local.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRefresh}
            colors={[colors.brand]}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={
          online ? undefined : (
            <Banner tone="warning">
              Offline: showing the alerts last downloaded.
            </Banner>
          )
        }
        ListEmptyComponent={
          <EmptyState icon="bell" title="You're all caught up">
            Alerts for overdue checks, Defects, approvals and expiring documents
            appear here.
          </EmptyState>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.readAt ? '' : 'Unread. '}${item.title}`}
            onPress={() => onOpen(item)}
            style={({ pressed }) => [
              styles.card,
              styles.gap8,
              !item.readAt && local.unread,
              pressed && styles.pressed,
            ]}
          >
            {(item.urgency !== 'normal' || item.escalated) && (
              <View style={styles.rowWrap}>
                {item.urgency !== 'normal' && (
                  <Badge
                    tone={item.urgency === 'critical' ? 'danger' : 'warning'}
                    label={item.urgency === 'critical' ? 'Critical' : 'High'}
                  />
                )}
                {item.escalated && <Badge tone="danger" label="Escalated" />}
              </View>
            )}
            <Text style={[styles.label, !item.readAt && local.bold]}>
              {item.title}
            </Text>
            <Text style={styles.dimmed}>{item.body}</Text>
            {item.action && <Text style={local.action}>{item.action}</Text>}
            <Text style={styles.small}>{when(item.createdAt)}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const local = StyleSheet.create({
  list: { padding: 16, gap: 12, paddingBottom: 32 },
  unread: {
    borderColor: colors.brandBorder,
    backgroundColor: colors.brandSoft,
  },
  bold: { fontWeight: '800' },
  action: { fontSize: 14, fontWeight: '600', color: colors.text },
});
