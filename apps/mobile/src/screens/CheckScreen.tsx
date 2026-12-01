import { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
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
import { Banner, Button, colors, styles } from '../ui';

export interface CheckActions {
  answer: (
    questionId: string,
    value: AnswerValue,
    comment: string | null,
  ) => void;
  addFile: (questionId: string, asset: Asset) => void;
  removeFile: (id: string) => void;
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
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [fieldProblem, setFieldProblem] = useState<Record<string, string>>({});
  const editable = check.capabilities.answer && !view.submitQueued;
  const answerOf = (id: string) => view.answers[id];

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
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, styles.topContent]}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable accessibilityRole="button" onPress={actions.back}>
        <Text style={styles.link}>‹ Back</Text>
      </Pressable>
      <Text style={styles.dimmed}>
        {check.ref} · {CHECK_STATUS_LABELS[check.displayStatus]}
      </Text>
      <Text style={styles.title}>{check.template.name}</Text>
      <Text style={styles.dimmed}>
        {check.plant.assetId} {check.plant.name} · {check.plant.site.name}
        {check.dueOn ? `\nDue ${check.dueOn}` : ''}
      </Text>

      {view.rejection && (
        <View style={styles.gap10}>
          <Banner tone="danger">{view.rejection.message}</Banner>
          <Button
            title="Dismiss"
            variant="secondary"
            onPress={actions.dismissRejection}
          />
        </View>
      )}
      {check.status === 'returned' && check.reviewComment && (
        <Banner tone="warning">
          Returned for correction: {check.reviewComment}
          {check.reviewedBy ? ` — ${check.reviewedBy}` : ''}
        </Banner>
      )}
      {view.submitQueued && (
        <Banner tone="warning">
          Submitted on this device. It reaches CoreCheck as soon as you are
          online.
        </Banner>
      )}
      {!check.capabilities.answer && !view.submitQueued && (
        <Banner tone="info">
          This check cannot be changed from this device.
        </Banner>
      )}
      {problems.length > 0 && (
        <Banner tone="danger">{problems.join('\n')}</Banner>
      )}

      {askedQuestions(view).map((question, index) => {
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
        return (
          <View key={question.id} style={styles.card}>
            <Text style={styles.label}>
              {index + 1}. {question.text}
              {question.mandatory ? ' *' : ''}
            </Text>
            {question.showIf && (
              <Text style={styles.dimmed}>
                Follow-up: {describeCondition(question.showIf, check.questions)}
              </Text>
            )}

            {isChoice && (
              <View style={styles.rowWrap}>
                {choicesOf(question).map((choice) => {
                  const selected = value === choice.value;
                  const failing = answerFails(question, choice.value);
                  return (
                    <View key={choice.value} style={styles.choice}>
                      <Button
                        title={choice.label}
                        variant={
                          selected
                            ? failing
                              ? 'danger'
                              : 'primary'
                            : 'secondary'
                        }
                        disabled={!editable}
                        onPress={() =>
                          commit(question, selected ? null : choice.value)
                        }
                      />
                    </View>
                  );
                })}
              </View>
            )}

            {(question.type === 'number' || question.type === 'meter') && (
              <View style={styles.row}>
                <TextInput
                  accessibilityLabel={question.text}
                  style={[styles.input, styles.flex1]}
                  keyboardType="decimal-pad"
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

            {fails && (
              <Text style={[styles.strong, { color: colors.danger }]}>
                Fail
                {question.defectSeverity
                  ? ` · raises a ${DEFECT_SEVERITY_LABELS[question.defectSeverity]} Defect`
                  : ''}
                {question.offlineOnFail ? ' · takes the plant Offline' : ''}
              </Text>
            )}

            {showComment && (
              <TextInput
                accessibilityLabel={`Comment: ${question.text}`}
                placeholder={needsComment ? 'Comment (required)' : 'Comment'}
                placeholderTextColor={colors.dimmed}
                style={styles.input}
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
              <View style={styles.gap10}>
                <View style={styles.rowWrap}>
                  {files.local.map((file) => (
                    <Pressable
                      key={file.id}
                      accessibilityRole="button"
                      accessibilityLabel="Remove photo"
                      disabled={!editable}
                      onLongPress={() => actions.removeFile(file.id)}
                    >
                      <Image
                        source={{ uri: file.uri }}
                        style={styles.thumbnail}
                      />
                    </Pressable>
                  ))}
                </View>
                {files.server.length > 0 && (
                  <Text style={styles.dimmed}>
                    {files.server.length} file
                    {files.server.length === 1 ? '' : 's'} on record (
                    {files.server.map((file) => file.uploadedBy).join(', ')})
                  </Text>
                )}
                {editable && (
                  <View style={styles.row}>
                    <View style={styles.flex1}>
                      <Button
                        title={needsPhoto ? 'Take photo *' : 'Take photo'}
                        variant="secondary"
                        onPress={() => pick(question.id, false)}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Button
                        title="Choose photo"
                        variant="secondary"
                        onPress={() => pick(question.id, true)}
                      />
                    </View>
                  </View>
                )}
                {files.local.length > 0 && editable && (
                  <Text style={styles.dimmed}>
                    Long-press a photo to remove it.
                  </Text>
                )}
              </View>
            )}

            {!!fieldProblem[question.id] && (
              <Text style={{ color: colors.danger }}>
                {fieldProblem[question.id]}
              </Text>
            )}
            {!editable && !isChoice && question.type !== 'photo' && (
              <Text>{showValue(value)}</Text>
            )}
            {serverAnswer && (
              <Text style={styles.dimmed}>
                Answered by {serverAnswer.answeredBy},{' '}
                {new Date(serverAnswer.answeredAt).toLocaleString()}
              </Text>
            )}
          </View>
        );
      })}

      {editable && <Button title="Submit check" onPress={submit} />}
    </ScrollView>
  );
}
