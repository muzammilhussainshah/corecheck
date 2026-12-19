import { useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  type Asset,
  launchCamera,
  launchImageLibrary,
  type ImagePickerResponse,
} from 'react-native-image-picker';
import {
  type AnswerValue,
  answerFails,
  CHECK_STATUS_LABELS,
  DEFECT_SEVERITY_LABELS,
  describeCondition,
  evidenceRequired,
  type TemplateQuestion,
} from '@corecheck/shared';
import {
  askedQuestions,
  type CheckView,
  filesFor,
  showValue,
  submitProblems,
} from '../model';
import {
  Badge,
  type BadgeTone,
  Banner,
  Button,
  colors,
  Icon,
  Meta,
  styles,
  TopBar,
} from '../ui';

export interface CheckActions {
  answer: (
    questionId: string,
    value: AnswerValue,
    comment: string | null,
  ) => void;
  addFile: (questionId: string, asset: Asset) => void;
  removeFile: (id: string) => void;
  /** Sends a photo the server did not accept again. */
  retryFile: (id: string) => void;
  submit: () => void;
  dismissRejection: () => void;
  back: () => void;
}

const PICKER_OPTIONS = {
  mediaType: 'photo' as const,
  maxWidth: 1600,
  maxHeight: 1600,
  quality: 0.8 as const,
  // No location or other metadata leaves the device (EVD-004, MOB-009).
  includeExtra: false,
};

const choicesOf = (question: TemplateQuestion) =>
  question.type === 'pass_fail'
    ? [
        { value: 'pass', label: 'Pass' },
        { value: 'fail', label: 'Fail' },
      ]
    : question.type === 'yes_no'
      ? [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ]
      : question.options.map((option) => ({ value: option, label: option }));

/** Text typed into a field, kept until the field is left, then saved. */
const draftText = (value: AnswerValue | undefined) =>
  value === null || value === undefined ? '' : String(value);

const statusTone = (view: CheckView): BadgeTone => {
  if (view.submitQueued) return 'warning';
  const status = view.check.displayStatus;
  return status === 'overdue'
    ? 'danger'
    : status === 'returned'
      ? 'warning'
      : status === 'in_progress'
        ? 'info'
        : 'neutral';
};

/**
 * One check, answered offline or online (FRD 12, MOB-004). Every answer is
 * saved on the device straight away and sent when there is a connection;
 * follow-up questions appear as their condition is met, and submission names
 * every gap before anything is queued (CHK-006).
 */
