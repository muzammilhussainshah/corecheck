import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { customerLoginSchema, type MeResponse } from '@corecheck/shared';
import { getServer, login, RequestFailed, setServer } from '../api';
import {
  Banner,
  Button,
  colors,
  Field,
  Icon,
  PinInput,
  styles,
  Wordmark,
} from '../ui';

const hostOf = (url: string) => url.replace(/^https?:\/\//, '');

export function LoginScreen({
  notice,
  onSignedIn,
}: {
  notice: string | null;
  onSignedIn: (me: MeResponse) => void;
}) {
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [server, setServerField] = useState('');
  const [showServer, setShowServer] = useState(false);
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
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          local.scroll,
          { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={local.column}>
          <View style={local.brand}>
            <Wordmark width={200} />
          </View>
          <View style={styles.gap4}>
            <Text style={styles.title}>Welcome back</Text>
            <Text style={styles.dimmed}>
              Sign in with the username and PIN your administrator gave you.
            </Text>
          </View>

          {notice && !error && <Banner tone="info">{notice}</Banner>}
          {error && <Banner tone="danger">{error}</Banner>}

          <View style={[styles.card, local.form]}>
            <Field
              label="Username"
              icon="user"
              placeholder="Enter your username"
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
            />
            <Button
              title="Sign in"
              icon="lock"
              onPress={submit}
              loading={busy}
            />
          </View>

          <View style={local.server}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showServer }}
              onPress={() => setShowServer((value) => !value)}
              style={local.serverToggle}
              hitSlop={6}
            >
              <Icon name="server" size={16} color={colors.muted} />
              <Text style={styles.small} numberOfLines={1}>
                {showServer ? 'Hide server' : `Server: ${hostOf(server)}`}
              </Text>
            </Pressable>
            {showServer && (
              <Field
                label="Server address"
                value={server}
                onChangeText={setServerField}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                hint="Only change this if your administrator asks you to."
              />
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 20 },
  column: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: 20 },
  brand: { alignItems: 'flex-start', marginBottom: 12 },
  form: { gap: 20, padding: 20 },
  server: { gap: 12, marginTop: 4 },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
  },
});
