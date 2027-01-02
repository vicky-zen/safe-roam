export interface QueuedPing {
  id: string;
  sessionId: string;
  capturedAt: number;
  payload: Record<string, unknown>;
  attempts?: number;
  lastError?: string | null;
}

export type QueuedSosStatus = 'pending' | 'failed';

export interface QueuedSos {
  id: string;
  sessionId: string;
  message: string;
  source: 'manual' | 'shake';
  capturedAt: number;
  lastLat?: number | null;
  lastLng?: number | null;
  offlineSosToken?: string | null;
  offlineSosTokenExpiresAt?: string | null;
  status: QueuedSosStatus;
  attempts: number;
  lastError?: string | null;
}

const OFFLINE_SOS_TOKENS_KEY = 'sr_offline_sos_tokens';
export const OFFLINE_SOS_HEADER = 'x-saferoam-sos-token';

function readSosTokenMap(): Record<string, { token: string; expiresAt: string | null }> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(OFFLINE_SOS_TOKENS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveSessionSosToken(
  sessionId: string,
  token: string,
  expiresAt?: string | null
): void {
  if (typeof localStorage === 'undefined' || !sessionId || !token) return;
  try {
    const map = readSosTokenMap();
    map[sessionId] = { token, expiresAt: expiresAt ?? null };
    localStorage.setItem(OFFLINE_SOS_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSessionSosToken(sessionId: string): string | null {
  if (!sessionId) return null;
  const entry = readSosTokenMap()[sessionId];
  if (!entry || typeof entry.token !== 'string' || !entry.token) return null;
  return entry.token;
}

export function clearSessionSosTokens(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(OFFLINE_SOS_TOKENS_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface EmergencyContactShortcut {
  id: string;
  contactName: string;
  contactPhone: string;
}

export interface OfflineQueueSummary {
  pingCount: number;
  sosCount: number;
  pendingSos: QueuedSos[];
  failedSos: QueuedSos[];
}

export interface FlushResult {
  skippedOffline: boolean;
  skippedLocked: boolean;
  authRequired: boolean;
  sosSent: number;
  sosDeduplicated: number;
  sosFailed: number;
  sosRemaining: number;
  pingsSent: number;
  pingsDropped: number;
  pingsRemaining: number;
}

export interface SyncManagerLike {
  register(tag: string): Promise<void>;
}

export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export interface OfflineQueueDeps {
  indexedDB?: IDBFactory;
  fetch?: typeof fetch;
  onLine?: () => boolean;
  apiBase?: string;
  csrfToken?: string | null;
  locks?: LockManagerLike | null;
  emitChange?: () => void;
}

export const OFFLINE_DB_NAME = 'saferoam-offline';
export const OFFLINE_DB_VERSION = 2;
export const PINGS_STORE = 'pings';
export const SOS_STORE = 'sos';
export const OFFLINE_SYNC_TAG = 'saferoam-offline-sync';
export const OFFLINE_FLUSH_LOCK = 'saferoam-offline-flush';
export const OFFLINE_QUEUE_EVENT = 'saferoam:offline-queue-change';
const EMERGENCY_CONTACTS_CACHE_KEY = 'sr_emergency_contact_shortcuts';
const MAX_BATCH_PINGS = 100;

let inProcessFlushPromise: Promise<FlushResult> | null = null;

function resolveIndexedDb(deps?: OfflineQueueDeps): IDBFactory | null {
  if (deps?.indexedDB) return deps.indexedDB;
  if (typeof indexedDB !== 'undefined') return indexedDB;
  return null;
}

function defaultEmitChange(): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

function notifyQueueChange(deps?: OfflineQueueDeps): void {
  if (deps?.emitChange) {
    deps.emitChange();
  } else {
    defaultEmitChange();
  }
}

function openDatabase(deps?: OfflineQueueDeps): Promise<IDBDatabase> {
  const idb = resolveIndexedDb(deps);
  if (!idb) {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }
  return new Promise((resolve, reject) => {
    const request = idb.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PINGS_STORE)) {
        db.createObjectStore(PINGS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SOS_STORE)) {
        db.createObjectStore(SOS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open offline queue database.'));
  });
}

async function withDb<T>(deps: OfflineQueueDeps | undefined, fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDatabase(deps);
  try {
    return await fn(db);
  } finally {
    try {
      db.close();
    } catch {
      // Ignore close errors in mock/closing DBs
    }
  }
}

// ── GPS Ping Queue (backwards-compatible exports) ───────────────────────────

export async function queuePing(ping: QueuedPing, deps?: OfflineQueueDeps): Promise<void> {
  await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PINGS_STORE, 'readwrite');
    tx.objectStore(PINGS_STORE).put({
      ...ping,
      attempts: typeof ping.attempts === 'number' ? ping.attempts : 0,
      lastError: ping.lastError ?? null,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to queue location ping.'));
  }));
  notifyQueueChange(deps);
}

export async function queuedPings(deps?: OfflineQueueDeps): Promise<QueuedPing[]> {
  if (!resolveIndexedDb(deps)) return [];
  return withDb(deps, (db) => new Promise<QueuedPing[]>((resolve, reject) => {
    const request = db.transaction(PINGS_STORE, 'readonly').objectStore(PINGS_STORE).getAll();
    request.onsuccess = () => {
      const items = Array.isArray(request.result) ? (request.result as QueuedPing[]) : [];
      resolve([...items].sort((a, b) => a.capturedAt - b.capturedAt));
    };
    request.onerror = () => reject(request.error ?? new Error('Failed to read queued pings.'));
  }));
}

export async function removePing(id: string, deps?: OfflineQueueDeps): Promise<void> {
  await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PINGS_STORE, 'readwrite');
    tx.objectStore(PINGS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to remove queued ping.'));
  }));
  notifyQueueChange(deps);
}

export async function clearQueuedPings(deps?: OfflineQueueDeps): Promise<void> {
  if (!resolveIndexedDb(deps)) return;
  try {
    await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PINGS_STORE, 'readwrite');
      tx.objectStore(PINGS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
    notifyQueueChange(deps);
  } catch {
    // Ignore storage unavailability during logout cleanup
  }
}

// ── SOS Offline Queue ───────────────────────────────────────────────────────

export async function queueSos(
  sos: Omit<QueuedSos, 'status' | 'attempts' | 'lastError'> & Partial<Pick<QueuedSos, 'status' | 'attempts' | 'lastError'>>,
  deps?: OfflineQueueDeps
): Promise<QueuedSos> {
  const record: QueuedSos = {
    id: sos.id,
    sessionId: sos.sessionId,
    message: sos.message,
    source: sos.source,
    capturedAt: sos.capturedAt,
    lastLat: sos.lastLat ?? null,
    lastLng: sos.lastLng ?? null,
    offlineSosToken: sos.offlineSosToken ?? getSessionSosToken(sos.sessionId),
    offlineSosTokenExpiresAt: sos.offlineSosTokenExpiresAt ?? null,
    status: sos.status ?? 'pending',
    attempts: typeof sos.attempts === 'number' ? sos.attempts : 0,
    lastError: sos.lastError ?? null,
  };
  if (record.offlineSosToken) {
    saveSessionSosToken(record.sessionId, record.offlineSosToken, record.offlineSosTokenExpiresAt);
  }
  await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SOS_STORE, 'readwrite');
    tx.objectStore(SOS_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to queue SOS alert.'));
  }));
  notifyQueueChange(deps);
  return record;
}

