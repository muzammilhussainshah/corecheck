import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { changePinSchema, type MeResponse } from '@corecheck/shared';
import { changePin, RequestFailed } from '../api';
import { Banner, Button, PinInput, styles, Wordmark } from '../ui';

/** Replace a temporary PIN before anything else (USR-AC-02). */
export function ChangePinScreen({
  me,
  onChanged,
}: {
  me: MeResponse;
  onChanged: (me: MeResponse) => void;
}) {
  const insets = useSafeAreaInsets();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const parsed = changePinSchema.safeParse({ currentPin, newPin });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    if (confirmPin !== newPin)
      return setError('The two new PINs do not match.');
    setBusy(true);
    setError(null);
    try {
      onChanged(await changePin(parsed.data));
    } catch (failure) {
      setError(
        failure instanceof RequestFailed
          ? failure.error.message
          : 'Could not change your PIN.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        local.scroll,
        { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={local.column}>
        <Wordmark width={200} />
        <View style={styles.gap4}>
          <Text style={styles.title}>Choose your PIN</Text>
          <Text style={styles.dimmed}>
            Welcome, {me.user.firstName}. Replace your temporary PIN with a
            6-digit PIN only you know.
          </Text>
        </View>
        {error && <Banner tone="danger">{error}</Banner>}
        <View style={[styles.card, local.form]}>
          <PinInput
            label="Temporary PIN"
            value={currentPin}
            onChange={setCurrentPin}
          />
          <PinInput label="New PIN" value={newPin} onChange={setNewPin} />
          <PinInput
            label="Confirm new PIN"
            value={confirmPin}
            onChange={setConfirmPin}
            error={confirmPin.length === 6 && confirmPin !== newPin}
            onDone={submit}
          />
          <Button
            title="Set my PIN"
            icon="lock"
            onPress={submit}
            loading={busy}
          />
        </View>
      </View>
    </ScrollView>
  );
}

const local = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 20 },
  column: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: 20 },
  form: { gap: 20, padding: 20 },
});
