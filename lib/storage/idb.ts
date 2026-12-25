'use client';

import {
  AuditLogEntry,
  Inspection,
  ModelRegistryEntry,
  OrganizationSettings,
  ReferenceScan,
  RepairLogEntry,
  TestRunRecord,
  TrainingAnnotation,
  Vehicle,
} from '../types';
import { INITIAL_MODEL_REGISTRY } from '../vehicle-catalog';

const DB_NAME = 'deuker_storage_v1';
const DB_VERSION = 1;
const STORE_KV = 'kv_store';
const STORE_VIDEOS = 'video_blobs';
const STORE_RECOVERY = 'recording_recovery';

export interface WorkspaceSnapshot {
  vehicles: Vehicle[];
  inspections: Inspection[];
  referenceScans: ReferenceScan[];
  repairLogs: RepairLogEntry[];
  testRuns: TestRunRecord[];
  annotations: TrainingAnnotation[];
  models: ModelRegistryEntry[];
  auditLogs: AuditLogEntry[];
  settings: OrganizationSettings;
}

export const DEFAULT_SETTINGS: OrganizationSettings = {
  organizationName: 'DEUKER Vlootbeheer NL',
  country: 'NL',
  retentionDays: 180,
  allowExternalAi: true,
  blurFacesAndPlatesOnExport: true,
  trainingConsentEnabled: false,
  activeModelId: 'deuker-hybrid-helium-v1',
  developerMode: false,
};

export function createEmptyWorkspace(): WorkspaceSnapshot {
  return {
    vehicles: [],
    inspections: [],
    referenceScans: [],
    repairLogs: [],
    testRuns: [],
    annotations: [],
    models: INITIAL_MODEL_REGISTRY,
    auditLogs: [],
    settings: DEFAULT_SETTINGS,
  };
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is niet beschikbaar in deze browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_VIDEOS)) db.createObjectStore(STORE_VIDEOS);
      if (!db.objectStoreNames.contains(STORE_RECOVERY)) db.createObjectStore(STORE_RECOVERY);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Kon lokale database niet openen.'));
  });
}

export async function loadWorkspaceFromIDB(scopeKey = 'default'): Promise<WorkspaceSnapshot> {
  try {
    const db = await openDB();
    return await new Promise<WorkspaceSnapshot>((resolve) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(`workspace_${scopeKey}`);
      req.onsuccess = () => {
        const val = req.result as WorkspaceSnapshot | undefined;
        if (val && Array.isArray(val.vehicles)) {
          const savedModels = Array.isArray(val.models) ? val.models : [];
          const savedIds = new Set(savedModels.map((m) => m.id));
          const mergedModels = [
            ...INITIAL_MODEL_REGISTRY.filter((m) => !savedIds.has(m.id)),
            ...savedModels,
          ];
          resolve({
            ...createEmptyWorkspace(),
            ...val,
            models: mergedModels.length ? mergedModels : INITIAL_MODEL_REGISTRY,
            settings: { ...DEFAULT_SETTINGS, ...(val.settings ?? {}) },
          });
        } else {
          resolve(createEmptyWorkspace());
        }
      };
      req.onerror = () => resolve(createEmptyWorkspace());
    });
  } catch {
    return createEmptyWorkspace();
  }
}

export async function saveWorkspaceToIDB(snapshot: WorkspaceSnapshot, scopeKey = 'default'): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(snapshot, `workspace_${scopeKey}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Opslaan in IndexedDB mislukt.'));
  });
}

export async function saveVideoBlob(inspectionId: string, blob: Blob): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VIDEOS, 'readwrite');
    tx.objectStore(STORE_VIDEOS).put(blob, inspectionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Opslaan van videobestand mislukt.'));
  });
}

export async function loadVideoBlob(inspectionId: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(STORE_VIDEOS, 'readonly');
      const req = tx.objectStore(STORE_VIDEOS).get(inspectionId);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteVideoBlob(inspectionId: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_VIDEOS, 'readwrite');
      tx.objectStore(STORE_VIDEOS).delete(inspectionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

// Temporary recording recovery for iPhone Safari crash/interruption resilience (Section 05 & 23)
export interface RecoveryDraft {
  id: string;
  vehicleId: string;
  plate: string;
  inspectionType: string;
  mimeType: string;
  updatedAt: string;
  blob: Blob;
}

export async function saveRecordingRecovery(draft: RecoveryDraft): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_RECOVERY, 'readwrite');
      tx.objectStore(STORE_RECOVERY).put(draft, 'active_recovery');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore quota warning during periodic chunk flush
  }
}

export async function loadRecordingRecovery(): Promise<RecoveryDraft | null> {
  try {
    const db = await openDB();
    return await new Promise<RecoveryDraft | null>((resolve) => {
      const tx = db.transaction(STORE_RECOVERY, 'readonly');
      const req = tx.objectStore(STORE_RECOVERY).get('active_recovery');
      req.onsuccess = () => resolve((req.result as RecoveryDraft) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearRecordingRecovery(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_RECOVERY, 'readwrite');
      tx.objectStore(STORE_RECOVERY).delete('active_recovery');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function getStorageEstimateMb(): Promise<{ usedMb: number | null; quotaMb: number | null }> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usedMb: est.usage !== undefined ? Number((est.usage / (1024 * 1024)).toFixed(2)) : null,
        quotaMb: est.quota !== undefined ? Number((est.quota / (1024 * 1024)).toFixed(1)) : null,
      };
    }
  } catch {
    // ignore
  }
  return { usedMb: null, quotaMb: null };
}
