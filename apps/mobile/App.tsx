import NetInfo from '@react-native-community/netinfo';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { CheckSummary, MeResponse, PlantDetail } from '@corecheck/shared';
import * as api from './src/api';
import * as db from './src/db';
import { buildView, type CheckView, type Rejection } from './src/model';
import { ChangePinScreen } from './src/screens/ChangePinScreen';
import { CheckScreen } from './src/screens/CheckScreen';
import { ChecksScreen, type SyncStatus } from './src/screens/ChecksScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { PlantScreen } from './src/screens/PlantScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { syncNow } from './src/sync';
import { colors, LogoMark, styles } from './src/ui';

/**
 * A v4-format id for a queued change or photo. It only needs to be unique
 * per device (the server uses it to recognise a resend), not unpredictable.
 */
const HEX = '0123456789abcdef';
const newId = (): string =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) =>
    char === 'x'
      ? HEX[Math.floor(Math.random() * 16)]!
      : '89ab'[Math.floor(Math.random() * 4)]!,
  );

type Route =
  | { name: 'list' }
  | { name: 'check'; id: string; from: 'list' | 'plant' }
  | { name: 'scan' }
  | {
      name: 'plant';
      plant: PlantDetail;
      checks: CheckSummary[];
      problem: string | null;
    };

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof api.RequestFailed
    ? error.offline
      ? 'No connection. Try again when you are online.'
      : error.error.message
    : fallback;

/**
 * The CoreCheck inspection app (FRD 12, FRD 21). The user's checks are kept
 * on the device; answers and photos are saved there first and synchronised
 * whenever a connection is available, so a check can be completed with no
 * signal at all (MOB-AC-01). A plant's QR code opens its checks.
 */
