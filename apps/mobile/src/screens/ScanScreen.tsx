import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  PermissionsAndroid,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera } from 'react-native-camera-kit';
import { tokenFromCode } from '../model';
import { Banner, Button, colors, Field, IconButton, styles } from '../ui';

/**
 * Scans a plant's CoreCheck QR code with the camera (PLT-AC-04). The code
 * only names the plant: the server decides whether this user may see it.
 * The code can also be typed, e.g. when a label is damaged.
 */
export function ScanScreen({
  online,
  onToken,
  onBack,
}: {
  online: boolean;
  /** Finds the plant; resolves to a message when it cannot. */
  onToken: (token: string) => Promise<string | null>;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [allowed, setAllowed] = useState<boolean | null>(
    Platform.OS === 'android' ? null : true,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const handled = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Camera',
      message: 'CoreCheck uses the camera to scan plant QR codes.',
      buttonPositive: 'Allow',
    }).then((result) =>
      setAllowed(result === PermissionsAndroid.RESULTS.GRANTED),
    );
  }, []);

  const use = async (code: string) => {
    if (handled.current || busy) return;
    const token = tokenFromCode(code);
    if (!token) {
      setProblem('That is not a CoreCheck plant QR code.');
      return;
    }
    if (!online) {
      setProblem(
        'Finding the plant needs a connection. Try again when you are online.',
      );
      return;
    }
    handled.current = true;
    setBusy(true);
    const failure = await onToken(token);
    setBusy(false);
    if (failure) {
      handled.current = false;
      setProblem(failure);
    }
  };

  return (
    <KeyboardAvoidingView
      style={local.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" />
      <View style={styles.cameraBox}>
        {allowed === true && (
          <Camera
            style={styles.flex1}
            scanBarcode
            showFrame
            laserColor={colors.brand}
            frameColor="#ffffff"
            allowedBarcodeTypes={['qr']}
            onReadCode={(event) => {
              void use(event.nativeEvent.codeStringValue);
            }}
          />
        )}
        {allowed === false && (
          <View style={[styles.centred, local.denied]}>
            <Text style={local.deniedTitle}>Camera access is off</Text>
            <Text style={local.deniedText}>
              Allow it in the phone's settings, or type the code below.
            </Text>
          </View>
        )}
        {(allowed === null || busy) && (
          <View style={[StyleSheet.absoluteFill, styles.centred, local.dim]}>
            <ActivityIndicator color="#fff" size="large" />
            {busy && <Text style={local.deniedText}>Finding the plant…</Text>}
          </View>
        )}
        <View style={[local.overlay, { paddingTop: insets.top + 8 }]}>
          <View style={local.back}>
            <IconButton
              icon="back"
              label="Back"
              color="#fff"
              onPress={onBack}
            />
          </View>
          <View style={styles.flex1}>
            <Text style={local.title}>Scan plant QR</Text>
            <Text style={local.subtitle}>
              Point the camera at the CoreCheck label on the plant
            </Text>
          </View>
        </View>
      </View>

      <View style={[local.sheet, { paddingBottom: insets.bottom + 16 }]}>
        {problem && <Banner tone="danger">{problem}</Banner>}
        <Field
          label="Or enter the code"
          icon="keyboard"
          placeholder="Code or link from the label"
          autoCapitalize="none"
          autoCorrect={false}
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={() => {
            handled.current = false;
            void use(typed);
          }}
        />
        <Button
          title="Find plant"
          icon="chevron"
          variant="secondary"
          disabled={!typed.trim()}
          loading={busy}
          onPress={() => {
            handled.current = false;
            void use(typed);
          }}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 16,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  back: { borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  subtitle: { color: 'rgba(255,255,255,0.8)', fontSize: 13, marginTop: 2 },
  dim: { backgroundColor: 'rgba(0,0,0,0.55)', gap: 12 },
  denied: { padding: 32, gap: 8 },
  deniedTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  deniedText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
    textAlign: 'center',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -24,
    padding: 20,
    gap: 14,
  },
});