export async function queuedSos(deps?: OfflineQueueDeps): Promise<QueuedSos[]> {
  if (!resolveIndexedDb(deps)) return [];
  return withDb(deps, (db) => new Promise<QueuedSos[]>((resolve, reject) => {
    const request = db.transaction(SOS_STORE, 'readonly').objectStore(SOS_STORE).getAll();
    request.onsuccess = () => {
      const items = Array.isArray(request.result) ? (request.result as QueuedSos[]) : [];
      resolve([...items].sort((a, b) => a.capturedAt - b.capturedAt));
    };
    request.onerror = () => reject(request.error ?? new Error('Failed to read queued SOS alerts.'));
  }));
}

export async function removeSos(id: string, deps?: OfflineQueueDeps): Promise<void> {
  await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SOS_STORE, 'readwrite');
    tx.objectStore(SOS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to remove queued SOS alert.'));
  }));
  notifyQueueChange(deps);
}

export async function updateSosStatus(
  id: string,
  patch: Partial<Pick<QueuedSos, 'status' | 'attempts' | 'lastError'>>,
  deps?: OfflineQueueDeps
): Promise<void> {
  await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SOS_STORE, 'readwrite');
    const store = tx.objectStore(SOS_STORE);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as QueuedSos | undefined;
      if (!existing) return;
      store.put({ ...existing, ...patch });
    };
    getReq.onerror = () => reject(getReq.error ?? new Error('Failed to load SOS alert for update.'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update SOS alert status.'));
  }));
  notifyQueueChange(deps);
}

