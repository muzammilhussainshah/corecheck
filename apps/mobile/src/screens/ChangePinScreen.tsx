import { useState } from 'react';
import { changePinSchema, type MeResponse } from '@corecheck/shared';
import { changePin, RequestFailed } from '../api';
import { AuthLayout } from '../AuthLayout';
import { Banner, Button, PinInput } from '../ui';

/** Replace a temporary PIN before anything else (USR-AC-02). */
export function ChangePinScreen({
  me,
  onChanged,
}: {
  me: MeResponse;
  onChanged: (me: MeResponse) => void;
}) {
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

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError(null);
  };

  return (
    <AuthLayout
      title="Choose your PIN"
      subtitle={`Welcome, ${me.user.firstName}. Replace your temporary PIN with a 6-digit PIN only you know.`}
    >
      {error && <Banner tone="danger">{error}</Banner>}
      <PinInput
        label="Temporary PIN"
        value={currentPin}
        onChange={edit(setCurrentPin)}
      />
      <PinInput label="New PIN" value={newPin} onChange={edit(setNewPin)} />
      <PinInput
        label="Confirm new PIN"
        value={confirmPin}
        onChange={edit(setConfirmPin)}
        error={confirmPin.length === 6 && confirmPin !== newPin}
        onDone={submit}
      />
      <Button
        title="Set my PIN"
        icon="lock"
        onPress={submit}
        loading={busy}
        disabled={
          currentPin.length < 6 || newPin.length < 6 || confirmPin.length < 6
        }
      />
    </AuthLayout>
  );
}