export function CheckScreen({
  view,
  units,
  actions,
}: {
  view: CheckView;
  units: Record<string, string>;
  actions: CheckActions;
}) {
  const { check } = view;
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [fieldProblem, setFieldProblem] = useState<Record<string, string>>({});
  const editable = check.capabilities.answer && !view.submitQueued;
  const answerOf = (id: string) => view.answers[id];
  const questions = askedQuestions(view);
  const answered = questions.filter((question) => {
    const files = filesFor(view, question.id);
    return question.type === 'photo'
      ? files.server.length + files.local.length > 0
      : (answerOf(question.id)?.value ?? null) !== null;
  }).length;

  const commit = (
    question: TemplateQuestion,
    value: AnswerValue,
    comment?: string,
  ) => {
    setProblems([]);
    setFieldProblem((all) => ({ ...all, [question.id]: '' }));
    actions.answer(
      question.id,
      value,
      comment === undefined
        ? (answerOf(question.id)?.comment ?? null)
        : comment || null,
    );
  };

  const commitNumber = (question: TemplateQuestion) => {
    const text = drafts[question.id];
    if (text === undefined) return;
    if (text.trim() === '') return commit(question, null);
    const value = Number(text.replace(',', '.'));
    if (!Number.isFinite(value) || (question.type === 'meter' && value < 0))
      return setFieldProblem((all) => ({
        ...all,
        [question.id]:
          question.type === 'meter'
            ? 'Enter the reading as a number of 0 or more.'
            : 'Enter a number.',
      }));
    commit(question, value);
  };

  const pick = async (questionId: string, fromLibrary: boolean) => {
    const result: ImagePickerResponse = fromLibrary
      ? await launchImageLibrary(PICKER_OPTIONS)
      : await launchCamera({ ...PICKER_OPTIONS, saveToPhotos: false });
    const asset = result.assets?.[0];
    if (asset?.uri) actions.addFile(questionId, asset);
    else if (result.errorMessage) setProblems([result.errorMessage]);
  };

  const submit = () => {
    const gaps = submitProblems(view);
    setProblems(gaps);
    if (gaps.length === 0) actions.submit();
    else scroll.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <View style={styles.screen}>
      <TopBar
        title={check.template.name}
        subtitle={`${check.ref} · ${check.plant.assetId}`}
        onBack={actions.back}
      />
      <ScrollView
        ref={scroll}
        contentContainerStyle={[
          local.content,
          { paddingBottom: (editable ? 0 : insets.bottom) + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={local.overline}>{check.plant.assetId}</Text>
            <Badge
              tone={statusTone(view)}
              label={
                view.submitQueued
                  ? 'Waiting to sync'
                  : CHECK_STATUS_LABELS[check.displayStatus]
              }
            />
          </View>
          <Text style={styles.heading}>{check.plant.name}</Text>
          <View style={local.metaRow}>
            <Meta icon="pin">{check.plant.site.name}</Meta>
            {check.dueOn && (
              <Meta
                icon="calendar"
                color={check.overdue ? colors.dangerText : colors.muted}
              >
                Due {check.dueOn}
              </Meta>
            )}
          </View>
          <View style={local.progressRow}>
            <View style={local.progressTrack}>
              <View
                style={[
                  local.progressFill,
                  {
                    width: `${questions.length ? (answered / questions.length) * 100 : 0}%`,
                  },
                ]}
              />
            </View>
            <Text style={styles.small}>
              {answered} of {questions.length} answered
            </Text>
          </View>
        </View>

        {view.rejection && (
          <Banner
            tone="danger"
            title="Not accepted by CoreCheck"
            action={
              <Button
                title="Dismiss"
                variant="secondary"
                compact
                onPress={actions.dismissRejection}
                style={local.inlineAction}
              />
            }
          >
            {view.rejection.message}
          </Banner>
        )}
        {check.status === 'returned' && check.reviewComment && (
          <Banner tone="warning" title="Returned for correction">
            {check.reviewComment}
            {check.reviewedBy ? ` — ${check.reviewedBy}` : ''}
          </Banner>
        )}
        {view.submitQueued && view.failedFiles.length > 0 ? (
          <Banner tone="danger" title="Waiting for a photo">
            {view.failedFiles.length === 1
              ? 'A photo was'
              : `${view.failedFiles.length} photos were`}{' '}
            not accepted. Retry or remove{' '}
            {view.failedFiles.length === 1 ? 'it' : 'them'} below; the check is
            submitted once every photo has reached CoreCheck. Your answers are
            kept.
          </Banner>
        ) : view.submitQueued ? (
          <Banner tone="success" title="Submitted on this device">
            It reaches CoreCheck as soon as you are online.
          </Banner>
        ) : view.failedFiles.length > 0 ? (
          <Banner tone="danger" title="Photo not sent">
            Retry or remove the photo marked below. Your answers are kept.
          </Banner>
        ) : null}
        {!check.capabilities.answer && !view.submitQueued && (
          <Banner tone="info">
            This check cannot be changed from this device.
          </Banner>
        )}
        {problems.length > 0 && (
          <Banner tone="danger" title="Before you submit">
            {problems.map((problem) => `• ${problem}`).join('\n')}
          </Banner>
        )}

        {questions.map((question, index) => {
          const answer = answerOf(question.id);
          const value = answer?.value ?? null;
          const fails = answerFails(question, value);
          const files = filesFor(view, question.id);
          const needsComment = evidenceRequired(question.requireComment, fails);
          const hasFiles = files.server.length + files.local.length > 0;
          const needsPhoto =
            !hasFiles &&
            (question.type === 'photo'
              ? question.mandatory
              : evidenceRequired(question.requirePhoto, fails));
          const isChoice =
            question.type === 'pass_fail' ||
            question.type === 'yes_no' ||
            question.type === 'single_select';
          const showComment =
            question.requireComment !== 'never' || fails || !!answer?.comment;
          const showPhotos =
            question.type === 'photo' ||
            question.requirePhoto !== 'never' ||
            fails ||
            hasFiles;
          const serverAnswer = check.answers.find(
            (a) => a.questionId === question.id,
          );
          const done = question.type === 'photo' ? hasFiles : value !== null;
          return (
            <View
              key={question.id}
              style={[styles.card, fails && local.failCard]}
            >
              <View style={local.questionHead}>
                <View style={[local.number, done && local.numberDone]}>
                  {done ? (
                    <Icon name="check" size={14} color="#fff" stroke={3} />
                  ) : (
                    <Text style={local.numberText}>{index + 1}</Text>
                  )}
                </View>
                <View style={[styles.flex1, styles.gap4]}>
                  <Text style={local.question}>
                    {question.text}
                    {question.mandatory && (
                      <Text style={{ color: colors.danger }}> *</Text>
                    )}
                  </Text>
                  {question.showIf && (
                    <Text style={local.followUp}>
                      Follow-up ·{' '}
                      {describeCondition(question.showIf, check.questions)}
                    </Text>
                  )}
                </View>
              </View>

              {isChoice && (
                <View style={local.choices}>
                  {choicesOf(question).map((choice) => {
                    const selected = value === choice.value;
                    const failing = answerFails(question, choice.value);
                    const tint = failing
                      ? colors.danger
                      : question.type === 'single_select'
                        ? colors.brand
                        : colors.success;
                    return (
                      <Pressable
                        key={choice.value}
                        accessibilityRole="radio"
                        accessibilityState={{
                          checked: selected,
                          disabled: !editable,
                        }}
                        disabled={!editable}
                        onPress={() =>
                          commit(question, selected ? null : choice.value)
                        }
                        style={({ pressed }) => [
                          local.choice,
                          selected && {
                            backgroundColor: tint,
                            borderColor: tint,
                          },
                          pressed && styles.pressed,
                          !editable && !selected && styles.disabled,
                        ]}
                      >
                        {selected && (
                          <Icon
                            name={failing ? 'close' : 'check'}
                            size={18}
                            color="#fff"
                            stroke={2.5}
                          />
                        )}
                        <Text
                          style={[
                            local.choiceText,
                            selected && local.choiceTextSelected,
                          ]}
                        >
                          {choice.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {(question.type === 'number' || question.type === 'meter') && (
                <View
                  style={[
                    styles.inputBox,
                    !!fieldProblem[question.id] && styles.inputError,
                  ]}
                >
                  <TextInput
                    accessibilityLabel={question.text}
                    style={styles.inputText}
                    keyboardType="decimal-pad"
                    placeholder={
                      question.type === 'meter' ? 'Reading' : 'Number'
                    }
                    placeholderTextColor={colors.faint}
                    editable={editable}
                    value={drafts[question.id] ?? draftText(value)}
                    onChangeText={(text) =>
                      setDrafts((all) => ({ ...all, [question.id]: text }))
                    }
                    onEndEditing={() => commitNumber(question)}
                  />
                  {question.type === 'meter' && question.meterTypeId && (
                    <Text style={styles.unit}>
                      {units[question.meterTypeId] ?? ''}
                    </Text>
                  )}
                </View>
              )}

              {question.type === 'text' && (
                <TextInput
                  accessibilityLabel={question.text}
                  style={[styles.input, styles.notes]}
                  multiline
                  placeholder="Type your answer"
                  placeholderTextColor={colors.faint}
                  editable={editable}
                  value={drafts[question.id] ?? draftText(value)}
                  onChangeText={(text) =>
                    setDrafts((all) => ({ ...all, [question.id]: text }))
                  }
                  onEndEditing={() => {
                    const text = drafts[question.id];
                    if (text !== undefined && text !== draftText(value))
                      commit(question, text.trim() ? text : null);
                  }}
                />
              )}

              {!editable && !isChoice && question.type !== 'photo' && (
                <Text style={styles.body}>{showValue(value)}</Text>
              )}

              {fails && (
                <View style={local.failNote}>
                  <Icon name="alert" size={18} color={colors.danger} />
                  <Text style={local.failText}>
                    {question.defectSeverity
                      ? `Raises a ${DEFECT_SEVERITY_LABELS[question.defectSeverity]} Defect`
                      : 'Marked as a fail'}
                    {question.offlineOnFail ? ' · takes the plant Offline' : ''}
                  </Text>
                </View>
              )}

              {showComment && (
                <TextInput
                  accessibilityLabel={`Comment: ${question.text}`}
                  placeholder={
                    needsComment ? 'Add a comment (required)' : 'Add a comment'
                  }
                  placeholderTextColor={
                    needsComment ? colors.dangerText : colors.faint
                  }
                  style={[
                    styles.input,
                    needsComment && !answer?.comment && local.requiredInput,
                  ]}
                  multiline
                  editable={editable}
                  value={comments[question.id] ?? answer?.comment ?? ''}
                  onChangeText={(text) =>
                    setComments((all) => ({ ...all, [question.id]: text }))
                  }
                  onEndEditing={() => {
                    const text = comments[question.id];
                    if (text !== undefined && text !== (answer?.comment ?? ''))
                      commit(question, value, text.trim());
                  }}
                />
              )}

              {showPhotos && (
                <View style={styles.gap8}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.label}>Photos</Text>
                    {needsPhoto && (
                      <Text style={local.required}>Photo required</Text>
                    )}
                  </View>
                  <View style={styles.rowWrap}>
                    {files.local.map((file) => (
                      <Pressable
                        key={file.id}
                        accessibilityRole="button"
                        accessibilityLabel={
                          file.failed
                            ? `Photo not sent: ${file.failed}`
                            : 'Photo. Long-press to remove.'
                        }
                        disabled={!editable && !file.failed}
                        onLongPress={() => actions.removeFile(file.id)}
                      >
                        <Image
                          source={{ uri: file.uri }}
                          style={[
                            styles.thumbnail,
                            !!file.failed && local.thumbFailed,
                          ]}
                        />
                        {!file.uploaded && (
                          <View
                            style={[
                              local.uploading,
                              !!file.failed && local.uploadFailed,
                            ]}
                          >
                            <Icon
                              name={file.failed ? 'warning' : 'refresh'}
                              size={12}
                              color="#fff"
                            />
                          </View>
                        )}
                      </Pressable>
                    ))}
                    {files.server.length > 0 && (
                      <View style={[local.tile, local.tileSaved]}>
                        <Icon name="photo" size={22} color={colors.success} />
                        <Text style={local.tileSavedText}>
                          {files.server.length} saved
                        </Text>
                      </View>
                    )}
                    {editable && (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Take photo"
                          onPress={() => pick(question.id, false)}
                          style={({ pressed }) => [
                            local.tile,
                            needsPhoto && local.tileRequired,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Icon name="camera" size={24} color={colors.brand} />
                          <Text style={local.tileText}>Camera</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Choose photo"
                          onPress={() => pick(question.id, true)}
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
                  {files.server.length > 0 && (
                    <Text style={styles.small}>
                      On record from{' '}
                      {[
                        ...new Set(files.server.map((file) => file.uploadedBy)),
                      ].join(', ')}
                    </Text>
                  )}
                  {files.local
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
                            onPress={() => actions.retryFile(file.id)}
                          />
                          <Button
                            title="Remove"
                            icon="trash"
                            compact
                            variant="ghost"
                            onPress={() => actions.removeFile(file.id)}
                          />
                        </View>
                      </View>
                    ))}
                  {files.local.length > 0 && editable && (
                    <Text style={styles.small}>
                      Long-press a photo to remove it.
                    </Text>
                  )}
                </View>
              )}

              {!!fieldProblem[question.id] && (
                <Text style={styles.errorText}>
                  {fieldProblem[question.id]}
                </Text>
              )}
              {serverAnswer && (
                <View style={local.answeredBy}>
                  <Meta icon="user">
                    {serverAnswer.answeredBy} ·{' '}
                    {new Date(serverAnswer.answeredAt).toLocaleString([], {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Meta>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      {editable && (
        <View style={[local.footer, { paddingBottom: insets.bottom + 12 }]}>
          <Button title="Submit check" icon="check" onPress={submit} />
        </View>
      )}
    </View>
  );
}

const local = StyleSheet.create({
  thumbFailed: { borderWidth: 2, borderColor: colors.danger },
  uploadFailed: { backgroundColor: colors.danger },
  failedPhoto: {
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  failedText: { fontSize: 13, color: colors.dangerText },
  content: { padding: 16, gap: 14 },
  overline: { fontSize: 12, fontWeight: '700', color: colors.muted },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.brand },
  inlineAction: { alignSelf: 'flex-start', marginTop: 8 },
  failCard: { borderColor: colors.dangerBorder },
  questionHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  number: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  numberDone: { backgroundColor: colors.success },
  numberText: { fontSize: 13, fontWeight: '700', color: colors.brand },
  question: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.title,
    lineHeight: 22,
  },
  followUp: { fontSize: 13, color: colors.brand, fontWeight: '500' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: {
    flexGrow: 1,
    flexBasis: 120,
    flexDirection: 'row',
    gap: 6,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  choiceText: { fontSize: 16, fontWeight: '600', color: colors.text },
  choiceTextSelected: { color: '#fff' },
  failNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    backgroundColor: colors.dangerSoft,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  failText: {
    flex: 1,
    color: colors.dangerText,
    fontWeight: '600',
    fontSize: 14,
  },
  requiredInput: { borderColor: colors.dangerBorder },
  required: { fontSize: 12, fontWeight: '700', color: colors.dangerText },
  tile: {
    width: 84,
    height: 84,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brandBorder,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  tileRequired: { borderColor: colors.danger },
  tileText: { fontSize: 12, fontWeight: '600', color: colors.brand },
  tileSaved: {
    borderStyle: 'solid',
    borderColor: colors.successBorder,
    backgroundColor: colors.successSoft,
  },
  tileSavedText: { fontSize: 12, fontWeight: '600', color: colors.successText },
  uploading: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answeredBy: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
