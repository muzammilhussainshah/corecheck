import NetInfo from '@react-native-community/netinfo';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  StatusBar,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type {
  CheckDetail,
  CheckSummary,
  MeResponse,
  NotificationItem,
  NotificationList,
  PlantDetail,
} from '@corecheck/shared';
import * as api from './src/api';
import * as db from './src/db';
import {
  buildDefectView,
  type DefectConflict,
  type DefectFile,
  type DefectMutation,
  type DefectNotice,
  type DefectView,
  workBase,
} from './src/defects';
import {
  buildView,
  type CheckView,
  type LocalFile,
  type Mutation,
  type Rejection,
} from './src/model';
import {
  forgetPushToken,
  retryPushRegistration,
  startPush,
} from './src/push';
import { AlertsScreen } from './src/screens/AlertsScreen';
import { ChangePinScreen } from './src/screens/ChangePinScreen';
import { CheckScreen } from './src/screens/CheckScreen';
import { ChecksScreen, type SyncStatus } from './src/screens/ChecksScreen';
import { DefectScreen } from './src/screens/DefectScreen';
import { DefectsScreen } from './src/screens/DefectsScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { PlantScreen } from './src/screens/PlantScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { type SyncProblem, SyncScreen } from './src/screens/SyncScreen';
import { syncNow } from './src/sync';
import { colors, LogoMark, styles, TabBar } from './src/ui';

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

/** While the app is open and online it syncs this often, as well as on every reconnect. */
const AUTO_SYNC_MS = 2 * 60_000;

type Tab = 'checks' | 'defects' | 'alerts';

type Route =
  | { name: 'list' }
  | {
      name: 'check';
      id: string;
      from: 'list' | 'plant' | 'defect';
      defectId?: string;
    }
  /** A check the user can only read, e.g. one someone else submitted first (MOB-007). */
  | {
      name: 'view';
      check: CheckDetail;
      from: 'list' | 'plant' | 'defect';
      defectId?: string;
    }
  | { name: 'defect'; id: string }
  | { name: 'sync' }
  | { name: 'scan' }
  | {
      name: 'plant';
      plant: PlantDetail;
      checks: CheckSummary[];
      problem: string | null;
    };

interface Local {
  checks: CheckView[];
  rejections: Rejection[];
  files: LocalFile[];
  outbox: Mutation[];
  defects: DefectView[];
  defectOutbox: DefectMutation[];
  defectFiles: DefectFile[];
  conflicts: DefectConflict[];
  notices: DefectNotice[];
}

const EMPTY: Local = {
  checks: [],
  rejections: [],
  files: [],
  outbox: [],
  defects: [],
  defectOutbox: [],
  defectFiles: [],
  conflicts: [],
  notices: [],
};

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof api.RequestFailed
    ? error.offline
      ? 'No connection. Try again when you are online.'
      : error.error.message
    : fallback;

const LINK = /^\/(checks|defects)\/([0-9a-f-]{36})/;

/**
 * The CoreCheck inspection app (FRD 12, FRD 21). The user's checks and
 * Defects are kept on the device, encrypted; answers, repair work and photos
 * are saved there first and synchronised whenever a connection is
 * available, so work can be completed with no signal at all (MOB-AC-01). A
 * plant's QR code opens its checks; notifications arrive in the app and as
 * native pushes.
 */
