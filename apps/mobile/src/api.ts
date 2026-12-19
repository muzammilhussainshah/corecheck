import { Platform } from 'react-native';
import * as Keychain from 'react-native-keychain';
import {
  type AnswerValue,
  type ApiError,
  type ChangePinInput,
  type CheckDetail,
  type CheckSummary,
  type DefectDetail,
  type DevicePlatform,
  ERROR_CODES,
  type LoginResponse,
  type MeResponse,
  type MobileDefectsResponse,
  type MobileSyncResponse,
  type NotificationList,
  type Paginated,
  type PlantDetail,
} from '@corecheck/shared';
import { getSetting, setSetting } from './db';

/** The hosted CoreCheck API that release builds use. */
const HOSTED_SERVER = 'https://corecheck-api-kahf.onrender.com';

/**
 * The API as the device sees it. A release build uses the hosted API; in
 * development an Android emulator reaches the computer at 10.0.2.2. Either
 * can be changed on the sign-in screen.
 */
export const DEFAULT_SERVER = !__DEV__
  ? HOSTED_SERVER
  : Platform.OS === 'android'
    ? 'http://10.0.2.2:4000'
    : 'http://localhost:4000';

export const getServer = async () =>
  (await getSetting('server')) ?? DEFAULT_SERVER;
export const setServer = (url: string) =>
  setSetting('server', url.replace(/\/+$/, ''));

const TOKEN_SERVICE = 'corecheck.session';

/** The session token lives in the Keychain / Android Keystore, never in plain storage. */
const getToken = async (): Promise<string | null> => {
  const stored = await Keychain.getGenericPassword({ service: TOKEN_SERVICE });
  return stored ? stored.password : null;
};
export const hasToken = async () => (await getToken()) !== null;
export const clearToken = () =>
  Keychain.resetGenericPassword({ service: TOKEN_SERVICE });

export class RequestFailed extends Error {
  constructor(readonly error: ApiError) {
    super(error.message);
  }

  /** The request never reached the server: keep the work queued. */
  get offline(): boolean {
    return this.error.statusCode === 0;
  }

  get sessionEnded(): boolean {
    return (
      this.error.statusCode === 401 ||
      this.error.code === ERROR_CODES.ACCOUNT_LOCKED ||
      this.accessEnded
    );
  }

  /**
   * The user's access is over, not merely the session: the account was
   * deactivated or the organisation closed. Their data is removed from the
   * device (MOB-008).
   */
  get accessEnded(): boolean {
    return (
      this.error.code === ERROR_CODES.ACCOUNT_INACTIVE ||
      this.error.code === ERROR_CODES.ORG_ARCHIVED
    );
  }

  /**
   * Nothing can be sent for now, whatever it is: the organisation is
   * read-only or suspended, a new PIN must be chosen, or too many requests.
   * The queue is kept for later, never dropped.
   */
  get blocked(): boolean {
    return (
      this.error.statusCode === 429 ||
      (
        [
          ERROR_CODES.ORG_READ_ONLY,
          ERROR_CODES.ORG_SUSPENDED,
          ERROR_CODES.ORG_NOT_STARTED,
          ERROR_CODES.PIN_CHANGE_REQUIRED,
          ERROR_CODES.RATE_LIMITED,
        ] as string[]
      ).includes(this.error.code)
    );
  }