export async function getOfflineQueueSummary(deps?: OfflineQueueDeps): Promise<OfflineQueueSummary> {
  const [pings, sos] = await Promise.all([
    queuedPings(deps).catch(() => [] as QueuedPing[]),
    queuedSos(deps).catch(() => [] as QueuedSos[]),
  ]);
  return {
    pingCount: pings.length,
    sosCount: sos.length,
    pendingSos: sos.filter((item) => item.status === 'pending'),
    failedSos: sos.filter((item) => item.status === 'failed'),
  };
}

export async function clearOfflineQueue(deps?: OfflineQueueDeps): Promise<void> {
  clearCachedEmergencyContacts();
  clearSessionSosTokens();
  if (!resolveIndexedDb(deps)) return;
  try {
    await withDb(deps, (db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PINGS_STORE, SOS_STORE], 'readwrite');
      tx.objectStore(PINGS_STORE).clear();
      tx.objectStore(SOS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
    notifyQueueChange(deps);
  } catch {
    // Ignore storage unavailability during logout cleanup
  }
}

// ── Background Sync Registration (with unsupported-browser fallback) ────────

export async function requestBackgroundSync(
  registration?: { sync?: SyncManagerLike } | null
): Promise<'registered' | 'unsupported' | 'failed'> {
  try {
    let reg = registration ?? null;
    if (!reg && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      reg = (await navigator.serviceWorker.ready) as { sync?: SyncManagerLike };
    }
    if (!reg || !reg.sync || typeof reg.sync.register !== 'function') {
      return 'unsupported';
    }
    await reg.sync.register(OFFLINE_SYNC_TAG);
    return 'registered';
  } catch {
    return 'failed';
  }
}

// ── Canonical Payload Formatting & Idempotent Replay ────────────────────────

export function toBatchPingItem(item: QueuedPing): Record<string, unknown> | null {
  const lat = Number(item.payload.lat);
  const lng = Number(item.payload.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return null;
  }
  const out: Record<string, unknown> = {
    lat,
    lng,
    idempotencyKey: item.id,
    recordedAt: new Date(item.capturedAt).toISOString(),
  };
  if (typeof item.payload.accuracy === 'number' && Number.isFinite(item.payload.accuracy) && item.payload.accuracy >= 0 && item.payload.accuracy <= 50_000) {
    out.accuracy = item.payload.accuracy;
  }
  if (typeof item.payload.speed === 'number' && Number.isFinite(item.payload.speed) && item.payload.speed >= 0 && item.payload.speed <= 200) {
    out.speed = item.payload.speed;
  }
  if (typeof item.payload.heading === 'number' && Number.isFinite(item.payload.heading) && item.payload.heading >= 0 && item.payload.heading <= 360) {
    out.heading = item.payload.heading;
  }
  return out;
}

function resolveApiBase(deps?: OfflineQueueDeps): string {
  const raw = deps?.apiBase ?? '/api/v1';
  return raw.replace(/\/$/, '');
}

async function fetchCsrfToken(fetchFn: typeof fetch, apiBase: string, provided?: string | null): Promise<string | null> {
  if (provided) return provided;
  try {
    const res = await fetchFn(`${apiBase}/auth/csrf`, { credentials: 'include' });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { data?: { csrfToken?: string } } | null;
    const token = typeof body?.data?.csrfToken === 'string' && body.data.csrfToken ? body.data.csrfToken : null;
    if (token && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('saferoam:csrf-updated', { detail: { csrfToken: token } }));
    }
    return token;
  } catch {
    return null;
  }
}

