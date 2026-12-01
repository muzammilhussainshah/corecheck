import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { customerLoginSchema, type MeResponse } from '@corecheck/shared';
import { getServer, login, RequestFailed, setServer } from '../api';
import { AuthLayout } from '../AuthLayout';
import { Banner, Button, colors, Field, PinInput, styles } from '../ui';

export function LoginScreen({
  notice,
  onSignedIn,
}: {
  notice: string | null;
  onSignedIn: (me: MeResponse) => void;
}) {
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [server, setServerField] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getServer().then(setServerField);
  }, []);

  const submit = async () => {
    const parsed = customerLoginSchema.safeParse({
      username,
      pin,
      client: 'mobile',
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setServer(server);
      onSignedIn(await login(parsed.data.username, parsed.data.pin));
    } catch (failure) {
      setError(
        failure instanceof RequestFailed
          ? failure.error.message
          : 'Could not sign in.',
      );
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Use the username and PIN your administrator gave you."
      onLogoLongPress={() => setShowServer((value) => !value)}
      footer={
        <Text style={local.footerText}>
          Your work is saved on this device and syncs automatically.
        </Text>
      }
    >
      {notice && !error && <Banner tone="info">{notice}</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}

      <Field
        label="Username"
        icon="user"
        placeholder="e.g. jsmith42"
        value={username}
        onChangeText={(value) => {
          setUsername(value);
          setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        returnKeyType="next"
      />

      <PinInput
        label="PIN"
        value={pin}
        onChange={(value) => {
          setPin(value);
          setError(null);
        }}
        error={!!error}
        onDone={submit}
        aside={
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => setShowHelp((value) => !value)}
          >
            <Text style={local.help}>Forgot PIN?</Text>
          </Pressable>
        }
      />

      {showHelp && (
        <Banner tone="info">
          Ask your administrator to reset your PIN. You will choose a new one
          the next time you sign in.
        </Banner>
      )}

      <Button
        title="Sign in"
        icon="lock"
        onPress={submit}
        loading={busy}
        disabled={!username.trim() || pin.length < 6}
      />

      {showServer && (
        <View style={local.server}>
          <Field
            label="Server address"
            icon="server"
            value={server}
            onChangeText={setServerField}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            hint="Only change this if your administrator asks you to."
          />
        </View>
      )}
    </AuthLayout>
  );
}

const local = StyleSheet.create({
  help: { fontSize: 14, fontWeight: '600', color: colors.muted },
  server: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 16,
  },
  footerText: { ...StyleSheet.flatten(styles.small), textAlign: 'center' },
});