function App() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [local, setLocal] = useState<Local>(EMPTY);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('checks');
  const [route, setRoute] = useState<Route>({ name: 'list' });
  /** The plant a check was opened from, so Back returns to it. */
  const [plantRoute, setPlantRoute] = useState<Extract<
    Route,
    { name: 'plant' }
  > | null>(null);
  const [alerts, setAlerts] = useState<NotificationList>({
    items: [],
    unread: 0,
  });
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [status, setStatus] = useState<SyncStatus>({
    online: true,
    syncing: false,
    lastSyncedAt: null,
    message: null,
  });

  /** The last connection state seen, so a reconnect is noticed once. */
  const onlineRef = useRef(true);

  const refresh = useCallback(async () => {
    const [
      checks,
      answers,
      files,
      outbox,
      rejections,
      meterTypes,
      defects,
      defectOutbox,
      defectFiles,
      conflicts,
      notices,
    ] = await Promise.all([
      db.loadChecks(),
      db.loadAnswers(),
      db.loadFiles(),
      db.loadOutbox(),
      db.loadRejections(),
      db.meters(),
      db.loadDefects(),
      db.loadDefectOutbox(),
      db.loadDefectFiles(),
      db.loadDefectConflicts(),
      db.loadDefectNotices(),
    ]);
    setLocal({
      checks: checks.map((check) =>
        buildView(check, answers, files, outbox, rejections),
      ),
      rejections,
      files,
      outbox,
      defects: defects.map((defect) =>
        buildDefectView(defect, defectOutbox, defectFiles, conflicts, notices),
      ),
      defectOutbox,
      defectFiles,
      conflicts,
      notices,
    });
    setUnits(
      Object.fromEntries(meterTypes.map((meter) => [meter.id, meter.unit])),
    );
  }, []);

  /** The last alerts fetched are kept, so the list shows offline too. */
  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const list = await api.notifications();
      setAlerts(list);
      await db.setSetting('alerts', JSON.stringify(list));
    } catch {
      const saved = await db.getSetting('alerts');
      if (saved) setAlerts(JSON.parse(saved) as NotificationList);
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  /**
   * Keeps the signed-in profile so the app can start offline. Another
   * person signing in on this device never sees the last one's work
   * (MOB-008): it is removed first.
   */
  const signIn = useCallback(
    async (profile: MeResponse) => {
      const owner = await db.getSetting('owner');
      if (owner && owner !== profile.user.id) await db.wipeUserData();
      await db.setSetting('owner', profile.user.id);
      await db.setSetting('me', JSON.stringify(profile));
      await refresh();
      setMe(profile);
    },
    [refresh],
  );

  /**
   * The session is over. When access itself has ended (account deactivated,
   * organisation closed) the user's data is removed from the device;
   * otherwise work is kept for when they sign in again.
   */
  const endSession = useCallback(
    async (error: api.RequestFailed) => {
      await api.clearToken();
      if (error.accessEnded) {
        await db.wipeUserData();
        await refresh();
      }
      setMe(null);
      setRoute({ name: 'list' });
      setTab('checks');
      setNotice(
        error.accessEnded
          ? `${error.error.message} Work for this account has been removed from this device.`
          : `${error.error.message} Work on this device is kept and will sync after you sign in.`,
      );
    },
    [refresh],
  );

  const sync = useCallback(async () => {
    setStatus((current) => ({ ...current, syncing: true }));
    try {
      const { removed, removedDefects } = await syncNow();
      const parts = [
        removed > 0 &&
          `${removed} check${removed === 1 ? ' was' : 's were'} removed from this device: submitted elsewhere, reassigned, or no longer in your sites.`,
        removedDefects > 0 &&
          `${removedDefects} Defect${removedDefects === 1 ? ' was' : 's were'} removed: closed, reassigned, or no longer in your sites.`,
      ].filter(Boolean);
      setStatus((current) => ({
        ...current,
        online: true,
        syncing: false,
        lastSyncedAt: new Date(),
        message: parts.length ? parts.join(' ') : null,
      }));
      void loadAlerts();
      // Push could not register if the app was opened without a signal.
      void retryPushRegistration();
    } catch (error) {
      setStatus((current) => ({ ...current, syncing: false }));
      if (error instanceof api.RequestFailed && error.sessionEnded)
        await endSession(error);
      else if (error instanceof api.RequestFailed && error.offline)
        setStatus((current) => ({ ...current, online: false }));
      else if (error instanceof api.RequestFailed && error.blocked)
        // Kept on the device: it is sent once the account allows it again.
        setStatus((current) => ({
          ...current,
          message: `${error.error.message} Your work stays on this device until it can be sent.`,
        }));
    } finally {
      await refresh();
    }
  }, [endSession, loadAlerts, refresh]);

  // Start: open the (encrypted) database and resume a saved session.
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
            const cached = await db.getSetting('alerts');
            if (cached) setAlerts(JSON.parse(cached) as NotificationList);
            setStatus((current) => ({ ...current, online: false }));
          } else if (error instanceof api.RequestFailed && error.sessionEnded) {
            await endSession(error);
          } else {
            await api.clearToken();
          }
        }
      }
      setBooting(false);
    })();
  }, [endSession, refresh, signIn]);

  const signedIn = !!me && !me.mustChangePin;

  // Sync when signed in, whenever the connection returns, when the app
  // comes back to the foreground, and every few minutes while it is open.
  useEffect(() => {
    if (!signedIn) return undefined;
    void sync();
    const stopNet = NetInfo.addEventListener((state) => {
      const online = !!state.isConnected && state.isInternetReachable !== false;
      const returned = online && !onlineRef.current;
      onlineRef.current = online;
      setStatus((current) => ({ ...current, online }));
      if (returned) void sync();
    });
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void sync();
    }, AUTO_SYNC_MS);
    return () => {
      stopNet();
      foreground.remove();
      clearInterval(timer);
    };
  }, [signedIn, sync]);

  /** Saves a change on the device, shows it, then tries to send it. */
  const record = useCallback(
    async (change: () => Promise<unknown>) => {
      await change();
      await refresh();
      void sync();
    },
    [refresh, sync],
  );

  /**
   * Opens a check, fetching and keeping it first if it is not on the device.
   * One the user cannot work on (submitted, not theirs) opens read-only and
   * is not kept: the user still sees the submitted record (MOB-007).
   */
  const openCheck = useCallback(
    async (
      id: string,
      from: 'list' | 'plant' | 'defect',
      defectId?: string,
    ): Promise<string | null> => {
      if (!local.checks.some((view) => view.check.id === id)) {
        try {
          const check = await api.check(id);
          if (!check.capabilities.answer) {
            if (from === 'plant' && route.name === 'plant')
              setPlantRoute(route);
            setRoute({ name: 'view', check, from, defectId });
            return null;
          }
          await db.saveCheck(check);
          await refresh();
        } catch (error) {
          return messageOf(error, 'The check could not be opened.');
        }
      }
      if (from === 'plant' && route.name === 'plant') setPlantRoute(route);
      setRoute({ name: 'check', id, from, defectId });
      return null;
    },
    [local.checks, refresh, route],
  );

  /** Opens a Defect, fetching and keeping it first if it is not on the device. */
  const openDefect = useCallback(
    async (id: string): Promise<string | null> => {
      if (!local.defects.some((view) => view.defect.id === id)) {
        try {
          await db.saveDefect(await api.defect(id), true);
          await refresh();
        } catch (error) {
          return messageOf(error, 'The Defect could not be opened.');
        }
      }
      setRoute({ name: 'defect', id });
      return null;
    },
    [local.defects, refresh],
  );

  /** Opens the record a notification is about. */
  const openLink = useCallback(
    async (link: string | null) => {
      const match = link ? LINK.exec(link) : null;
      const problem = !match
        ? null
        : match[1] === 'checks'
          ? await openCheck(match[2]!, 'list')
          : await openDefect(match[2]!);
      if (!match) {
        setRoute({ name: 'list' });
        setTab('alerts');
      }
      if (problem) setStatus((current) => ({ ...current, message: problem }));
    },
    [openCheck, openDefect],
  );
  // Push handlers outlive renders: they call the latest version.
  const openLinkRef = useRef(openLink);
  openLinkRef.current = openLink;
  const syncRef = useRef(sync);
  syncRef.current = sync;

  // Native push for this session (NTF-001).
  useEffect(() => {
    if (!signedIn) return undefined;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void startPush({
      // Something changed on the server: fetch it now (and the alert).
      onForeground: () => {
        void syncRef.current();
      },
      onOpen: (message) => {
        void openLinkRef.current(message.link);
      },
    }).then((stopper) => {
      if (cancelled) stopper();
      else stop = stopper;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [signedIn]);

  const openAlert = useCallback(
    (item: NotificationItem) => {
      if (!item.readAt) {
        setAlerts((current) => ({
          items: current.items.map((other) =>
            other.id === item.id
              ? { ...other, readAt: new Date().toISOString() }
              : other,
          ),
          unread: Math.max(0, current.unread - 1),
        }));
        void api.markNotificationsRead([item.id]).catch(() => undefined);
      }
      if (item.link) void openLink(item.link);
    },
    [openLink],
  );

  /**
   * Signing out removes the user's work from the device (MOB-008). Anything
   * not yet synced is tried first; what still cannot be sent is named
   * before it is deleted.
   */
  const signOut = useCallback(async () => {
    const leave = async () => {
      await forgetPushToken();
      await api.logout();
      await db.wipeUserData();
      await refresh();
      setAlerts({ items: [], unread: 0 });
      setMe(null);
      setRoute({ name: 'list' });
      setTab('checks');
      setNotice(
        'You have signed out. Your work has been removed from this device.',
      );
    };
    if (status.online) await sync();
    const unsynced = await db.unsyncedCount();
    if (unsynced === 0) return leave();
    Alert.alert(
      'Work not synced',
      `${unsynced} change${unsynced === 1 ? ' has' : 's have'} not reached CoreCheck yet. Signing out deletes ${unsynced === 1 ? 'it' : 'them'} from this device.`,
      [
        { text: 'Stay signed in', style: 'cancel' },
        {
          text: 'Sign out and delete',
          style: 'destructive',
          onPress: () => {
            void leave();
          },
        },
      ],
    );
  }, [refresh, status.online, sync]);

  /** One step back: a check opened from a plant or Defect returns to it. */
  const goBack = useCallback(() => {
    if (route.name === 'check' && route.from === 'plant' && plantRoute)
      setRoute(plantRoute);
    else if (
      route.name === 'check' &&
      route.from === 'defect' &&
      route.defectId
    )
      setRoute({ name: 'defect', id: route.defectId });
    else setRoute({ name: 'list' });
  }, [route, plantRoute]);

  // Android's Back button moves back inside the app before leaving it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!me || me.mustChangePin) return false;
        if (route.name === 'list') {
          if (tab === 'checks') return false;
          setTab('checks');
          return true;
        }
        goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [me, route, tab, goBack]);

  const openView = useMemo(
    () =>
      route.name === 'check'
        ? (local.checks.find((view) => view.check.id === route.id) ?? null)
        : null,
    [local.checks, route],
  );
  const openDefectView = useMemo(
    () =>
      route.name === 'defect'
        ? (local.defects.find((view) => view.defect.id === route.id) ?? null)
        : null,
    [local.defects, route],
  );

  const pending =
    local.outbox.length +
    local.files.filter((file) => !file.uploaded).length +
    local.defectOutbox.filter((mutation) => mutation.type !== 'evidence')
      .length +
    local.defectFiles.length +
    local.conflicts.length;

  const refOfCheck = (checkId: string) =>
    local.checks.find((view) => view.check.id === checkId)?.check.ref ??
    local.rejections.find((item) => item.checkId === checkId)?.ref ??
    'Check';
  const refOfDefect = (defectId: string) =>
    local.defects.find((view) => view.defect.id === defectId)?.defect.ref ??
    'Defect';

  const problems: SyncProblem[] = [
    ...local.files
      .filter((file) => file.failed && !file.uploaded)
      .map((file) => ({
        key: `file-${file.id}`,
        ref: `${refOfCheck(file.checkId)} · photo`,
        message: file.failed!,
        retry: () => {
          void record(() => db.retryFile(file.id));
        },
        remove: () => {
          void record(() => db.removeFile(file.id));
        },
        open: () => {
          void openCheck(file.checkId, 'list');
        },
      })),
    ...local.rejections.map((rejection) => ({
      key: `rejection-${rejection.checkId}`,
      ref: rejection.ref,
      message: rejection.message,
      open: () => {
        void openCheck(rejection.checkId, 'list');
      },
      openLabel: 'View check',
      dismiss: () => {
        void record(() => db.dismissRejection(rejection.checkId));
      },
    })),
    ...local.defectFiles
      .filter((file) => file.failed)
      .map((file) => ({
        key: `defect-file-${file.id}`,
        ref: `${refOfDefect(file.defectId)} · repair photo`,
        message: file.failed!,
        retry: () => {
          void record(() => db.retryDefectFile(file.id, newId()));
        },
        remove: () => {
          void record(() => db.removeDefectFile(file.id));
        },
        open: () => {
          void openDefect(file.defectId);
        },
      })),
    ...local.conflicts.map((conflict) => ({
      key: `conflict-${conflict.defectId}`,
      ref: conflict.ref,
      message: `${conflict.theirs.recordedBy ?? 'Someone'} recorded different work after this device last synced. Choose which to keep.`,
      open: () => {
        void openDefect(conflict.defectId);
      },
      openLabel: 'Choose',
    })),
    ...local.notices.map((item) => ({
      key: `notice-${item.defectId}`,
      ref: item.ref,
      message: item.message,
      dismiss: () => {
        void record(() => db.dismissDefectNotice(item.defectId));
      },
    })),
  ];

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
          onSignedIn={(signedInAs) => {
            setNotice(null);
            void signIn(signedInAs);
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
          onToken={async (token) => {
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
          }}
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
    if (route.name === 'sync')
      return (
        <SyncScreen
          status={status}
          pending={pending}
          counts={{
            answers: local.outbox.filter(
              (mutation) => mutation.type === 'answer',
            ).length,
            submissions: local.outbox.filter(
              (mutation) => mutation.type === 'submit',
            ).length,
            photos:
              local.files.filter((file) => !file.uploaded && !file.failed)
                .length +
              local.defectFiles.filter((file) => !file.failed).length,
            defectWork: local.defectOutbox.filter(
              (mutation) => mutation.type !== 'evidence',
            ).length,
          }}
          problems={problems}
          encrypted={db.encrypted()}
          onSync={() => {
            void sync();
          }}
          onBack={goBack}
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
            retryFile: (id) => {
              void record(() => db.retryFile(id));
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
    if (route.name === 'view') {
      const nothing = () => undefined;
      return (
        <CheckScreen
          key={`view-${route.check.id}`}
          view={buildView(route.check, [], [], [], local.rejections)}
          units={units}
          actions={{
            back: goBack,
            answer: nothing,
            addFile: nothing,
            removeFile: nothing,
            retryFile: nothing,
            submit: nothing,
            dismissRejection: () => {
              void record(() => db.dismissRejection(route.check.id));
            },
          }}
        />
      );
    }
    if (route.name === 'defect' && openDefectView) {
      const view = openDefectView;
      const defectId = view.defect.id;
      return (
        <DefectScreen
          key={defectId}
          view={view}
          online={status.online}
          actions={{
            back: goBack,
            start: () => {
              void record(() =>
                db.queueDefectMutation({
                  id: newId(),
                  type: 'start',
                  defectId,
                  startedAt: new Date().toISOString(),
                }),
              );
            },
            saveWork: (work) => {
              void record(() =>
                db.queueDefectMutation({
                  id: newId(),
                  type: 'work',
                  defectId,
                  correctiveAction: work.correctiveAction.trim(),
                  repairNotes: work.repairNotes.trim(),
                  recordedAt: new Date().toISOString(),
                  baseRecordedAt: workBase(view.defect),
                }),
              );
            },
            addPhoto: (asset) => {
              const id = newId();
              void record(() =>
                db.addDefectFile(
                  {
                    id,
                    defectId,
                    uri: asset.uri!,
                    fileName: asset.fileName ?? `${id}.jpg`,
                    mime: asset.type ?? 'image/jpeg',
                    capturedAt: new Date().toISOString(),
                  },
                  newId(),
                ),
              );
            },
            retryPhoto: (id) => {
              void record(() => db.retryDefectFile(id, newId()));
            },
            removePhoto: (id) => {
              void record(() => db.removeDefectFile(id));
            },
            keepMine: () => {
              const conflict = view.conflict;
              if (!conflict) return;
              void record(async () => {
                await db.clearDefectConflict(defectId);
                await db.queueDefectMutation({
                  id: newId(),
                  type: 'work',
                  defectId,
                  correctiveAction: conflict.mine.correctiveAction,
                  repairNotes: conflict.mine.repairNotes,
                  recordedAt: new Date().toISOString(),
                  baseRecordedAt: conflict.theirs.recordedAt,
                  force: true,
                });
              });
            },
            keepTheirs: () => {
              void record(() => db.clearDefectConflict(defectId));
            },
            dismissNotice: () => {
              void record(() => db.dismissDefectNotice(defectId));
            },
            startVerification: async (templateId) => {
              try {
                const updated = await api.startVerification(
                  defectId,
                  templateId,
                );
                await db.saveDefect(updated);
                await refresh();
                return updated.verificationCheck
                  ? openCheck(updated.verificationCheck.id, 'defect', defectId)
                  : null;
              } catch (error) {
                return messageOf(
                  error,
                  'The verification check could not be started.',
                );
              }
            },
            openCheck: (checkId) => openCheck(checkId, 'defect', defectId),
          }}
        />
      );
    }

    const home =
      tab === 'defects' ? (
        <DefectsScreen
          views={local.defects}
          status={status}
          pending={pending}
          attention={problems.length}
          onOpen={(id) => {
            void openDefect(id);
          }}
          onSync={() => {
            void sync();
          }}
          onOpenSync={() => setRoute({ name: 'sync' })}
        />
      ) : tab === 'alerts' ? (
        <AlertsScreen
          items={alerts.items}
          unread={alerts.unread}
          loading={alertsLoading}
          online={status.online}
          onRefresh={() => {
            void loadAlerts();
          }}
          onOpen={openAlert}
          onMarkAllRead={() => {
            setAlerts((current) => ({
              items: current.items.map((item) => ({
                ...item,
                readAt: item.readAt ?? new Date().toISOString(),
              })),
              unread: 0,
            }));
            void api.markNotificationsRead('all').catch(() => undefined);
          }}
        />
      ) : (
        <ChecksScreen
          views={local.checks}
          rejections={local.rejections}
          status={status}
          pending={pending}
          attention={problems.length}
          userName={`${me.user.firstName} ${me.user.lastName}`}
          onOpen={(id) => {
            void openCheck(id, 'list');
          }}
          onScan={() => setRoute({ name: 'scan' })}
          onSync={() => {
            void sync();
          }}
          onOpenSync={() => setRoute({ name: 'sync' })}
          onDismiss={(checkId) => {
            void record(() => db.dismissRejection(checkId));
          }}
          onView={(checkId) => {
            void openCheck(checkId, 'list').then((problem) => {
              if (problem)
                setStatus((current) => ({ ...current, message: problem }));
            });
          }}
          onSignOut={() => {
            void signOut();
          }}
        />
      );
    const openDefects = local.defects.filter(
      (view) => view.defect.status !== 'closed',
    ).length;
    return (
      <View style={styles.screen}>
        <View style={styles.flex1}>{home}</View>
        <TabBar<Tab>
          tabs={[
            { key: 'checks', label: 'Checks', icon: 'clipboard' },
            {
              key: 'defects',
              label: 'Defects',
              icon: 'tool',
              badge: openDefects,
            },
            {
              key: 'alerts',
              label: 'Alerts',
              icon: 'bell',
              badge: alerts.unread,
            },
          ]}
          active={tab}
          onChange={setTab}
        />
      </View>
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