async function executeFlush(deps?: OfflineQueueDeps): Promise<FlushResult> {
  const result: FlushResult = {
    skippedOffline: false,
    skippedLocked: false,
    authRequired: false,
    sosSent: 0,
    sosDeduplicated: 0,
    sosFailed: 0,
    sosRemaining: 0,
    pingsSent: 0,
    pingsDropped: 0,
    pingsRemaining: 0,
  };

  const isOnline = deps?.onLine ? deps.onLine() : typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!isOnline) {
    const summary = await getOfflineQueueSummary(deps);
    result.skippedOffline = true;
    result.sosRemaining = summary.sosCount;
    result.pingsRemaining = summary.pingCount;
    return result;
  }

  const fetchFn = deps?.fetch ?? fetch;
  const apiBase = resolveApiBase(deps);

  const [pendingSosList, pendingPingsList] = await Promise.all([
    queuedSos(deps).then((all) => all.filter((s) => s.status === 'pending')).catch(() => [] as QueuedSos[]),
    queuedPings(deps).catch(() => [] as QueuedPing[]),
  ]);

  if (pendingSosList.length === 0 && pendingPingsList.length === 0) {
    const allSos = await queuedSos(deps).catch(() => [] as QueuedSos[]);
    result.sosRemaining = allSos.length;
    return result;
  }

  const csrfToken = await fetchCsrfToken(fetchFn, apiBase, deps?.csrfToken);
  const baseHeaders: Record<string, string> = { 'content-type': 'application/json' };
  if (csrfToken) baseHeaders['x-csrf-token'] = csrfToken;

  // Priority 1: Replay queued SOS alerts FIRST using each item's stable idempotency key.
  for (const item of pendingSosList) {
    try {
      const sosHeaders: Record<string, string> = {
        ...baseHeaders,
        'x-idempotency-key': item.id,
      };
      let response = await fetchFn(`${apiBase}/sessions/${encodeURIComponent(item.sessionId)}/sos`, {
        method: 'POST',
        credentials: 'include',
        headers: sosHeaders,
        body: JSON.stringify({ message: item.message }),
      });

      // Fallback to scoped offline SOS capability token ONLY for this SOS route on 401.
      if (response.status === 401) {
        const capabilityToken = item.offlineSosToken || getSessionSosToken(item.sessionId);
        if (capabilityToken) {
          response = await fetchFn(`${apiBase}/sessions/${encodeURIComponent(item.sessionId)}/sos`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              ...sosHeaders,
              [OFFLINE_SOS_HEADER]: capabilityToken,
            },
            body: JSON.stringify({ message: item.message }),
          });
        }
      }

      if (response.ok) {
        const body = (await response.json().catch(() => null)) as { data?: { deduplicated?: boolean } } | null;
        await removeSos(item.id, deps);
        result.sosSent += 1;
        if (body?.data?.deduplicated) result.sosDeduplicated += 1;
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        result.authRequired = true;
        break;
      }

      const errBody = (await response.json().catch(() => null)) as { message?: string } | null;
      const errMsg = errBody?.message ?? `Server rejected SOS (${response.status}).`;

      if (response.status === 400 || response.status === 404 || response.status === 410) {
        // Never silently discard an SOS — mark failed so user can see it and call/text directly.
        await updateSosStatus(
          item.id,
          { status: 'failed', attempts: item.attempts + 1, lastError: errMsg },
          deps
        );
        result.sosFailed += 1;
        continue;
      }

      // Transient (429/5xx): keep pending for retry
      await updateSosStatus(
        item.id,
        { status: 'pending', attempts: item.attempts + 1, lastError: errMsg },
        deps
      );
    } catch {
      await updateSosStatus(
        item.id,
        { status: 'pending', attempts: item.attempts + 1, lastError: 'Network unreachable.' },
        deps
      );
      const afterErr = await getOfflineQueueSummary(deps);
      result.sosRemaining = afterErr.sosCount;
      result.pingsRemaining = afterErr.pingCount;
      return result;
    }
  }

  // Priority 2: Replay queued GPS pings in canonical flat batches of <= 100.
  if (!result.authRequired && pendingPingsList.length > 0) {
    const sessionIds = [...new Set(pendingPingsList.map((item) => item.sessionId))];
    for (const sessionId of sessionIds) {
      const sessionPings = pendingPingsList.filter((item) => item.sessionId === sessionId);
      for (let offset = 0; offset < sessionPings.length; offset += MAX_BATCH_PINGS) {
        const chunk = sessionPings.slice(offset, offset + MAX_BATCH_PINGS);
        const validPairs = chunk
          .map((item) => ({ item, body: toBatchPingItem(item) }))
          .filter((pair): pair is { item: QueuedPing; body: Record<string, unknown> } => pair.body !== null);
        const invalidItems = chunk.filter((item) => toBatchPingItem(item) === null);

        if (invalidItems.length > 0) {
          await Promise.all(invalidItems.map((item) => removePing(item.id, deps)));
          result.pingsDropped += invalidItems.length;
        }
        if (validPairs.length === 0) continue;

        try {
          let response = await fetchFn(`${apiBase}/sessions/${encodeURIComponent(sessionId)}/pings/batch`, {
            method: 'POST',
            credentials: 'include',
            headers: baseHeaders,
            body: JSON.stringify({ pings: validPairs.map((pair) => pair.body) }),
          });

          if (response.status === 401) {
            const capabilityToken = getSessionSosToken(sessionId);
            if (capabilityToken) {
              response = await fetchFn(`${apiBase}/sessions/${encodeURIComponent(sessionId)}/pings/batch`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  ...baseHeaders,
                  [OFFLINE_SOS_HEADER]: capabilityToken,
                },
                body: JSON.stringify({ pings: validPairs.map((pair) => pair.body) }),
              });
            }
          }

          if (response.ok) {
            await Promise.all(validPairs.map((pair) => removePing(pair.item.id, deps)));
            result.pingsSent += validPairs.length;
            continue;
          }

          if (response.status === 401 || response.status === 403) {
            result.authRequired = true;
            break;
          }

          if (response.status === 400 || response.status === 404 || response.status === 410) {
            // Session already ended or payload permanently invalid — drop so queue cannot deadlock.
            await Promise.all(validPairs.map((pair) => removePing(pair.item.id, deps)));
            result.pingsDropped += validPairs.length;
            continue;
          }

          // Transient (429/5xx): keep queued for later retry
          break;
        } catch {
          break;
        }
      }
      if (result.authRequired) break;
    }
  }

  const finalSummary = await getOfflineQueueSummary(deps);
  result.sosRemaining = finalSummary.sosCount;
  result.pingsRemaining = finalSummary.pingCount;
  return result;
}

