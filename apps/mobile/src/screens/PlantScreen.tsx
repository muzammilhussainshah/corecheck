import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CHECK_STATUS_LABELS,
  type CheckSummary,
  PLANT_STATUS_LABELS,
  type PlantDetail,
} from '@corecheck/shared';
import {
  Badge,
  Banner,
  colors,
  EmptyState,
  Icon,
  Meta,
  styles,
  TopBar,
} from '../ui';

/** A plant found from its QR code, with the checks that can be done now. */
export function PlantScreen({
  plant,
  checks,
  problem,
  onOpen,
  onBack,
}: {
  plant: PlantDetail;
  checks: CheckSummary[];
  problem: string | null;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const status = plant.archivedAt ? 'archived' : plant.status;
  const header = (
    <View style={styles.gap16}>
      <View style={styles.card}>
        <View style={local.plantHead}>
          <View style={local.plantIcon}>
            <Icon name="tool" size={26} color={colors.brand} />
          </View>
          <View style={[styles.flex1, styles.gap4]}>
            <Text style={local.overline}>{plant.assetId}</Text>
            <Text style={styles.heading}>{plant.name}</Text>
          </View>
        </View>
        <View style={local.metaRow}>
          <Meta icon="clipboard">{plant.plantType.name}</Meta>
          <Meta icon="pin">{plant.site.name}</Meta>
        </View>
        <Badge
          tone={status === 'approved' ? 'success' : 'danger'}
          label={PLANT_STATUS_LABELS[status]}
        />
      </View>
      {plant.blockingDefects.length > 0 && (
        <Banner tone="danger" title="Out of service">
          {plant.blockingDefects
            .map((defect) => `• ${defect.ref} ${defect.questionText}`)
            .join('\n')}
        </Banner>
      )}
      {problem && <Banner tone="danger">{problem}</Banner>}
      <Text style={styles.sectionTitle}>Checks to do</Text>
    </View>
  );
  return (
    <View style={styles.screen}>
      <TopBar title="Plant" subtitle="Found from its QR code" onBack={onBack} />
      <FlatList
        data={checks}
        keyExtractor={(check) => check.id}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 32 },
        ]}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <EmptyState icon="success" title="Nothing due">
            No checks are due on this plant right now.
          </EmptyState>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpen(item.id)}
            style={({ pressed }) => [
              styles.card,
              local.checkCard,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.flex1, styles.gap8]}>
              <View style={styles.rowBetween}>
                <Text style={local.overline}>{item.ref}</Text>
                <Badge
                  tone={item.overdue ? 'danger' : 'neutral'}
                  label={CHECK_STATUS_LABELS[item.displayStatus]}
                />
              </View>
              <Text style={styles.heading}>{item.template.name}</Text>
              <Meta
                icon="calendar"
                color={item.overdue ? colors.dangerText : colors.muted}
              >
                {item.dueOn ? `Due ${item.dueOn}` : 'No due date'}
              </Meta>
            </View>
            <Icon name="chevron" color={colors.faint} />
          </Pressable>
        )}
      />
    </View>
  );
}

const local = StyleSheet.create({
  plantHead: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  plantIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overline: { fontSize: 12, fontWeight: '700', color: colors.muted },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  checkCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
