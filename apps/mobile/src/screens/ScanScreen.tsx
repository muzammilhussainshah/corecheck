import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { Camera } from 'react-native-camera-kit';
import { tokenFromCode } from '../model';
import { Banner, Button, Field, colors, styles } from '../ui';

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
    <View style={styles.screen}>
      <View style={[styles.content, styles.headerContent]}>
        <Pressable accessibilityRole="button" onPress={onBack}>
          <Text style={styles.link}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>Scan plant QR</Text>
        <Text style={styles.dimmed}>
          Point the camera at the plant's CoreCheck label.
        </Text>
        {problem && <Banner tone="danger">{problem}</Banner>}
      </View>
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
          <Banner tone="warning">
            Camera access is off. Allow it in the phone's settings, or type the
            code below.
          </Banner>
        )}
        {(allowed === null || busy) && (
          <View style={styles.centred}>
            <ActivityIndicator color={colors.brand} />
          </View>
        )}
      </View>
      <View style={styles.content}>
        <Field
          label="Or type the code"
          autoCapitalize="none"
          autoCorrect={false}
          value={typed}
          onChangeText={setTyped}
        />
        <Button
          title="Find plant"
          variant="secondary"
          disabled={!typed.trim()}
          loading={busy}
          onPress={() => {
            handled.current = false;
            void use(typed);
          }}
        />
      </View>
    </View>
  );
}