export async function flushOfflineQueue(deps?: OfflineQueueDeps): Promise<FlushResult> {
  const lockManager =
    deps?.locks !== undefined
      ? deps.locks
      : typeof navigator !== 'undefined' && 'locks' in navigator
        ? ((navigator as unknown as { locks?: LockManagerLike }).locks ?? null)
        : null;

  if (lockManager && typeof lockManager.request === 'function') {
    return lockManager.request(OFFLINE_FLUSH_LOCK, () => executeFlush(deps));
  }

  if (inProcessFlushPromise) {
    return inProcessFlushPromise;
  }

  inProcessFlushPromise = executeFlush(deps).finally(() => {
    inProcessFlushPromise = null;
  });
  return inProcessFlushPromise;
}

// ── Direct Emergency Call & SMS Helpers ─────────────────────────────────────

export function sanitizeDialNumber(phone: string): string {
  return String(phone ?? '').replace(/[^0-9+*#]/g, '');
}

export function buildEmergencyTelUri(phone: string): string {
  const clean = sanitizeDialNumber(phone);
  return `tel:${clean || '112'}`;
}

export function buildEmergencySmsUri(phone: string, body: string): string {
  const clean = sanitizeDialNumber(phone) || '112';
  const encoded = encodeURIComponent(body.trim());
  return `sms:${clean}?body=${encoded}`;
}

export function formatOfflineSosSmsBody(input: {
  lastLat?: number | null;
  lastLng?: number | null;
  userName?: string | null;
  note?: string | null;
}): string {
  const parts: string[] = [];
  const who = input.userName?.trim() ? ` from ${input.userName.trim()}` : '';
  parts.push(`EMERGENCY SOS${who}: SafeRoam could not send this alert over mobile data.`);
  if (typeof input.lastLat === 'number' && Number.isFinite(input.lastLat) && typeof input.lastLng === 'number' && Number.isFinite(input.lastLng)) {
    const lat = input.lastLat.toFixed(5);
    const lng = input.lastLng.toFixed(5);
    parts.push(`Last location: ${lat},${lng} (https://maps.google.com/?q=${lat},${lng})`);
  }
  if (input.note?.trim()) {
    parts.push(input.note.trim());
  }
  parts.push('Please call or send help immediately.');
  return parts.join(' ');
}

export function cacheEmergencyContacts(
  contacts: ReadonlyArray<{ id: string; contactName: string; contactPhone?: string | null }>
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const shortcuts: EmergencyContactShortcut[] = contacts
      .filter((c) => typeof c.contactPhone === 'string' && sanitizeDialNumber(c.contactPhone).length > 0)
      .slice(0, 5)
      .map((c) => ({
        id: c.id,
        contactName: c.contactName,
        contactPhone: sanitizeDialNumber(c.contactPhone!),
      }));
    localStorage.setItem(EMERGENCY_CONTACTS_CACHE_KEY, JSON.stringify(shortcuts));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedEmergencyContacts(): EmergencyContactShortcut[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(EMERGENCY_CONTACTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EmergencyContactShortcut =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.contactName === 'string' &&
        typeof item.contactPhone === 'string' &&
        sanitizeDialNumber(item.contactPhone).length > 0
    );
  } catch {
    return [];
  }
}

export function clearCachedEmergencyContacts(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(EMERGENCY_CONTACTS_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}
