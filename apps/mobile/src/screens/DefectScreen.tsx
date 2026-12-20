import { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Asset } from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CHECK_STATUS_LABELS,
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATUS_LABELS,
} from '@corecheck/shared';
import { type DefectView, type DefectWork, workChanged } from '../defects';
import { pickPhoto } from '../photos';
import { AuthImage } from './AuthImage';
import {
  Badge,
  type BadgeTone,
  Banner,
  Button,
  colors,
  Icon,
  Meta,
  KeyboardScreen,
  styles,
  TopBar,
} from '../ui';

export interface DefectActions {
  back: () => void;
  start: () => void;
  saveWork: (work: DefectWork) => void;
  addPhoto: (asset: Asset) => void;
  retryPhoto: (id: string) => void;
  removePhoto: (id: string) => void;
  /** Resolves a conflict with the user's work, or with the other person's. */
  keepMine: () => void;
  keepTheirs: () => void;
  dismissNotice: () => void;
  /** Online only: starts the verification check; returns a problem, if any. */
  startVerification: (templateId: string) => Promise<string | null>;
  openCheck: (checkId: string) => Promise<string | null>;
}

const SEVERITY_TONES: Record<DefectView['defect']['severity'], BadgeTone> = {
  critical: 'danger',
  major: 'warning',
  minor: 'neutral',
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

/**
 * One Defect, worked on offline or online (DFW-001..003): move it to In
 * Progress, record the corrective action and repair notes, and add repair
 * photos. Everything is saved on the device first and sent when there is a
 * connection; work someone else recorded meanwhile is shown side by side
 * for the user to choose (MOB-007).
 */
export function DefectScreen({
  view,
  online,
  actions,
}: {
  view: DefectView;
  online: boolean;
  actions: DefectActions;
}) {
  const insets = useSafeAreaInsets();
  const { defect } = view;
  const [draft, setDraft] = useState<DefectWork>(view.work);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = workChanged(view, draft);
  const empty = !draft.correctiveAction.trim() && !draft.repairNotes.trim();

  const pick = async (fromLibrary: boolean) => {
    const { asset, error } = await pickPhoto(fromLibrary);
    if (asset) actions.addPhoto(asset);
    else if (error) setProblem(error);
  };

  const runOnline = async (task: () => Promise<string | null>) => {
    setBusy(true);
    setProblem(await task());
    setBusy(false);
  };

  return (
    <KeyboardScreen style={styles.screen}>
      <TopBar
        title={defect.ref}
        subtitle={defect.plant.name}
        onBack={actions.back}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.card, styles.gap8]}>
          <Text style={local.overline}>
            {defect.plant.assetId} · {defect.source.ref ?? 'Check'}
          </Text>
          <Text style={styles.heading}>{defect.questionText}</Text>
          <View style={styles.rowWrap}>
            <Badge
              tone={SEVERITY_TONES[defect.severity]}
              label={DEFECT_SEVERITY_LABELS[defect.severity]}
            />
            <Badge
              tone={view.status === 'in_progress' ? 'info' : 'neutral'}
              label={DEFECT_STATUS_LABELS[view.status]}
            />
            {view.pendingChanges > 0 && (
              <Badge tone="warning" label="Waiting to sync" />
            )}
          </View>
          <Meta icon="pin">{defect.plant.site.name}</Meta>
          <Meta icon="user">
            Raised by {defect.raisedBy} · {when(defect.raisedAt)}
          </Meta>
          {defect.answerComment && (
            <Text style={styles.body}>“{defect.answerComment}”</Text>
          )}
          {defect.sourceEvidence.length > 0 &&
            defect.source.kind === 'check' && (
              <View style={styles.rowWrap}>
                {defect.sourceEvidence
                  .filter((item) => item.contentType.startsWith('image/'))
                  .map((item) => (
                    <AuthImage
                      key={item.id}
                      path={`/checks/${defect.source.id}/evidence/${item.id}/file`}
                      style={styles.thumbnail}
                    />
                  ))}
              </View>
            )}
          {defect.assignee && (
            <Meta icon="tool">Assigned to {defect.assignee.name}</Meta>
          )}
        </View>

        {view.notice && (
          <Banner
            tone="danger"
            title="Not sent"
            action={
              <Button
                title="Dismiss"
                variant="secondary"
                compact
                onPress={actions.dismissNotice}
                style={local.inline}
              />
            }
          >
            {view.notice.message}
          </Banner>
        )}
        {problem && <Banner tone="danger">{problem}</Banner>}

        {view.conflict && (
          <View style={[styles.card, styles.gap16, local.conflict]}>
            <View style={styles.row}>
              <Icon name="warning" color={colors.danger} />
              <Text style={[styles.heading, styles.flex1]}>
                Choose which work to keep
              </Text>
            </View>
            <Text style={styles.dimmed}>
              {view.conflict.theirs.recordedBy ?? 'Someone'} recorded different
              work at {when(view.conflict.theirs.recordedAt)}, after this device
              last synced.
            </Text>
            <WorkBox
              title={`${view.conflict.theirs.recordedBy ?? 'Theirs'} (on CoreCheck)`}
              work={{
                correctiveAction: view.conflict.theirs.correctiveAction ?? '',
                repairNotes: view.conflict.theirs.repairNotes ?? '',
              }}
            />
            <WorkBox
              title={`Yours (${when(view.conflict.mine.recordedAt)})`}
              work={view.conflict.mine}
            />
            <View style={styles.row}>
              <Button
                title="Keep mine"
                onPress={actions.keepMine}
                style={styles.flex1}
              />
              <Button
                title="Keep theirs"
                variant="secondary"
                onPress={() => {
                  actions.keepTheirs();
                  setDraft({
                    correctiveAction:
                      view.conflict?.theirs.correctiveAction ?? '',
                    repairNotes: view.conflict?.theirs.repairNotes ?? '',
                  });
                }}
                style={styles.flex1}
              />
            </View>
          </View>
        )}

        {view.canStart && (
          <View style={[styles.card, styles.gap8]}>
            <Text style={styles.heading}>Start the repair</Text>
            <Text style={styles.dimmed}>
              Moves the Defect to In Progress, with the time you start. Works
              offline.
            </Text>
            <Button title="Start work" icon="tool" onPress={actions.start} />
          </View>
        )}
        {view.status === 'open' && !view.canStart && !view.startQueued && (
          <Banner tone="info">
            {defect.assignee
              ? 'This Defect is assigned to someone else.'
              : 'This Defect is not assigned yet.'}
          </Banner>
        )}

        {(view.status === 'in_progress' ||
          view.work.correctiveAction ||
          view.work.repairNotes) && (
          <View style={[styles.card, styles.gap16]}>
            <Text style={styles.heading}>Corrective work</Text>
            {defect.requireCorrectiveAction && (
              <Text style={local.required}>
                The verification check needs the corrective action recorded.
              </Text>
            )}
            <View style={styles.field}>
              <Text style={styles.label}>Corrective action</Text>
              <TextInput
                accessibilityLabel="Corrective action"
                style={[styles.input, styles.notes]}
                multiline
                editable={view.canRecordWork}
                maxLength={2000}
                placeholder="What was done to fix it"
                placeholderTextColor={colors.faint}
                value={draft.correctiveAction}
                onChangeText={(text) =>
                  setDraft((current) => ({
                    ...current,
                    correctiveAction: text,
                  }))
                }
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Repair notes</Text>
              <TextInput
                accessibilityLabel="Repair notes"
                style={[styles.input, styles.notes]}
                multiline
                editable={view.canRecordWork}
                maxLength={2000}
                placeholder="Parts used, readings, anything to know"
                placeholderTextColor={colors.faint}
                value={draft.repairNotes}
                onChangeText={(text) =>
                  setDraft((current) => ({ ...current, repairNotes: text }))
                }
              />
            </View>
            {defect.workRecordedBy && !view.workQueued && (
              <Text style={styles.small}>
                Last recorded by {defect.workRecordedBy} ·{' '}
                {when(defect.workRecordedAt)}
              </Text>
            )}
            {view.workQueued && (
              <Text style={local.pending}>
                Saved on this device · sent when online
              </Text>
            )}
            {view.canRecordWork && (
              <Button
                title="Save work"
                icon="check"
                disabled={
                  !changed ||
                  (empty && !defect.correctiveAction && !defect.repairNotes)
                }
                onPress={() => actions.saveWork(draft)}
              />
            )}
          </View>
        )}

        {(view.status === 'in_progress' || defect.evidence.length > 0) && (
          <View style={[styles.card, styles.gap8]}>
            <Text style={styles.heading}>Repair photos</Text>
            {defect.requireRepairEvidence && (
              <Text style={local.required}>
                The verification check needs repair evidence.
              </Text>
            )}
            <View style={styles.rowWrap}>
              {view.localFiles.map((file) => (
                <Pressable
                  key={file.id}
                  accessibilityRole="button"
                  accessibilityLabel={
                    file.failed
                      ? `Photo not sent: ${file.failed}`
                      : 'Photo. Long-press to remove.'
                  }
                  onLongPress={() => actions.removePhoto(file.id)}
                >
                  <Image
                    source={{ uri: file.uri }}
                    style={[
                      styles.thumbnail,
                      !!file.failed && local.thumbFailed,
                    ]}
                  />
                  <View
                    style={[local.badge, !!file.failed && local.badgeFailed]}
                  >
                    <Icon
                      name={file.failed ? 'warning' : 'refresh'}
                      size={12}
                      color="#fff"
                    />
                  </View>
                </Pressable>
              ))}
              {defect.evidence.map((item) =>
                item.contentType.startsWith('image/') ? (
                  <AuthImage
                    key={item.id}
                    path={`/defects/${defect.id}/evidence/${item.id}/file`}
                    style={styles.thumbnail}
                  />
                ) : (
                  <View key={item.id} style={[local.tile, local.tileSaved]}>
                    <Icon name="photo" size={22} color={colors.success} />
                    <Text style={local.tileSavedText} numberOfLines={2}>
                      {item.fileName}
                    </Text>
                  </View>
                ),
              )}
              {view.canRecordWork && (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Take photo"
                    onPress={() => {
                      void pick(false);
                    }}
                    style={({ pressed }) => [
                      local.tile,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Icon name="camera" size={24} color={colors.brand} />
                    <Text style={local.tileText}>Camera</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Choose photo"
                    onPress={() => {
                      void pick(true);
                    }}
                    style={({ pressed }) => [
                      local.tile,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Icon name="photo" size={24} color={colors.brand} />
                    <Text style={local.tileText}>Gallery</Text>
                  </Pressable>
                </>
              )}
            </View>
            {view.localFiles
              .filter((file) => file.failed)
              .map((file) => (
                <View key={`failed-${file.id}`} style={local.failedPhoto}>
                  <Text style={local.failedText}>{file.failed}</Text>
                  <View style={styles.row}>
                    <Button
                      title="Retry"
                      icon="refresh"
                      compact
                      variant="secondary"
                      onPress={() => actions.retryPhoto(file.id)}
                    />
                    <Button
                      title="Remove"
                      icon="trash"
                      compact
                      variant="ghost"
                      onPress={() => actions.removePhoto(file.id)}
                    />
                  </View>
                </View>
              ))}
            {view.localFiles.length > 0 && (
              <Text style={styles.small}>
                Long-press a photo on this device to remove it.
              </Text>
            )}
          </View>
        )}

        {(defect.verificationCheck ||
          defect.capabilities.startVerification) && (
          <View style={[styles.card, styles.gap8]}>
            <Text style={styles.heading}>Verification</Text>
            {defect.verificationCheck ? (
              <>
                <Meta icon="clipboard" color={colors.text}>
                  {defect.verificationCheck.ref} ·{' '}
                  {CHECK_STATUS_LABELS[defect.verificationCheck.displayStatus]}
                </Meta>
                <Button
                  title="Open verification check"
                  variant="secondary"
                  loading={busy}
                  onPress={() => {
                    const id = defect.verificationCheck!.id;
                    void runOnline(() => actions.openCheck(id));
                  }}
                />
              </>
            ) : defect.verificationTemplates.length === 0 ? (
              <Text style={styles.dimmed}>
                No verification template applies to this plant. Ask your
                administrator.
              </Text>
            ) : (
              <>
                <Text style={styles.dimmed}>
                  {online
                    ? 'When the repair is done, start the verification check.'
                    : 'Starting the verification check needs a connection.'}
                </Text>
                {defect.verificationTemplates.map((template) => (
                  <Button
                    key={template.id}
                    title={`Start ${template.name}`}
                    variant="secondary"
                    disabled={!online || view.pendingChanges > 0}
                    loading={busy}
                    onPress={() => {
                      void runOnline(() =>
                        actions.startVerification(template.id),
                      );
                    }}
                  />
                ))}
                {view.pendingChanges > 0 && (
                  <Text style={styles.small}>
                    Sync your work on this Defect first.
                  </Text>
                )}
              </>
            )}
          </View>
        )}

        {defect.closeBlockers.length > 0 && defect.status !== 'closed' && (
          <Banner tone="info" title="Before it can be closed">
            {defect.closeBlockers.map((blocker) => `• ${blocker}`).join('\n')}
          </Banner>
        )}
      </ScrollView>
    </KeyboardScreen>
  );
}

const WorkBox = ({ title, work }: { title: string; work: DefectWork }) => (
  <View style={local.workBox}>
    <Text style={styles.label}>{title}</Text>
    <Text style={styles.small}>Corrective action</Text>
    <Text style={styles.body}>{work.correctiveAction || '—'}</Text>
    <Text style={styles.small}>Repair notes</Text>
    <Text style={styles.body}>{work.repairNotes || '—'}</Text>
  </View>
);

const local = StyleSheet.create({
  overline: { fontSize: 12, fontWeight: '600', color: colors.muted },
  inline: { alignSelf: 'flex-start', marginTop: 8 },
  conflict: { borderColor: colors.dangerBorder },
  workBox: {
    gap: 4,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.page,
  },
  pending: { fontSize: 12, fontWeight: '600', color: colors.warningText },
  required: { fontSize: 13, fontWeight: '600', color: colors.warningText },
  thumbFailed: { borderWidth: 2, borderColor: colors.danger },
  badge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeFailed: { backgroundColor: colors.danger },
  tile: {
    width: 84,
    height: 84,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.brandBorder,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  tileText: { fontSize: 12, fontWeight: '600', color: colors.brand },
  tileSaved: {
    borderStyle: 'solid',
    borderColor: colors.successBorder,
    backgroundColor: colors.successSoft,
  },
  tileSavedText: { fontSize: 12, fontWeight: '600', color: colors.successText },
  failedPhoto: {
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  failedText: { fontSize: 13, color: colors.dangerText },
});