  /** The server cannot accept it as sent: a fix on the device is needed. */
  get invalid(): boolean {
    return this.error.statusCode === 400 || this.error.statusCode === 413;
  }
}

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const token = await getToken();
  let response: Response;
  try {
    response = await fetch(`${await getServer()}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new RequestFailed({
      statusCode: 0,
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'No connection.',
    });
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new RequestFailed(
      body?.code
        ? (body as ApiError)
        : {
            statusCode: response.status,
            code: ERROR_CODES.INTERNAL_ERROR,
            message: 'Request failed.',
          },
    );
  }
  return body as T;
};

export const login = async (
  username: string,
  pin: string,
): Promise<MeResponse> => {
  const result = await request<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, pin, client: 'mobile' }),
  });
  await Keychain.setGenericPassword('session', result.token!, {
    service: TOKEN_SERVICE,
    accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return result.me;
};

export const me = () => request<MeResponse>('/auth/me');

export const changePin = (input: ChangePinInput) =>
  request<MeResponse>('/auth/change-pin', {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const logout = async () => {
  await request<void>('/auth/logout', { method: 'POST' }).catch(
    () => undefined,
  );
  await clearToken();
};

// ------------------------------------------------------------ inspections

/** The checks to keep on the device, plus any it already tracks (MOB-003). */
export const mobileSync = (ids: string[]) =>
  request<MobileSyncResponse>(
    `/mobile/checks${ids.length ? `?ids=${ids.join(',')}` : ''}`,
  );

export const check = (id: string) => request<CheckDetail>(`/checks/${id}`);

export const saveAnswers = (
  checkId: string,
  answers: Array<{
    questionId: string;
    value: AnswerValue;
    comment: string | null;
    answeredAt: string;
  }>,
) =>
  request<CheckDetail>(`/checks/${checkId}/answers`, {
    method: 'PUT',
    body: JSON.stringify({
      answers: answers.map((answer) => ({
        ...answer,
        comment: answer.comment ?? undefined,
      })),
    }),
  });

export const submit = (checkId: string) =>
  request<CheckDetail>(`/checks/${checkId}/submit`, { method: 'POST' });

/** Sends a photo; its device id lets a resend be stored once. */
export const uploadFile = (file: {
  id: string;
  checkId: string;
  questionId: string;
  uri: string;
  fileName: string;
  mime: string;
}) => {
  const form = new FormData();
  form.append('clientId', file.id);
  form.append('file', {
    uri: file.uri,
    type: file.mime,
    name: file.fileName,
  } as unknown as Blob);
  return request<CheckDetail>(
    `/checks/${file.checkId}/questions/${encodeURIComponent(file.questionId)}/evidence`,
    { method: 'POST', body: form },
  );
};

/** The plant a scanned QR code names, if the user may see it (PLT-AC-04). */
export const plantByQr = (token: string) =>
  request<{ id: string }>(`/plants/qr/${encodeURIComponent(token)}`);

export const plant = (id: string) => request<PlantDetail>(`/plants/${id}`);

/** The plant's checks that can be worked on now. */
export const plantChecks = async (plantId: string): Promise<CheckSummary[]> => {
  const [due, overdue] = await Promise.all(
    (['due', 'overdue'] as const).map((view) =>
      request<Paginated<CheckSummary>>(
        `/checks?plantId=${plantId}&view=${view}&pageSize=50`,
      ),
    ),
  );
  return [...overdue!.items, ...due!.items];
};

// ---------------------------------------------------------------- defects

/** The Defects to keep on the device, plus any it already holds (FRD 21). */
export const mobileDefects = (ids: string[]) =>
  request<MobileDefectsResponse>(
    `/mobile/defects${ids.length ? `?ids=${ids.join(',')}` : ''}`,
  );

export const defect = (id: string) => request<DefectDetail>(`/defects/${id}`);

export const startDefect = (id: string, startedAt: string) =>
  request<DefectDetail>(`/defects/${id}/start`, {
    method: 'POST',
    body: JSON.stringify({ startedAt }),
  });

export const recordDefectWork = (
  id: string,
  work: {
    correctiveAction: string;
    repairNotes: string;
    recordedAt: string;
    baseRecordedAt: string | null;
    force?: boolean;
  },
) =>
  request<DefectDetail>(`/defects/${id}/work`, {
    method: 'POST',
    body: JSON.stringify(work),
  });

/** Sends a repair photo; its device id lets a resend be stored once. */
export const uploadDefectEvidence = (file: {
  id: string;
  defectId: string;
  uri: string;
  fileName: string;
  mime: string;
}) => {
  const form = new FormData();
  form.append('clientId', file.id);
  form.append('file', {
    uri: file.uri,
    type: file.mime,
    name: file.fileName,
  } as unknown as Blob);
  return request<DefectDetail>(`/defects/${file.defectId}/evidence`, {
    method: 'POST',
    body: form,
  });
};

/** Starts the verification check for a Defect (online only). */
export const startVerification = (id: string, templateId: string) =>
  request<DefectDetail>(`/defects/${id}/verification`, {
    method: 'POST',
    body: JSON.stringify({ templateId }),
  });

// ---------------------------------------------------------- notifications

export const notifications = () => request<NotificationList>('/notifications');

export const markNotificationsRead = (ids: string[] | 'all') =>
  request<NotificationList>('/notifications/read', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });

/** Registers this session's push token (NTF-001); replaced at each sign-in. */
export const registerDevice = (token: string, platform: DevicePlatform) =>
  request<unknown>('/mobile/devices', {
    method: 'POST',
    body: JSON.stringify({ token, platform }),
  });

/** A stored file (evidence photo) as an image source with the session's token. */
export const fileSource = async (
  path: string,
): Promise<{ uri: string; headers: Record<string, string> }> => {
  const token = await getToken();
  return {
    uri: `${await getServer()}${path}`,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  };
};
