export interface QueuedPing { id: string; sessionId: string; capturedAt: number; payload: Record<string, unknown> }
const DB_NAME = 'saferoam-offline';
const STORE = 'pings';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function queuePing(ping: QueuedPing): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(ping); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}

export async function queuedPings(): Promise<QueuedPing[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as QueuedPing[]).sort((a, b) => a.capturedAt - b.capturedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function removePing(id: string): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}

export async function clearQueuedPings(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage unavailability during logout cleanup
  }
}
