import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Banner,
  Button,
  colors,
  Icon,
  type IconName,
  styles,
  TopBar,
} from '../ui';
import { SyncCard, type SyncStatus } from './SyncCard';

/** Something on the device the user has to deal with. */
export interface SyncProblem {
  key: string;
  /** e.g. CHK-000012 or DEF-000004 */
  ref: string;
  message: string;
  /** Opens the check or Defect it belongs to. */
  open?: () => void;
  retry?: () => void;
  remove?: () => void;
  dismiss?: () => void;
  /** Label of the main action when it is not "Open". */
  openLabel?: string;
}

export interface SyncCounts {
  answers: number;
  submissions: number;
  photos: number;
  defectWork: number;
}

const Row = ({
  icon,
  label,
  value,
}: {
  icon: IconName;
  label: string;
  value: number;
}) => (
  <View style={local.row}>
    <Icon name={icon} size={18} color={value ? colors.warning : colors.faint} />
    <Text style={[styles.body, styles.flex1]}>{label}</Text>
    <Text style={[styles.strong, !value && local.zero]}>{value}</Text>
  </View>
);

/**
 * What is waiting to sync and what needs the user (MOB-005, MOB-007):
 * queued answers, submissions, Defect work and photos; photos the server
 * would not take, with Retry and Remove; refusals and conflicts.
 */
export function SyncScreen({
  status,
  pending,
  counts,
  problems,
  encrypted,
  onSync,
  onBack,
}: {
  status: SyncStatus;
  pending: number;
  counts: SyncCounts;
  problems: SyncProblem[];
  encrypted: boolean;
  onSync: () => void;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <TopBar
        title="Sync"
        subtitle="Work saved on this device"
        onBack={onBack}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        <SyncCard
          status={status}
          pending={pending}
          attention={problems.length}
          onSync={onSync}
          onOpen={onSync}
        />
        {status.message && <Banner tone="warning">{status.message}</Banner>}

        <View style={[styles.card, styles.gap8]}>
          <Text style={styles.heading}>Waiting to send</Text>
          <Row icon="clipboard" label="Answers" value={counts.answers} />
          <Row
            icon="check"
            label="Submitted checks"
            value={counts.submissions}
          />
          <Row icon="tool" label="Defect work" value={counts.defectWork} />
          <Row icon="photo" label="Photos" value={counts.photos} />
          <Text style={styles.small}>
            Sent automatically whenever there is a connection, oldest first.
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Needs your attention</Text>
        {problems.length === 0 ? (
          <View style={[styles.card, styles.row]}>
            <Icon name="success" color={colors.success} />
            <Text style={[styles.body, styles.flex1]}>
              Nothing. Everything sent was accepted.
            </Text>
          </View>
        ) : (
          problems.map((problem) => (
            <View
              key={problem.key}
              style={[styles.card, styles.gap8, local.problem]}
            >
              <Text style={styles.label}>{problem.ref}</Text>
              <Text style={styles.body}>{problem.message}</Text>
              <View style={styles.rowWrap}>
                {problem.retry && (
                  <Button
                    title="Retry"
                    icon="refresh"
                    compact
                    onPress={problem.retry}
                  />
                )}
                {problem.open && (
                  <Button
                    title={problem.openLabel ?? 'Open'}
                    compact
                    variant="secondary"
                    onPress={problem.open}
                  />
                )}
                {problem.remove && (
                  <Button
                    title="Remove photo"
                    icon="trash"
                    compact
                    variant="ghost"
                    onPress={problem.remove}
                  />
                )}
                {problem.dismiss && (
                  <Button
                    title="Dismiss"
                    compact
                    variant="ghost"
                    onPress={problem.dismiss}
                  />
                )}
              </View>
            </View>
          ))
        )}

        <View style={[styles.card, styles.row]}>
          <Icon
            name="shield"
            color={encrypted ? colors.success : colors.warning}
          />
          <Text style={[styles.small, styles.flex1]}>
            {encrypted
              ? 'Work on this device is encrypted. It is removed when you sign out or your access ends.'
              : 'This development build does not encrypt work on the device.'}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const local = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  zero: { color: colors.faint },
  problem: { borderColor: colors.dangerBorder },
});
