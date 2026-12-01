import { FlatList, Pressable, Text, View } from 'react-native';
import {
  CHECK_STATUS_LABELS,
  type CheckSummary,
  PLANT_STATUS_LABELS,
  type PlantDetail,
} from '@corecheck/shared';
import { Banner, colors, styles } from '../ui';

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
  return (
    <View style={styles.screen}>
      <View style={[styles.content, styles.headerContent]}>
        <Pressable accessibilityRole="button" onPress={onBack}>
          <Text style={styles.link}>‹ My checks</Text>
        </Pressable>
        <Text style={styles.dimmed}>{plant.assetId}</Text>
        <Text style={styles.title}>{plant.name}</Text>
        <Text style={styles.dimmed}>
          {plant.plantType.name} · {plant.site.name}
        </Text>
        <Text
          style={[
            styles.strong,
            {
              color:
                plant.status === 'approved' ? colors.success : colors.danger,
            },
          ]}
        >
          {PLANT_STATUS_LABELS[plant.archivedAt ? 'archived' : plant.status]}
        </Text>
        {plant.blockingDefects.length > 0 && (
          <Banner tone="danger">
            Open Defects keep this plant out of service:{'\n'}
            {plant.blockingDefects
              .map((defect) => `${defect.ref} ${defect.questionText}`)
              .join('\n')}
          </Banner>
        )}
        {problem && <Banner tone="danger">{problem}</Banner>}
      </View>
      <FlatList
        data={checks}
        keyExtractor={(check) => check.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={<Text style={styles.label}>Checks to do</Text>}
        ListEmptyComponent={
          <Text style={styles.dimmed}>
            No checks are due on this plant right now.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpen(item.id)}
            style={styles.card}
          >
            <Text style={styles.cardTitle}>
              {item.ref} {item.template.name}
            </Text>
            <Text style={styles.dimmed}>
              {item.dueOn ? `Due ${item.dueOn}` : 'No due date'}
            </Text>
            <Text
              style={[
                styles.strong,
                { color: item.overdue ? colors.danger : colors.dimmed },
              ]}
            >
              {CHECK_STATUS_LABELS[item.displayStatus]}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}