function App() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [views, setViews] = useState<CheckView[]>([]);
  const [rejections, setRejections] = useState<Rejection[]>([]);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(0);
  const [route, setRoute] = useState<Route>({ name: 'list' });
  /** The plant a check was opened from, so Back returns to it. */
  const [plantRoute, setPlantRoute] = useState<Extract<
    Route,
    { name: 'plant' }
  > | null>(null);
  const [status, setStatus] = useState<SyncStatus>({
    online: true,
    syncing: false,
    lastSyncedAt: null,
    message: null,
  });

  /** Keeps the last signed-in profile so the app can start offline. */
  const signIn = useCallback(async (profile: MeResponse) => {
    await db.setSetting('me', JSON.stringify(profile));
    setMe(profile);
  }, []);

  const refresh = useCallback(async () => {
    const [checks, answers, files, outbox, refused, meterTypes] =
      await Promise.all([
        db.loadChecks(),
        db.loadAnswers(),
        db.loadFiles(),
        db.loadOutbox(),
        db.loadRejections(),
        db.meters(),
      ]);
    setViews(
      checks.map((check) => buildView(check, answers, files, outbox, refused)),
    );
    setRejections(refused);
    setUnits(
      Object.fromEntries(meterTypes.map((meter) => [meter.id, meter.unit])),
    );
    setPending(outbox.length + files.filter((file) => !file.uploaded).length);
  }, []);

  const endSession = useCallback(async (message: string) => {
    await api.clearToken();
    setMe(null);
    setRoute({ name: 'list' });
    setNotice(
      `${message} Work on this device is kept and will sync after you sign in.`,
    );
  }, []);

  const sync = useCallback(async () => {
    setStatus((current) => ({ ...current, syncing: true }));
    try {
      const { removed } = await syncNow();
      setStatus((current) => ({
        ...current,
        online: true,
        syncing: false,
        lastSyncedAt: new Date(),
        message:
          removed > 0
            ? `${removed} check${removed === 1 ? ' was' : 's were'} removed from this device: submitted elsewhere, reassigned, or no longer in your sites.`
            : null,
      }));
    } catch (error) {
      setStatus((current) => ({ ...current, syncing: false }));
      if (error instanceof api.RequestFailed && error.sessionEnded)
        await endSession(error.error.message);
      else if (error instanceof api.RequestFailed && error.offline)
        setStatus((current) => ({ ...current, online: false }));
    } finally {
      await refresh();
    }
  }, [endSession, refresh]);

  // Start: open the database and resume a saved session.
  useEffect(() => {
    (async () => {
      await db.initDatabase();
      await refresh();
      if (await api.hasToken()) {
        try {
          await signIn(await api.me());
        } catch (error) {
          if (error instanceof api.RequestFailed && error.offline) {
            // Offline at start: carry on with what is on the device.
            const saved = await db.getSetting('me');
            if (saved) setMe(JSON.parse(saved) as MeResponse);
            setStatus((current) => ({ ...current, online: false }));
          } else if (error instanceof api.RequestFailed && error.sessionEnded) {
            await endSession(error.error.message);
          } else {
            await api.clearToken();
          }
        }
      }
      setBooting(false);
    })();
  }, [endSession, refresh, signIn]);

  // Sync when signed in, and again whenever the connection returns.
  useEffect(() => {
    if (!me || me.mustChangePin) return undefined;
    void sync();
    return NetInfo.addEventListener((state) => {
      const online = !!state.isConnected && state.isInternetReachable !== false;
      setStatus((current) => ({ ...current, online }));
      if (online) void sync();
    });
  }, [me, sync]);

  /** Saves a change on the device, shows it, then tries to send it. */
  const record = useCallback(
    async (change: () => Promise<unknown>) => {
      await change();
      await refresh();
      void sync();
    },
    [refresh, sync],
  );

  /** Opens a check, fetching and keeping it first if it is not on the device. */
  const openCheck = useCallback(
    async (id: string, from: 'list' | 'plant'): Promise<string | null> => {
      if (!views.some((view) => view.check.id === id)) {
        try {
          const check = await api.check(id);
          if (!check.capabilities.answer)
            return 'You cannot work on this check: it is not due yet, is assigned to someone else, or is already submitted.';
          await db.saveCheck(check);
          await refresh();
        } catch (error) {
          return messageOf(error, 'The check could not be opened.');
        }
      }
      if (from === 'plant' && route.name === 'plant') setPlantRoute(route);
      setRoute({ name: 'check', id, from });
      return null;
    },
    [views, refresh, route],
  );

  /** A scanned plant: its details and the checks that can be done now. */
  const findPlant = useCallback(
    async (token: string): Promise<string | null> => {
      try {
        const { id } = await api.plantByQr(token);
        const [plant, checks] = await Promise.all([
          api.plant(id),
          api.plantChecks(id),
        ]);
        setRoute({ name: 'plant', plant, checks, problem: null });
        return null;
      } catch (error) {
        if (
          error instanceof api.RequestFailed &&
          error.error.statusCode === 404
        )
          return 'This plant was not found, or is not at one of your sites.';
        return messageOf(error, 'The plant could not be found.');
      }
    },
    [],
  );

  /** One step back: a check opened from a plant returns to that plant. */
  const goBack = useCallback(() => {
    if (route.name === 'check' && route.from === 'plant' && plantRoute)
      setRoute(plantRoute);
    else setRoute({ name: 'list' });
  }, [route, plantRoute]);

  // Android's Back button moves back inside the app before leaving it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!me || me.mustChangePin || route.name === 'list') return false;
        goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [me, route, goBack]);

  const openView = useMemo(
    () =>
      route.name === 'check'
        ? (views.find((view) => view.check.id === route.id) ?? null)
        : null,
    [views, route],
  );

  const content = (() => {
    if (booting) {
      return (
        <View style={[styles.screen, styles.centred, styles.gap16]}>
          <LogoMark size={72} />
          <ActivityIndicator color={colors.brand} />
        </View>
      );
    }
    if (!me) {
      return (
        <LoginScreen
          notice={notice}
          onSignedIn={(signedIn) => {
            setNotice(null);
            void signIn(signedIn);
          }}
        />
      );
    }
    if (me.mustChangePin)
      return (
        <ChangePinScreen
          me={me}
          onChanged={(changed) => {
            void signIn(changed);
          }}
        />
      );
    if (route.name === 'scan')
      return (
        <ScanScreen
          online={status.online}
          onToken={findPlant}
          onBack={() => setRoute({ name: 'list' })}
        />
      );
    if (route.name === 'plant')
      return (
        <PlantScreen
          plant={route.plant}
          checks={route.checks}
          problem={route.problem}
          onBack={() => setRoute({ name: 'list' })}
          onOpen={(id) => {
            void openCheck(id, 'plant').then((problem) => {
              if (problem) setRoute({ ...route, problem });
            });
          }}
        />
      );
    if (route.name === 'check' && openView) {
      const checkId = openView.check.id;
      return (
        <CheckScreen
          key={checkId}
          view={openView}
          units={units}
          actions={{
            back: goBack,
            answer: (questionId, value, comment) => {
              void record(() =>
                db.queueMutation({
                  id: newId(),
                  type: 'answer',
                  checkId,
                  questionId,
                  value,
                  comment,
                  answeredAt: new Date().toISOString(),
                }),
              );
            },
            addFile: (questionId, asset) => {
              const id = newId();
              void record(() =>
                db.addFile({
                  id,
                  checkId,
                  questionId,
                  uri: asset.uri!,
                  fileName: asset.fileName ?? `${id}.jpg`,
                  mime: asset.type ?? 'image/jpeg',
                  capturedAt: new Date().toISOString(),
                }),
              );
            },
            removeFile: (id) => {
              void record(() => db.removeFile(id));
            },
            submit: () => {
              void record(() =>
                db.queueMutation({
                  id: newId(),
                  type: 'submit',
                  checkId,
                  submittedAt: new Date().toISOString(),
                }),
              );
            },
            dismissRejection: () => {
              void record(() => db.dismissRejection(checkId));
            },
          }}
        />
      );
    }
    return (
      <ChecksScreen
        views={views}
        rejections={rejections}
        status={status}
        pending={pending}
        userName={`${me.user.firstName} ${me.user.lastName}`}
        onOpen={(id) => {
          void openCheck(id, 'list');
        }}
        onScan={() => setRoute({ name: 'scan' })}
        onSync={() => {
          void sync();
        }}
        onDismiss={(checkId) => {
          void record(() => db.dismissRejection(checkId));
        }}
        onSignOut={async () => {
          await api.logout();
          setMe(null);
          setRoute({ name: 'list' });
          setNotice('You have signed out.');
        }}
      />
    );
  })();

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {content}
    </SafeAreaProvider>
  );
}

export default App;
