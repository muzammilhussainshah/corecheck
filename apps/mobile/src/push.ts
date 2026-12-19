import { getApps } from '@react-native-firebase/app';
import {
  AuthorizationStatus,
  deleteToken,
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  requestPermission,
} from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import { registerDevice } from './api';

/**
 * Native push notifications (NTF-001) through Firebase Cloud Messaging,
 * which also delivers to iOS through APNs.
 *
 * A build made without the organisation's Firebase files
 * (google-services.json, GoogleService-Info.plist) has no Firebase app: push
 * is then simply off, and in-app and email notifications still arrive.
 */
export interface PushMessage {
  title: string;
  body: string;
  /** The record to open, e.g. /defects/<id>. */
  link: string | null;
}

const available = (): boolean => {
  try {
    return getApps().length > 0;
  } catch {
    return false;
  }
};

const asMessage = (message: {
  notification?: { title?: string; body?: string };
  data?: Record<string, unknown>;
}): PushMessage => ({
  title: message.notification?.title ?? 'CoreCheck',
  body: message.notification?.body ?? '',
  link:
    typeof message.data?.link === 'string' && message.data.link
      ? message.data.link
      : null,
});

/** Asks to show notifications: Android 13+ and iOS ask the user once. */
const allowed = async (): Promise<boolean> => {
  if (Platform.OS === 'android') {
    if (Platform.Version < 33) return true;
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  }
  const status = await requestPermission(getMessaging());
  return (
    status === AuthorizationStatus.AUTHORIZED ||
    status === AuthorizationStatus.PROVISIONAL
  );
};

/**
 * Registers this device for the signed-in session's push notifications and
 * listens for them. Returns a function that stops listening. The server
 * forgets the token when the session ends (sign-out, revoked access).
 */
export const startPush = async (handlers: {
  /** A notification arrived while the app was open. */
  onForeground: (message: PushMessage) => void;
  /** The user tapped a notification to open the app. */
  onOpen: (message: PushMessage) => void;
}): Promise<() => void> => {
  if (!available()) return () => undefined;
  const messaging = getMessaging();
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  const stops: Array<() => void> = [];
  try {
    if (!(await allowed())) return () => undefined;
    await registerDevice(await getToken(messaging), platform);
    stops.push(
      onTokenRefresh(messaging, (token) => {
        void registerDevice(token, platform).catch(() => undefined);
      }),
      onMessage(messaging, (message) =>
        handlers.onForeground(asMessage(message)),
      ),
      onNotificationOpenedApp(messaging, (message) =>
        handlers.onOpen(asMessage(message)),
      ),
    );
    const initial = await getInitialNotification(messaging);
    if (initial) handlers.onOpen(asMessage(initial));
  } catch (error) {
    // Push is an extra channel: the app carries on without it.
    console.warn('[push] Could not register for notifications', error);
  }
  return () => stops.forEach((stop) => stop());
};

/** A new token next time, so the next user of the device is not sent this one's. */
export const forgetPushToken = async (): Promise<void> => {
  if (!available()) return;
  await deleteToken(getMessaging()).catch(() => undefined);
};
