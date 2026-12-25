'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, logOutFirebase, signInWithGoogle, testFirestoreConnection } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import {
  clearRecordingRecovery,
  createEmptyWorkspace,
  deleteVideoBlob,
  getStorageEstimateMb,
  loadRecordingRecovery,
  loadWorkspaceFromIDB,
  RecoveryDraft,
  saveVideoBlob,
  saveWorkspaceToIDB,
  WorkspaceSnapshot,
} from '@/lib/storage/idb';
import {
  AuditLogEntry,
  BoundingBox,
  ComparisonStatus,
  DamageInstance,
  DebugSession,
  ExtractedFrame,
  InferenceCallLog,
  Inspection,
  InspectionType,
  OrganizationSettings,
  RawDetectionCandidate,
  ReferenceScan,
  RepairLogEntry,
  ReviewStatus,
  TestRunRecord,
  TrainingAnnotation,
  UserRole,
  Vehicle,
  VehicleBodyType,
  VehicleSide,
} from '@/lib/types';
import {
  buildCoverageReport,
  compareWithReference,
  generateTechnicalSummary,
  normalizeDutchPlate,
  verifyAndClusterDetections,
} from '@/lib/engine/quality-coverage';
import {
  detectDeviceCapabilities,
  extractAdaptiveFramesFromVideo,
  extractFrameFromImageFile,
} from '@/lib/engine/frame-analyzer';
import {
  cropCandidatePatchFromDataUrl,
  normalizeModelBoundingBox,
} from '@/lib/engine/bbox-utils';
import {
  detectDamageFromFrameDataUrl,
  localCVDetectionsToCandidates,
} from '@/lib/engine/local-cv-detector';
import {
  ALL_VEHICLE_PARTS,
  DAMAGE_CATEGORIES,
  getCategoryDefinition,
  getPartLabel,
} from '@/lib/vehicle-catalog';

export type AnalysisMode = 'local_cv' | 'hybrid_helium' | 'carbon_high';

export type ScreenId =
  | 'login'
  | 'dashboard'
  | 'plate-scanner'
  | 'inspection-select'
  | 'live-scanner'
  | 'analyze'
  | 'results'
  | 'damage-detail'
  | 'vehicles'
  | 'admin'
  | 'testlab';

export interface ActiveUserSession {
  mode: 'firebase' | 'local';
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  organizationId: string;
  emailVerified: boolean;
}

export interface AnalysisProgressState {
  active: boolean;
  stepIndex: number; // 0..5
  stepLabel: string;
  detail: string;
  percent: number;
  error: string | null;
  inspectionId: string | null;
}

export interface PendingScanConfig {
  vehicleId: string;
  inspectionType: InspectionType;
  captureSource: 'camera' | 'upload';
  useCarbonHighThinking: boolean;
  analysisMode?: AnalysisMode;
}

export interface CameraTelemetryInput {
  activeCameraLabel: string;
  resolution: string;
  actualFps: number;
  mimeType: string;
  torchSupported: boolean;
  focusMode: string;
  droppedFrames: number;
}

interface DeukerContextValue {
  screen: ScreenId;
  navigate: (screen: ScreenId) => void;
  session: ActiveUserSession | null;
  authReady: boolean;
  authError: string | null;
  firestoreStatus: 'checking' | 'connected' | 'offline';
  workspace: WorkspaceSnapshot;
  workspaceLoaded: boolean;
  recoveryDraft: RecoveryDraft | null;
  selectedVehicleId: string | null;
  setSelectedVehicleId: (id: string | null) => void;
  selectedInspectionId: string | null;
  setSelectedInspectionId: (id: string | null) => void;
  selectedDamageId: string | null;
  setSelectedDamageId: (id: string | null) => void;
  pendingScan: PendingScanConfig | null;
  setPendingScan: (cfg: PendingScanConfig | null) => void;
  analysisProgress: AnalysisProgressState;
  resetAnalysisError: () => void;
  // Auth actions
  loginWithGoogle: () => Promise<void>;
  enterLocalWorkspace: (name?: string, role?: UserRole) => void;
  logout: () => Promise<void>;
  // Domain actions
  upsertVehicle: (input: {
    id?: string;
    plate: string;
    make: string;
    model: string;
    color: string;
    bodyType: VehicleBodyType;
    fuelType?: string;
    massKg?: number;
    firstRegistration?: string;
    vehicleKind?: string;
    rdwVerified: boolean;
  }) => Vehicle;
  runInspectionPipeline: (params: {
    vehicleId: string;
    inspectionType: InspectionType;
    mediaBlob: Blob;
    isImage?: boolean;
    preCapturedFrames?: ExtractedFrame[];
    useCarbonHighThinking?: boolean;
    analysisMode?: AnalysisMode;
    cameraTelemetry?: Partial<CameraTelemetryInput>;
    navigateToResults?: boolean;
  }) => Promise<Inspection>;
  confirmReferenceScan: (inspectionId: string) => ReferenceScan | null;
  updateDamageReview: (
    inspectionId: string,
    damageId: string,
    updates: {
      reviewStatus?: ReviewStatus;
      partId?: string;
      category?: string;
      bbox?: BoundingBox;
      comparisonStatus?: ComparisonStatus;
      notes?: string;
    },
  ) => void;
  addManualDamage: (
    inspectionId: string,
    input: {
      partId: string;
      category: string;
      description: string;
      frameId: string;
      timestampSec: number;
      bbox: BoundingBox;
      sizeClass: DamageInstance['sizeClass'];
    },
  ) => void;
  addRepairLog: (entry: Omit<RepairLogEntry, 'id' | 'recordedBy'>) => void;
  addAnnotation: (ann: Omit<TrainingAnnotation, 'id' | 'createdBy' | 'createdAt'>) => void;
  deleteAnnotation: (id: string) => void;
  saveTestRun: (run: TestRunRecord) => void;
  deleteTestRun: (id: string) => void;
  setActiveModel: (modelId: string) => void;
  updateSettings: (patch: Partial<OrganizationSettings>) => void;
  purgeExpiredData: () => Promise<{ removedInspections: number }>;
  discardRecoveryDraft: () => Promise<void>;
  recoverDraftAndAnalyze: () => Promise<void>;
  logAudit: (action: string, entityType: string, entityId: string, details: string) => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const DeukerContext = createContext<DeukerContextValue | null>(null);

const BOOTSTRAP_ADMIN_EMAIL = 'majaloesjes@gmail.com';
const VALID_SIDES: VehicleSide[] = ['front', 'left', 'right', 'rear', 'top', 'wheels'];

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function DeukerProvider({ children }: { children: React.ReactNode }) {
  const [screen, setScreen] = useState<ScreenId>('login');
  const [session, setSession] = useState<ActiveUserSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firestoreStatus, setFirestoreStatus] = useState<'checking' | 'connected' | 'offline'>('checking');

  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => createEmptyWorkspace());
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [recoveryDraft, setRecoveryDraft] = useState<RecoveryDraft | null>(null);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedInspectionId, setSelectedInspectionId] = useState<string | null>(null);
  const [selectedDamageId, setSelectedDamageId] = useState<string | null>(null);
  const [pendingScan, setPendingScan] = useState<PendingScanConfig | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgressState>({
    active: false,
    stepIndex: 0,
    stepLabel: '',
    detail: '',
    percent: 0,
    error: null,
    inspectionId: null,
  });

  const workspaceRef = useRef(workspace);
  const sessionRef = useRef(session);
  useEffect(() => {
    workspaceRef.current = workspace;
    sessionRef.current = session;
  }, [workspace, session]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const navigate = useCallback((next: ScreenId) => {
    setScreen(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  // Load workspace from IndexedDB + check recovery draft + check Firestore reachability
  useEffect(() => {
    let active = true;
    void (async () => {
      const [loaded, draft, fsConn] = await Promise.all([
        loadWorkspaceFromIDB('default'),
        loadRecordingRecovery(),
        testFirestoreConnection(),
      ]);
      if (!active) return;
      setWorkspace(loaded);
      setWorkspaceLoaded(true);
      setRecoveryDraft(draft);
      setFirestoreStatus(fsConn === 'connected' ? 'connected' : 'offline');
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist workspace snapshot to IndexedDB whenever it changes (after initial load)
  useEffect(() => {
    if (!workspaceLoaded) return;
    const timer = window.setTimeout(() => {
      void saveWorkspaceToIDB(workspace, 'default');
    }, 250);
    return () => window.clearTimeout(timer);
  }, [workspace, workspaceLoaded]);

  // Listen to Firebase Auth state & support ?autostart=1 local workspace mode
  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const autostart = params?.get('autostart') === '1';

    const unsub = onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        const isBootstrapAdmin = (user.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
        const orgId = `org_${user.uid.slice(0, 12)}`;
        const nextSession: ActiveUserSession = {
          mode: 'firebase',
          uid: user.uid,
          displayName: user.displayName || user.email || 'Inspecteur',
          email: user.email || '',
          role: isBootstrapAdmin ? 'admin' : 'inspector',
          organizationId: orgId,
          emailVerified: user.emailVerified,
        };
        setSession(nextSession);
        setAuthReady(true);
        setScreen((prev) => (prev === 'login' ? 'dashboard' : prev));

        // Sync lightweight vehicle metadata from Firestore when verified
        if (user.emailVerified) {
          void (async () => {
            try {
              const userDocRef = doc(db, 'users', user.uid);
              await setDoc(
                userDocRef,
                {
                  uid: user.uid,
                  organizationId: orgId,
                  displayName: nextSession.displayName.slice(0, 120),
                  role: nextSession.role,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
                { merge: true },
              );
              const q = query(
                collection(db, 'vehicles'),
                where('organizationId', '==', orgId),
                limit(50),
              );
              const snap = await getDocs(q);
              if (!snap.empty) {
                const cloudVehicles: Vehicle[] = snap.docs.map((d) => {
                  const data = d.data();
                  return {
                    id: d.id,
                    organizationId: String(data.organizationId || orgId),
                    plate: String(data.plate || ''),
                    make: String(data.make || ''),
                    model: String(data.model || ''),
                    color: String(data.color || ''),
                    bodyType: (data.bodyType as VehicleBodyType) || 'hatchback',
                    fuelType: data.fuelType ? String(data.fuelType) : undefined,
                    massKg: typeof data.massKg === 'number' ? data.massKg : undefined,
                    firstRegistration: data.firstRegistration ? String(data.firstRegistration) : undefined,
                    rdwVerified: Boolean(data.rdwVerified),
                    activeReferenceId: data.activeReferenceId ? String(data.activeReferenceId) : undefined,
                    activeReferenceVersion:
                      typeof data.activeReferenceVersion === 'number' ? data.activeReferenceVersion : undefined,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                });
                setWorkspace((prev) => {
                  const map = new Map(prev.vehicles.map((v) => [v.id, v]));
                  for (const cv of cloudVehicles) {
                    if (!map.has(cv.id)) map.set(cv.id, cv);
                  }
                  return { ...prev, vehicles: Array.from(map.values()) };
                });
              }
            } catch (err) {
              try {
                handleFirestoreError(err, OperationType.GET, 'vehicles');
              } catch {
                // Keep app functional with local IndexedDB fallback
              }
            }
          })();
        }
      } else {
        setAuthReady(true);
        if (autostart) {
          setSession((prev) =>
            prev ?? {
              mode: 'local',
              uid: 'local-inspector',
              displayName: 'Lokale Inspecteur',
              email: 'lokaal@deuker.nl',
              role: 'admin',
              organizationId: 'org_local_deuker',
              emailVerified: false,
            },
          );
          setScreen((prev) => (prev === 'login' ? 'dashboard' : prev));
        }
      }
    });

    return () => unsub();
  }, []);

  const appendAudit = useCallback(
    (action: string, entityType: string, entityId: string, details: string) => {
      const actor = sessionRef.current?.displayName || 'Systeem';
      const entry: AuditLogEntry = {
        id: makeId('aud'),
        actorName: actor,
        action,
        entityType,
        entityId,
        details,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs].slice(0, 250),
      }));
    },
    [],
  );

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      showToast('Ingelogd via Firebase Google-account.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google-aanmelding mislukt.';
      setAuthError(
        msg.includes('popup-closed')
          ? 'Aanmeldvenster is gesloten voordat de aanmelding werd voltooid.'
          : `Aanmelden via Google mislukt (${msg}). U kunt ook direct starten in de lokale werkruimte.`,
      );
    }
  }, [showToast]);

  const enterLocalWorkspace = useCallback(
    (name = 'Inspecteur (Lokaal)', role: UserRole = 'admin') => {
      setAuthError(null);
      setSession({
        mode: 'local',
        uid: 'local-inspector',
        displayName: name.trim() || 'Inspecteur (Lokaal)',
        email: 'lokaal@deuker.nl',
        role,
        organizationId: 'org_local_deuker',
        emailVerified: false,
      });
      setScreen('dashboard');
      showToast('Lokale werkruimte geactiveerd (opslag via IndexedDB).');
    },
    [showToast],
  );

  const logout = useCallback(async () => {
    if (sessionRef.current?.mode === 'firebase') {
      await logOutFirebase();
    }
    setSession(null);
    setScreen('login');
  }, []);

  const syncVehicleToCloud = useCallback((v: Vehicle) => {
    const s = sessionRef.current;
    if (!s || s.mode !== 'firebase' || !s.emailVerified) return;
    void setDoc(
      doc(db, 'vehicles', v.id),
      {
        organizationId: s.organizationId,
        plate: v.plate.slice(0, 20),
        make: v.make.slice(0, 80),
        model: v.model.slice(0, 100),
        color: v.color.slice(0, 50),
        bodyType: v.bodyType,
        fuelType: (v.fuelType || '').slice(0, 60),
        rdwVerified: v.rdwVerified,
        activeReferenceId: v.activeReferenceId || '',
        activeReferenceVersion: v.activeReferenceVersion || 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    ).catch((err) => {
      try {
        handleFirestoreError(err, OperationType.WRITE, `vehicles/${v.id}`);
      } catch {
        // non-blocking cloud sync
      }
    });
  }, []);

  const upsertVehicle = useCallback<DeukerContextValue['upsertVehicle']>(
    (input) => {
      const norm = normalizeDutchPlate(input.plate);
      const now = new Date().toISOString();
      const orgId = sessionRef.current?.organizationId || 'org_local_deuker';
      const existing = input.id
        ? workspaceRef.current.vehicles.find((v) => v.id === input.id)
        : undefined;

      const vehicle: Vehicle = existing
        ? {
            ...existing,
            plate: norm.formatted || input.plate.toUpperCase(),
            make: input.make.trim(),
            model: input.model.trim(),
            color: input.color.trim(),
            bodyType: input.bodyType,
            fuelType: input.fuelType,
            massKg: input.massKg,
            firstRegistration: input.firstRegistration,
            vehicleKind: input.vehicleKind,
            rdwVerified: input.rdwVerified,
            updatedAt: now,
          }
        : {
            id: makeId('veh'), // Independent internal ID (never coupled strictly to plate string)
            organizationId: orgId,
            plate: norm.formatted || input.plate.toUpperCase(),
            make: input.make.trim() || 'Onbekend merk',
            model: input.model.trim() || 'Onbekend model',
            color: input.color.trim() || 'Onbekend',
            bodyType: input.bodyType,
            fuelType: input.fuelType,
            massKg: input.massKg,
            firstRegistration: input.firstRegistration,
            vehicleKind: input.vehicleKind,
            rdwVerified: input.rdwVerified,
            createdAt: now,
            updatedAt: now,
          };

      setWorkspace((prev) => {
        const exists = prev.vehicles.some((v) => v.id === vehicle.id);
        return {
          ...prev,
          vehicles: exists
            ? prev.vehicles.map((v) => (v.id === vehicle.id ? vehicle : v))
            : [vehicle, ...prev.vehicles],
        };
      });
      syncVehicleToCloud(vehicle);
      appendAudit(
        existing ? 'VEHICLE_UPDATED' : 'VEHICLE_CREATED',
        'vehicle',
        vehicle.id,
        `Kenteken ${vehicle.plate} (${vehicle.make} ${vehicle.model})`,
      );
      return vehicle;
    },
    [appendAudit, syncVehicleToCloud],
  );

  const resetAnalysisError = useCallback(() => {
    setAnalysisProgress({
      active: false,
      stepIndex: 0,
      stepLabel: '',
      detail: '',
      percent: 0,
      error: null,
      inspectionId: null,
    });
  }, []);

  /**
   * End-to-end REAL inspection pipeline (zero fake detections, zero mock timings).
   */
  const runInspectionPipeline = useCallback<DeukerContextValue['runInspectionPipeline']>(
    async (params) => {
      const startedAt = performance.now();
      const vehicle = workspaceRef.current.vehicles.find((v) => v.id === params.vehicleId);
      if (!vehicle) {
        throw new Error('Geselecteerd voertuig niet gevonden.');
      }

      const inspectionId = makeId('insp');
      const capabilities = detectDeviceCapabilities();
      const orgId = sessionRef.current?.organizationId || 'org_local_deuker';
      const inspectorName = sessionRef.current?.displayName || 'Inspecteur';
      const settings = workspaceRef.current.settings;
      const activeModel =
        workspaceRef.current.models.find((m) => m.id === settings.activeModelId) ??
        workspaceRef.current.models[0];
      const effectiveMode: AnalysisMode =
        params.analysisMode ??
        (params.useCarbonHighThinking
          ? 'carbon_high'
          : activeModel?.id === 'deuker-local-cv-v1' || !settings.allowExternalAi
            ? 'local_cv'
            : activeModel?.version === 'gemini-4-carbon'
              ? 'carbon_high'
              : 'hybrid_helium');
      const useCarbon = effectiveMode === 'carbon_high';
      const useExternalAi = effectiveMode !== 'local_cv' && settings.allowExternalAi;
      const modelLabel =
        effectiveMode === 'local_cv'
          ? 'deuker-local-cv-1.0'
          : useCarbon
            ? 'gemini-4-carbon'
            : 'gemini-helium';

      const activeRef = workspaceRef.current.referenceScans.find(
        (r) => r.vehicleId === vehicle.id && r.active,
      );

      const errors: string[] = [];
      const inferenceCalls: InferenceCallLog[] = [];

      setAnalysisProgress({
        active: true,
        stepIndex: 0,
        stepLabel: 'Video en beeldmateriaal verwerken',
        detail: 'Adaptieve keyframeselectie en scherptemeting op werkelijke pixels...',
        percent: 10,
        error: null,
        inspectionId,
      });

      let frames: ExtractedFrame[] = [];
      let durationSec = 0;
      let skippedCount = 0;
      let videoWidth = 0;
      let videoHeight = 0;

      try {
        if (params.preCapturedFrames && params.preCapturedFrames.length > 0) {
          frames = params.preCapturedFrames.slice(0, 12);
          durationSec = Number(
            Math.max(0, frames[frames.length - 1]?.timestampSec ?? 0).toFixed(2),
          );
          videoWidth = frames[0]?.width || 1280;
          videoHeight = frames[0]?.height || 720;
          setAnalysisProgress((prev) => ({
            ...prev,
            stepIndex: 0,
            percent: 34,
            detail: `${frames.length} haarscherpe begeleide HD-opnames gereed voor analyse...`,
          }));
        } else if (params.isImage && params.mediaBlob instanceof File) {
          const single = await extractFrameFromImageFile(params.mediaBlob);
          frames = [single];
          durationSec = 0;
          videoWidth = single.width;
          videoHeight = single.height;
        } else {
          const extracted = await extractAdaptiveFramesFromVideo(params.mediaBlob, {
            maxFrames: 12,
            targetWidth: 1280,
            onProgress: (pct, detail) => {
              setAnalysisProgress((prev) => ({
                ...prev,
                stepIndex: 0,
                percent: Math.min(35, 10 + Math.round(pct * 0.25)),
                detail,
              }));
            },
          });
          frames = extracted.frames;
          durationSec = extracted.durationSec;
          skippedCount = extracted.skippedCount;
          videoWidth = extracted.width;
          videoHeight = extracted.height;
        }

        if (frames.length === 0) {
          throw new Error('Geen bruikbare frames konden worden geëxtraheerd uit het bestand.');
        }

        if (params.mediaBlob && params.mediaBlob.size > 0) {
          await saveVideoBlob(inspectionId, params.mediaBlob);
        }
        await clearRecordingRecovery();
        setRecoveryDraft(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Fout bij verwerken van video/afbeelding.';
        errors.push(msg);
        setAnalysisProgress({
          active: false,
          stepIndex: 0,
          stepLabel: 'Verwerking mislukt',
          detail: msg,
          percent: 0,
          error: msg,
          inspectionId,
        });
        throw err;
      }

      const avgMetric = (fn: (f: ExtractedFrame) => number) =>
        Number((frames.reduce((s, f) => s + fn(f), 0) / Math.max(1, frames.length)).toFixed(3));

      const imageQualitySummary = {
        avgSharpness: avgMetric((f) => f.quality.sharpness),
        avgExposure: avgMetric((f) => f.quality.exposure),
        avgMotionBlur: avgMetric((f) => f.quality.motionBlur),
        avgReflection: avgMetric((f) => f.quality.reflectionScore),
        avgOcclusion: avgMetric((f) => f.quality.occlusionScore),
        avgEffectiveResolution: avgMetric((f) => f.quality.effectiveResolution),
      };

      const localCvRejectedEntries: Array<{
        id: string;
        frameId: string;
        timestampSec: number;
        partId: string;
        category: string;
        confidence: number;
        reason:
          | 'possible_reflection'
          | 'tire_lettering_or_tread_pattern'
          | 'below_confidence_threshold'
          | 'factory_seam_or_sensor'
          | 'water_droplet_or_soap_bubble';
        explanation: string;
      }> = [];
      let localCvRejectedCount = 0;

      const runLocalCvFallback = async (): Promise<RawDetectionCandidate[]> => {
        const localCvStart = performance.now();
        const found: RawDetectionCandidate[] = [];
        for (const frame of frames) {
          try {
            const cvRes = await detectDamageFromFrameDataUrl(frame.dataUrl, {
              sensitivity: 'balanced',
              minConfidence: 0.46,
              maxDetections: 6,
              analysisWidth: 320,
            });
            found.push(
              ...localCVDetectionsToCandidates({
                frameId: frame.id,
                timestampSec: frame.timestampSec,
                detections: cvRes.detections,
                defaultPartId: 'front_bumper',
                defaultSide: 'front',
              }),
            );
            localCvRejectedCount += cvRes.rejected.length;
            cvRes.rejected.slice(0, 4).forEach((rej, rIdx) => {
              localCvRejectedEntries.push({
                id: `cvrej-${frame.id}-${rIdx + 1}`,
                frameId: frame.id,
                timestampSec: frame.timestampSec,
                partId: 'onbekend',
                category: 'ruisfilter',
                confidence: rej.confidence,
                reason:
                  rej.reason === 'possible_reflection'
                    ? 'possible_reflection'
                    : rej.reason === 'repetitive_texture'
                      ? 'tire_lettering_or_tread_pattern'
                      : rej.reason === 'factory_edge_or_border'
                        ? 'factory_seam_or_sensor'
                        : 'below_confidence_threshold',
                explanation: `[Eigen CV] ${rej.explanation}`,
              });
            });
          } catch (err) {
            errors.push(
              `Eigen CV-analyse mislukt op frame ${frame.id}: ${err instanceof Error ? err.message : 'onbekende fout'}`,
            );
          }
        }
        const localCvLatencyMs = Math.round(performance.now() - localCvStart);
        inferenceCalls.push({
          id: makeId('inf-cv'),
          endpoint: 'local://deuker-eigen-cv-1.0',
          model: 'deuker-local-cv-1.0',
          latencyMs: localCvLatencyMs,
          status: 'ok',
          frameCount: frames.length,
          timestamp: new Date().toISOString(),
        });
        return found;
      };

      const observedPartsByFrame: Record<string, { partId: string; visibility: number; viewingAngle: number }[]> = {};
      const rawCandidates: RawDetectionCandidate[] = [];
      let aiFailedReason: string | undefined;
      let aiFallbackToLocalCv = false;
      let modelUsed = 'deuker-local-cv-1.0';
      let aiSucceededBatches = 0;

      if (useExternalAi) {
        const refFramesPayload = activeRef
          ? Object.entries(activeRef.partFrames)
              .slice(0, 2)
              .map(([partId, dataUrl]) => ({ partId, dataUrl }))
          : [];
        const knownSummary = activeRef?.knownDamages.length
          ? activeRef.knownDamages
              .filter((d) => d.reviewStatus !== 'rejected_no_damage')
              .map((d) => `- ${d.partLabel} (${d.partId}): ${d.categoryLabel} op ${d.relativePosition}`)
              .join('\n')
          : undefined;

        const batchSize = 3;
        const totalBatches = Math.ceil(frames.length / batchSize);
        const validPartIds = new Set(ALL_VEHICLE_PARTS.map((p) => p.id));
        const validCategoryIds = new Set(DAMAGE_CATEGORIES.map((c) => c.id));
        let lastModelUsed = modelLabel;

        for (let bIdx = 0; bIdx < totalBatches; bIdx++) {
          const batchFrames = frames.slice(bIdx * batchSize, (bIdx + 1) * batchSize);
          setAnalysisProgress({
            active: true,
            stepIndex: 2,
            stepLabel: `Fase 1: Schade- en onderdeeldetectie (batch ${bIdx + 1}/${totalBatches})`,
            detail: `Analyseert ${batchFrames.length} scherpe keyframes met ${modelLabel}...`,
            percent: 42 + Math.round(((bIdx + 0.5) / totalBatches) * 24),
            error: null,
            inspectionId,
          });

          const callStart = performance.now();
          try {
            const res = await fetch('/api/ai/analyze-inspection', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                frames: batchFrames.map((f) => ({
                  id: f.id,
                  timestampSec: f.timestampSec,
                  dataUrl: f.dataUrl,
                })),
                referenceFrames: bIdx === 0 ? refFramesPayload : [],
                vehicleBodyType: vehicle.bodyType,
                plate: vehicle.plate,
                knownDamagesSummary: knownSummary,
                useCarbonHighThinking: useCarbon,
              }),
            });
            const data = await res.json();
            const latencyMs = Math.round(performance.now() - callStart);

            if (!res.ok) {
              aiFailedReason = data.error || `AI-analyse mislukt (HTTP ${res.status}).`;
              inferenceCalls.push({
                id: makeId('inf'),
                endpoint: '/api/ai/analyze-inspection',
                model: modelLabel,
                latencyMs,
                status: 'error',
                frameCount: batchFrames.length,
                errorMessage: aiFailedReason,
                timestamp: new Date().toISOString(),
              });
              continue;
            }

            aiSucceededBatches += 1;
            lastModelUsed = data.modelUsed || modelLabel;
            inferenceCalls.push({
              id: makeId('inf'),
              endpoint: '/api/ai/analyze-inspection',
              model: lastModelUsed,
              latencyMs: data.latencyMs ?? latencyMs,
              status: 'ok',
              frameCount: batchFrames.length,
              timestamp: new Date().toISOString(),
            });

            if (data.sceneWarning) {
              errors.push(`Scènewaarschuwing: ${data.sceneWarning}`);
            }
            if (data.vehicleVisible === false && totalBatches === 1) {
              errors.push(
                'Geen duidelijk voertuig of voertuigonderdeel herkend in het aangeleverde beeldmateriaal.',
              );
            }
            if (data.multipleVehiclesDetected) {
              errors.push(
                'Meerdere voertuigen zichtbaar in beeld — controleer of gedetecteerde onderdelen bij het juiste voertuig horen.',
              );
            }

            if (Array.isArray(data.frameObservations)) {
              for (const obs of data.frameObservations) {
                const frame = batchFrames[obs.frameIndex];
                if (!frame) continue;
                const side = VALID_SIDES.includes(obs.primarySide) ? (obs.primarySide as VehicleSide) : 'unknown';
                frame.detectedSide = side;
                const cleanParts = Array.isArray(obs.parts)
                  ? obs.parts
                      .filter((p: { partId?: string }) => p.partId && validPartIds.has(p.partId))
                      .map((p: { partId: string; visibility: number; viewingAngle: number }) => ({
                        partId: p.partId,
                        visibility: Number(p.visibility) || 0,
                        viewingAngle: Number(p.viewingAngle) || 0.6,
                      }))
                  : [];
                frame.detectedParts = cleanParts.map((p: { partId: string }) => p.partId);
                observedPartsByFrame[frame.id] = cleanParts;
              }
            }

            if (Array.isArray(data.detections)) {
              data.detections.forEach(
                (
                  d: {
                    frameIndex: number;
                    partId: string;
                    side: string;
                    category: string;
                    box_2d?: number[];
                    x?: number;
                    y?: number;
                    width?: number;
                    height?: number;
                    confidence: number;
                    description: string;
                    physicalEvidence?: string;
                    isTireOrRimNoiseSuspect?: boolean;
                    reflectionRisk?: number;
                    sizeClass?: string;
                  },
                  idx: number,
                ) => {
                  const frame = batchFrames[d.frameIndex] ?? batchFrames[0];
                  if (!frame) return;
                  const partId = validPartIds.has(d.partId) ? d.partId : 'front_bumper';
                  const category = validCategoryIds.has(d.category) ? d.category : 'scratch';
                  const side = VALID_SIDES.includes(d.side as VehicleSide)
                    ? (d.side as VehicleSide)
                    : ALL_VEHICLE_PARTS.find((p) => p.id === partId)?.side || 'front';
                  const sizeClass = (['klein', 'middelgroot', 'groot', 'onbekend'].includes(d.sizeClass || '')
                    ? d.sizeClass
                    : 'onbekend') as DamageInstance['sizeClass'];
                  const bbox = normalizeModelBoundingBox({
                    box_2d: d.box_2d,
                    x: d.x,
                    y: d.y,
                    width: d.width,
                    height: d.height,
                  });
                  const descText = [d.description, d.physicalEvidence]
                    .filter((s): s is string => Boolean(s && s.trim()))
                    .join(' — ');

                  rawCandidates.push({
                    id: `cand-b${bIdx + 1}-${idx + 1}`,
                    frameId: frame.id,
                    timestampSec: frame.timestampSec,
                    partId,
                    side,
                    category,
                    bbox,
                    confidence: Math.max(0, Math.min(1, Number(d.confidence) || 0.5)),
                    description: descText || 'Waargenomen fysieke schade.',
                    isTireOrRimNoiseSuspect: Boolean(d.isTireOrRimNoiseSuspect),
                    reflectionRisk: typeof d.reflectionRisk === 'number' ? d.reflectionRisk : undefined,
                    sizeClass,
                    sizeConfidence: 'geen_fysieke_schaal',
                  });
                },
              );
            }
          } catch (err) {
            aiFailedReason =
              err instanceof Error
                ? `Netwerk- of serverfout bij AI-analyse: ${err.message}`
                : 'AI-analyse onbereikbaar.';
            inferenceCalls.push({
              id: makeId('inf'),
              endpoint: '/api/ai/analyze-inspection',
              model: modelLabel,
              latencyMs: Math.round(performance.now() - callStart),
              status: 'error',
              frameCount: batchFrames.length,
              errorMessage: aiFailedReason,
              timestamp: new Date().toISOString(),
            });
          }
        }

        if (aiSucceededBatches > 0) {
          modelUsed = `${lastModelUsed} (2-staps)`;
        } else {
          aiFallbackToLocalCv = true;
          errors.push(
            `${aiFailedReason || 'AI-analyse mislukt.'} Automatisch teruggevallen op DEUKER Eigen CV-Engine (zonder AI).`,
          );
          modelUsed = 'deuker-local-cv-1.0';
          const fallbackCands = await runLocalCvFallback();
          rawCandidates.push(...fallbackCands);
        }
      } else {
        setAnalysisProgress({
          active: true,
          stepIndex: 2,
          stepLabel: 'Lokale CV-schadedetectie (zonder AI)',
          detail: `Eigen CV-engine analyseert ${frames.length} keyframes lokaal in uw browser...`,
          percent: 58,
          error: null,
          inspectionId,
        });
        modelUsed = 'deuker-local-cv-1.0';
        const localCands = await runLocalCvFallback();
        rawCandidates.push(...localCands);
      }

      const clustered = verifyAndClusterDetections({
        vehicleId: vehicle.id,
        inspectionId,
        modelVersion: modelUsed,
        candidates: rawCandidates,
        frames,
        confidenceThreshold: aiSucceededBatches > 0 ? 0.36 : 0.46,
      });

      const pass2RejectedEntries: typeof localCvRejectedEntries = [];
      let verifiedInstances = clustered.instances;

      if (aiSucceededBatches > 0 && clustered.instances.length > 0) {
        setAnalysisProgress({
          active: true,
          stepIndex: 3,
          stepLabel: 'Fase 2: Close-up schadeverificatie & reflectiefilter',
          detail: `Ingezoomde verificatie van ${clustered.instances.length} schadekandidaat/kandidaten om reflecties en valse meldingen uit te sluiten...`,
          percent: 72,
          error: null,
          inspectionId,
        });

        const frameById = new Map(frames.map((f) => [f.id, f]));
        const verifyPayload: Array<{
          candidateId: string;
          partId: string;
          category: string;
          description: string;
          initialConfidence: number;
          cropDataUrl: string;
        }> = [];

        for (const inst of clustered.instances.slice(0, 10)) {
          const srcFrame = frameById.get(inst.detailFrameId || inst.overviewFrameId || '');
          if (!srcFrame) continue;
          try {
            const cropDataUrl = await cropCandidatePatchFromDataUrl(srcFrame.dataUrl, inst.bbox, {
              maxDim: 640,
              contextMultiplier: 2.2,
            });
            verifyPayload.push({
              candidateId: inst.id,
              partId: inst.partId,
              category: inst.category,
              description: inst.description,
              initialConfidence: inst.detectionScore,
              cropDataUrl,
            });
          } catch {
            // Keep candidate if crop fails
          }
        }

        if (verifyPayload.length > 0) {
          const verdictMap = new Map<
            string,
            {
              verified: boolean;
              rejectReason?: string;
              partId?: string;
              category?: string;
              sizeClass?: string;
              confidence: number;
              dutchExplanation: string;
            }
          >();
          const vBatchSize = 4;
          let anyPass2Success = false;

          for (let vb = 0; vb < verifyPayload.length; vb += vBatchSize) {
            const subPayload = verifyPayload.slice(vb, vb + vBatchSize);
            const vStart = performance.now();
            try {
              const vRes = await fetch('/api/ai/verify-detections', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  candidates: subPayload,
                  vehicleBodyType: vehicle.bodyType,
                  plate: vehicle.plate,
                  useCarbonHighThinking: useCarbon,
                }),
              });
              const vData = await vRes.json();
              const vLatencyMs = Math.round(performance.now() - vStart);

              if (vRes.ok && Array.isArray(vData.verdicts)) {
                anyPass2Success = true;
                inferenceCalls.push({
                  id: makeId('inf-v2'),
                  endpoint: '/api/ai/verify-detections',
                  model: vData.modelUsed || modelLabel,
                  latencyMs: vData.latencyMs ?? vLatencyMs,
                  status: 'ok',
                  frameCount: subPayload.length,
                  timestamp: new Date().toISOString(),
                });
                for (const v of vData.verdicts) {
                  if (v && typeof v.candidateId === 'string') {
                    verdictMap.set(v.candidateId, v);
                  }
                }
              } else {
                inferenceCalls.push({
                  id: makeId('inf-v2'),
                  endpoint: '/api/ai/verify-detections',
                  model: modelLabel,
                  latencyMs: vLatencyMs,
                  status: 'error',
                  frameCount: subPayload.length,
                  errorMessage: vData?.error || `HTTP ${vRes.status}`,
                  timestamp: new Date().toISOString(),
                });
              }
            } catch (err) {
              inferenceCalls.push({
                id: makeId('inf-v2'),
                endpoint: '/api/ai/verify-detections',
                model: modelLabel,
                latencyMs: Math.round(performance.now() - vStart),
                status: 'error',
                frameCount: subPayload.length,
                errorMessage: err instanceof Error ? err.message : 'Verificatiefout',
                timestamp: new Date().toISOString(),
              });
            }
          }

          if (anyPass2Success) {
            const validPartIds = new Set(ALL_VEHICLE_PARTS.map((p) => p.id));
            const validCategoryIds = new Set(DAMAGE_CATEGORIES.map((c) => c.id));
            const kept: DamageInstance[] = [];

            for (const inst of clustered.instances) {
              const verdict = verdictMap.get(inst.id);
              if (!verdict) {
                kept.push(inst);
                continue;
              }

              const vConf = Math.max(0, Math.min(1, Number(verdict.confidence) || inst.detectionScore));
              if (!verdict.verified || vConf < 0.54) {
                const rawReason = String(verdict.rejectReason || 'no_visible_damage');
                const mappedReason =
                  rawReason === 'reflection' || rawReason === 'shadow_or_lighting'
                    ? 'possible_reflection'
                    : rawReason === 'dirt_or_water'
                      ? 'water_droplet_or_soap_bubble'
                      : rawReason === 'factory_part_or_seam'
                        ? 'factory_seam_or_sensor'
                        : 'below_confidence_threshold';
                pass2RejectedEntries.push({
                  id: `v2rej-${inst.id}`,
                  frameId: inst.detailFrameId || inst.overviewFrameId || frames[0].id,
                  timestampSec: inst.timestampSec,
                  partId: inst.partId,
                  category: inst.category,
                  confidence: Number(vConf.toFixed(2)),
                  reason: mappedReason,
                  explanation: `[Close-up verificatie afgewezen: ${rawReason}] ${verdict.dutchExplanation}`,
                });
                continue;
              }

              const refinedPartId =
                verdict.partId && validPartIds.has(verdict.partId) ? verdict.partId : inst.partId;
              const refinedCategory =
                verdict.category && validCategoryIds.has(verdict.category)
                  ? verdict.category
                  : inst.category;
              const refinedCatDef = DAMAGE_CATEGORIES.find((c) => c.id === refinedCategory);
              const refinedPartDef = ALL_VEHICLE_PARTS.find((p) => p.id === refinedPartId);
              const refinedSize = (['klein', 'middelgroot', 'groot', 'onbekend'].includes(
                verdict.sizeClass || '',
              )
                ? verdict.sizeClass
                : inst.sizeClass) as DamageInstance['sizeClass'];

              kept.push({
                ...inst,
                partId: refinedPartId,
                partLabel: refinedPartDef?.label || inst.partLabel,
                side: refinedPartDef?.side || inst.side,
                category: refinedCategory,
                categoryLabel: refinedCatDef?.label || inst.categoryLabel,
                supportTier: refinedCatDef?.supportTier || inst.supportTier,
                sizeClass: refinedSize,
                detectionScore: Number(vConf.toFixed(2)),
                description: verdict.dutchExplanation?.trim() || inst.description,
              });
            }

            verifiedInstances = kept;
          }
        }
      }

      setAnalysisProgress({
        active: true,
        stepIndex: 4,
        stepLabel: 'Referentie vergelijken & dekking berekenen',
        detail: 'Dekking op 3D-voertuigmodel en slimme referentievergelijking...',
        percent: 88,
        error: null,
        inspectionId,
      });

      const verified = {
        instances: verifiedInstances,
        rejected: clustered.rejected,
        mergedCount: clustered.mergedCount,
      };

      const allRejected = [...verified.rejected, ...pass2RejectedEntries, ...localCvRejectedEntries];
      const isLocalOnlyMode = modelUsed === 'deuker-local-cv-1.0';

      const initialCoverage = buildCoverageReport({
        bodyType: vehicle.bodyType,
        frames,
        observedPartsByFrame,
        damages: verified.instances,
        requestedPartial: params.inspectionType === 'partial' || Boolean(params.isImage) || isLocalOnlyMode,
      });

      let finalDamages = verified.instances;
      let matchedKnownCount = 0;
      let newChangeCandidates = verified.instances.length;
      let failedComparisons: string[] = [];

      if (activeRef && params.inspectionType !== 'first_reference') {
        const comp = compareWithReference({
          currentDamages: verified.instances,
          referenceDamages: activeRef.knownDamages,
          referencePartFrames: activeRef.partFrames,
          currentCoverage: initialCoverage,
        });
        finalDamages = comp.comparedDamages;
        matchedKnownCount = comp.matchedKnownCount;
        newChangeCandidates = comp.newDamageCount + comp.worsenedCount;
        failedComparisons = comp.failedComparisons;
      }

      // Rebuild coverage with final comparison statuses so 3D colors show blue (known) vs red (new)
      const finalCoverage = buildCoverageReport({
        bodyType: vehicle.bodyType,
        frames,
        observedPartsByFrame,
        damages: finalDamages,
        requestedPartial: params.inspectionType === 'partial' || Boolean(params.isImage) || isLocalOnlyMode,
      });

      const finalStatus: Inspection['status'] =
        aiFallbackToLocalCv || finalDamages.length > 0 || finalCoverage.missingMandatoryParts.length > 0
          ? 'review_required'
          : 'completed';

      const summaryBase = generateTechnicalSummary({
        status: finalStatus,
        coverage: finalCoverage,
        damages: finalDamages,
        rejected: allRejected,
        failedComparisons,
      });
      const technicalSummary = isLocalOnlyMode
        ? `${aiFallbackToLocalCv ? `Opmerking: Externe AI was niet beschikbaar (${aiFailedReason}). Automatisch uitgevoerd met DEUKER Eigen CV-Engine (zonder AI).\n` : 'Uitgevoerd met DEUKER Eigen CV-Engine (100% lokaal, zonder externe AI).\n'}Onderdelen zijn in lokale CV-modus niet automatisch geclassificeerd; wijs onderdelen zo nodig handmatig toe.\n${summaryBase}`
        : summaryBase;

      const storageEst = await getStorageEstimateMb();
      const memInfo = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
      const processingTimeMs = Math.round(performance.now() - startedAt);

      const recognizedSides = Array.from(
        new Set(finalCoverage.parts.filter((p) => p.usableAngles > 0).map((p) => p.side)),
      );
      const recognizedParts = finalCoverage.parts.filter((p) => p.usableAngles > 0).map((p) => p.label);

      const debugSession: DebugSession = {
        id: makeId('dbg'),
        inspectionId,
        createdAt: new Date().toISOString(),
        camera: {
          activeCameraLabel: params.cameraTelemetry?.activeCameraLabel || (params.isImage ? 'Afbeelding-upload' : 'Video-upload'),
          resolution: params.cameraTelemetry?.resolution || `${videoWidth}x${videoHeight}`,
          actualFps: params.cameraTelemetry?.actualFps ?? 0,
          mimeType: params.cameraTelemetry?.mimeType || params.mediaBlob.type || 'onbekend',
          codecSupport: capabilities.codecSupport,
          torchSupported: params.cameraTelemetry?.torchSupported ?? false,
          focusMode: params.cameraTelemetry?.focusMode || 'onbekend',
          droppedFrames: params.cameraTelemetry?.droppedFrames ?? 0,
          deviceCapabilities: {
            webGpu: capabilities.webGpu,
            webCodecs: capabilities.webCodecs,
            wasm: capabilities.wasm,
            mediaRecorder: capabilities.mediaRecorder,
            deviceOrientation: capabilities.deviceOrientation,
            isIOS: capabilities.isIOS,
          },
        },
        ai: {
          activeModel: isLocalOnlyMode
            ? 'DEUKER Eigen CV-Engine (Zonder AI)'
            : activeModel?.name || modelUsed,
          modelVersion: modelUsed,
          backend: isLocalOnlyMode
            ? 'Client Canvas Computer Vision (Sobel + PCA + chroma + glare mask, 100% lokaal)'
            : 'Client Eigen CV + Next.js Server API + Google Gemini Interactions API',
          inferenceCalls,
          avgLatencyMs:
            inferenceCalls.length > 0
              ? Math.round(inferenceCalls.reduce((s, c) => s + c.latencyMs, 0) / inferenceCalls.length)
              : 0,
          analyzedFrames: frames.length,
          skippedFrames: skippedCount,
          detectionsBeforeFiltering: rawCandidates.length + localCvRejectedCount,
          detectionsAfterFiltering: finalDamages.length,
          rejectedDetections: allRejected,
        },
        imageQuality: imageQualitySummary,
        tracking: {
          recognizedSides,
          recognizedParts,
          missingMandatoryParts: finalCoverage.missingMandatoryParts,
          scanCoveragePercent: finalCoverage.overallPercent,
          isPartialScan: finalCoverage.isPartialScan,
        },
        reference: {
          vehicleMatched: true,
          previousInspectionFound: Boolean(activeRef),
          referenceVersion: activeRef?.version,
          matchedKnownCount,
          newChangeCandidates,
          failedComparisons,
        },
        system: {
          processingTimeMs,
          storageUsedMb: storageEst.usedMb,
          storageQuotaMb: storageEst.quotaMb,
          memoryUsedMb: memInfo?.usedJSHeapSize
            ? Number((memInfo.usedJSHeapSize / (1024 * 1024)).toFixed(1))
            : null,
          errors,
          recoveryAttempts: 0,
        },
        technicalSummary,
      };

      const now = new Date().toISOString();
      const inspection: Inspection = {
        id: inspectionId,
        organizationId: orgId,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        vehicleLabel: `${vehicle.make} ${vehicle.model}`,
        vehicleBodyType: vehicle.bodyType,
        inspectionType: params.inspectionType,
        status: finalStatus,
        inspectorName,
        modelVersion: modelUsed,
        referenceScanId: activeRef?.id,
        videoDurationSec: durationSec,
        videoMimeType: params.mediaBlob.type || undefined,
        hasLocalVideoBlob: true,
        frames,
        coverage: finalCoverage,
        damages: finalDamages,
        rejectedDetections: allRejected,
        debugSession,
        failureReason: undefined,
        createdAt: now,
        updatedAt: now,
      };

      setWorkspace((prev) => ({
        ...prev,
        inspections: [inspection, ...prev.inspections],
      }));

      // Sync lightweight inspection metadata to Firestore if logged in & verified
      const s = sessionRef.current;
      if (s && s.mode === 'firebase' && s.emailVerified) {
        void setDoc(
          doc(db, 'inspections', inspection.id),
          {
            organizationId: s.organizationId,
            vehicleId: inspection.vehicleId,
            vehiclePlate: inspection.vehiclePlate.slice(0, 20),
            inspectionType: inspection.inspectionType,
            status: inspection.status,
            inspectorUid: s.uid,
            inspectorName: inspectorName.slice(0, 120),
            coveragePercent: finalCoverage.overallPercent,
            isPartialScan: finalCoverage.isPartialScan,
            damageCount: finalDamages.length,
            modelVersion: modelUsed.slice(0, 120),
            technicalSummary: technicalSummary.slice(0, 4000),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ).catch(() => {
          // non-blocking metadata sync
        });
      }

      appendAudit(
        'INSPECTION_COMPLETED',
        'inspection',
        inspection.id,
        `${vehicle.plate} (${params.inspectionType}) · Dekking ${finalCoverage.overallPercent}% · ${finalDamages.length} melding(en)`,
      );

      setSelectedVehicleId(vehicle.id);
      setSelectedInspectionId(inspection.id);

      setAnalysisProgress({
        active: false,
        stepIndex: 5,
        stepLabel: aiFallbackToLocalCv
          ? 'Voltooid via Eigen CV-fallback'
          : 'Bewijs & rapport gereed',
        detail: aiFallbackToLocalCv
          ? `Voltooid met Eigen CV-engine in ${(processingTimeMs / 1000).toFixed(1)}s (AI-verificatie niet beschikbaar).`
          : `Voltooid in ${(processingTimeMs / 1000).toFixed(1)}s`,
        percent: 100,
        error: null,
        inspectionId: inspection.id,
      });

      if (params.navigateToResults !== false) {
        setScreen('results');
      }

      return inspection;
    },
    [appendAudit],
  );

  const confirmReferenceScan = useCallback(
    (inspectionId: string): ReferenceScan | null => {
      const insp = workspaceRef.current.inspections.find((i) => i.id === inspectionId);
      if (!insp) return null;

      const existingRefs = workspaceRef.current.referenceScans.filter(
        (r) => r.vehicleId === insp.vehicleId,
      );
      const nextVersion =
        existingRefs.length > 0 ? Math.max(...existingRefs.map((r) => r.version)) + 1 : 1;

      const partFrames: Record<string, string> = {};
      for (const p of insp.coverage.parts) {
        if (p.evidenceFrameIds.length > 0) {
          const frame = insp.frames.find((f) => f.id === p.evidenceFrameIds[0]);
          if (frame?.dataUrl) {
            partFrames[p.partId] = frame.dataUrl;
          }
        }
      }

      const confirmedDamages = insp.damages
        .filter(
          (d) =>
            d.reviewStatus !== 'rejected_no_damage' &&
            d.reviewStatus !== 'reflection' &&
            d.reviewStatus !== 'dirt',
        )
        .map((d) => ({ ...d, comparisonStatus: 'KNOWN_DAMAGE' as ComparisonStatus }));

      const refScan: ReferenceScan = {
        id: makeId('ref'),
        vehicleId: insp.vehicleId,
        inspectionId: insp.id,
        version: nextVersion,
        active: true,
        confirmedBy: sessionRef.current?.displayName || 'Inspecteur',
        confirmedAt: new Date().toISOString(),
        partFrames,
        knownDamages: confirmedDamages,
        coveragePercent: insp.coverage.overallPercent,
        modelVersion: insp.modelVersion,
      };

      setWorkspace((prev) => ({
        ...prev,
        referenceScans: [
          refScan,
          ...prev.referenceScans.map((r) =>
            r.vehicleId === insp.vehicleId ? { ...r, active: false } : r,
          ),
        ],
        vehicles: prev.vehicles.map((v) =>
          v.id === insp.vehicleId
            ? {
                ...v,
                activeReferenceId: refScan.id,
                activeReferenceVersion: refScan.version,
                updatedAt: new Date().toISOString(),
              }
            : v,
        ),
        inspections: prev.inspections.map((i) =>
          i.id === inspectionId ? { ...i, status: 'completed', updatedAt: new Date().toISOString() } : i,
        ),
      }));

      appendAudit(
        'REFERENCE_CONFIRMED',
        'reference_scan',
        refScan.id,
        `Referentie v${refScan.version} geactiveerd voor ${insp.vehiclePlate} (${confirmedDamages.length} bekende schades)`,
      );
      showToast(`Referentiescan v${refScan.version} opgeslagen voor ${insp.vehiclePlate}.`);
      return refScan;
    },
    [appendAudit, showToast],
  );

  const updateDamageReview = useCallback<DeukerContextValue['updateDamageReview']>(
    (inspectionId, damageId, updates) => {
      const reviewer = sessionRef.current?.displayName || 'Inspecteur';
      const now = new Date().toISOString();

      setWorkspace((prev) => ({
        ...prev,
        inspections: prev.inspections.map((insp) => {
          if (insp.id !== inspectionId) return insp;
          const updatedDamages = insp.damages.map((d) => {
            if (d.id !== damageId) return d;
            const nextPartId = updates.partId ?? d.partId;
            const nextCat = updates.category ?? d.category;
            const catDef = getCategoryDefinition(nextCat);
            const nextPartDef = ALL_VEHICLE_PARTS.find((p) => p.id === nextPartId);

            return {
              ...d,
              reviewStatus: updates.reviewStatus ?? d.reviewStatus,
              partId: nextPartId,
              partLabel: getPartLabel(nextPartId),
              side: nextPartDef?.side ?? d.side,
              category: nextCat,
              categoryLabel: catDef.label,
              supportTier: catDef.supportTier,
              bbox: updates.bbox ?? d.bbox,
              comparisonStatus: updates.comparisonStatus ?? d.comparisonStatus,
              humanCorrection: {
                reviewerName: reviewer,
                reviewedAt: now,
                originalCategory: d.humanCorrection?.originalCategory ?? d.category,
                originalPartId: d.humanCorrection?.originalPartId ?? d.partId,
                notes: updates.notes ?? d.humanCorrection?.notes,
              },
            };
          });

          // Automatically collect hard-negative record when user marks reflection/dirt/rejected
          const target = updatedDamages.find((d) => d.id === damageId);
          return {
            ...insp,
            damages: updatedDamages,
            updatedAt: now,
            status:
              updatedDamages.every((d) => d.reviewStatus !== 'pending') && insp.status !== 'failed'
                ? 'completed'
                : insp.status,
            coverage: {
              ...insp.coverage,
              parts: insp.coverage.parts.map((p) => {
                if (!target || p.partId !== target.partId) return p;
                const activeOnPart = updatedDamages.filter(
                  (d) =>
                    d.partId === p.partId &&
                    d.reviewStatus !== 'rejected_no_damage' &&
                    d.reviewStatus !== 'reflection' &&
                    d.reviewStatus !== 'dirt',
                );
                if (activeOnPart.length === 0) {
                  return {
                    ...p,
                    state: p.meetsHardMinimums
                      ? 'sufficient'
                      : p.usableAngles > 0
                        ? 'partial'
                        : 'uninspected',
                  };
                }
                const hasNew = activeOnPart.some((d) => d.comparisonStatus !== 'KNOWN_DAMAGE');
                return { ...p, state: hasNew ? 'possible_damage' : 'known_damage' };
              }),
            },
          };
        }),
      }));

      appendAudit(
        'DAMAGE_REVIEWED',
        'damage',
        damageId,
        `Status: ${updates.reviewStatus ?? 'bijgewerkt'}${updates.notes ? ` · ${updates.notes}` : ''}`,
      );
      showToast('Schadebeoordeling opgeslagen.');
    },
    [appendAudit, showToast],
  );

  const addManualDamage = useCallback<DeukerContextValue['addManualDamage']>(
    (inspectionId, input) => {
      const insp = workspaceRef.current.inspections.find((i) => i.id === inspectionId);
      if (!insp) return;
      const partDef = ALL_VEHICLE_PARTS.find((p) => p.id === input.partId);
      const catDef = getCategoryDefinition(input.category);
      const now = new Date().toISOString();

      const newDamage: DamageInstance = {
        id: makeId('dmg-man'),
        vehicleId: insp.vehicleId,
        inspectionId: insp.id,
        partId: input.partId,
        partLabel: getPartLabel(input.partId),
        side: partDef?.side ?? 'front',
        category: input.category,
        categoryLabel: catDef.label,
        supportTier: catDef.supportTier,
        bbox: input.bbox,
        relativePosition: `x:${Math.round((input.bbox.x + input.bbox.width / 2) * 100)}% y:${Math.round((input.bbox.y + input.bbox.height / 2) * 100)}%`,
        detectionScore: 1,
        calibratedConfidence: null,
        imageQuality: 1,
        timestampSec: input.timestampSec,
        overviewFrameId: input.frameId,
        detailFrameId: input.frameId,
        comparisonStatus: 'NEW_DAMAGE',
        comparisonExplanation: 'Handmatig toegevoegd door inspecteur.',
        reviewStatus: 'manual_added',
        sizeClass: input.sizeClass,
        sizeConfidenceNote: 'Handmatig ingevoerde grootteklasse.',
        mergedCandidateCount: 1,
        temporalFrameCount: 1,
        modelVersion: 'handmatig',
        description: input.description.trim() || 'Handmatig geregistreerde schade.',
        humanCorrection: {
          reviewerName: sessionRef.current?.displayName || 'Inspecteur',
          reviewedAt: now,
          notes: 'Handmatig toegevoegd',
        },
        createdAt: now,
      };

      setWorkspace((prev) => ({
        ...prev,
        inspections: prev.inspections.map((i) =>
          i.id === inspectionId
            ? {
                ...i,
                damages: [newDamage, ...i.damages],
                coverage: {
                  ...i.coverage,
                  parts: i.coverage.parts.map((p) =>
                    p.partId === newDamage.partId ? { ...p, state: 'possible_damage' } : p,
                  ),
                },
                updatedAt: now,
              }
            : i,
        ),
      }));

      appendAudit('MANUAL_DAMAGE_ADDED', 'damage', newDamage.id, `${newDamage.partLabel}: ${newDamage.categoryLabel}`);
      showToast('Handmatige schade toegevoegd.');
    },
    [appendAudit, showToast],
  );

  const addRepairLog = useCallback<DeukerContextValue['addRepairLog']>(
    (entry) => {
      const rec: RepairLogEntry = {
        ...entry,
        id: makeId('rep'),
        recordedBy: sessionRef.current?.displayName || 'Inspecteur',
      };
      setWorkspace((prev) => ({
        ...prev,
        repairLogs: [rec, ...prev.repairLogs],
      }));
      appendAudit('REPAIR_LOGGED', 'vehicle', entry.vehicleId, `${entry.partLabel}: ${entry.description}`);
      showToast('Herstelregistratie opgeslagen.');
    },
    [appendAudit, showToast],
  );

  const addAnnotation = useCallback<DeukerContextValue['addAnnotation']>(
    (ann) => {
      const rec: TrainingAnnotation = {
        ...ann,
        id: makeId('ann'),
        createdBy: sessionRef.current?.displayName || 'Inspecteur',
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({
        ...prev,
        annotations: [rec, ...prev.annotations],
      }));
      appendAudit(
        ann.isHardNegative ? 'HARD_NEGATIVE_ADDED' : 'ANNOTATION_ADDED',
        'annotation',
        rec.id,
        `${getPartLabel(ann.partId)} · ${ann.category}`,
      );
      showToast('Annotatie opgeslagen voor trainingsdataset.');
    },
    [appendAudit, showToast],
  );

  const deleteAnnotation = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      annotations: prev.annotations.filter((a) => a.id !== id),
    }));
  }, []);

  const saveTestRun = useCallback(
    (run: TestRunRecord) => {
      setWorkspace((prev) => ({
        ...prev,
        testRuns: [run, ...prev.testRuns],
      }));
      appendAudit('TESTLAB_RUN_SAVED', 'test_run', run.id, `${run.testCaseId} (${run.scannerName})`);
      showToast(`Testresultaat voor ${run.testCaseId} opgeslagen.`);
    },
    [appendAudit, showToast],
  );

  const deleteTestRun = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      testRuns: prev.testRuns.filter((r) => r.id !== id),
    }));
  }, []);

  const setActiveModel = useCallback(
    (modelId: string) => {
      setWorkspace((prev) => ({
        ...prev,
        models: prev.models.map((m) => ({ ...m, active: m.id === modelId })),
        settings: { ...prev.settings, activeModelId: modelId },
      }));
      appendAudit('MODEL_SWITCHED', 'model', modelId, `Actief model gewijzigd naar ${modelId}`);
      showToast('Actieve modelversie bijgewerkt.');
    },
    [appendAudit, showToast],
  );

  const updateSettings = useCallback(
    (patch: Partial<OrganizationSettings>) => {
      setWorkspace((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
      appendAudit('SETTINGS_UPDATED', 'settings', 'org', Object.keys(patch).join(', '));
    },
    [appendAudit],
  );

  const purgeExpiredData = useCallback(async () => {
    const days = workspaceRef.current.settings.retentionDays;
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    const expired = workspaceRef.current.inspections.filter(
      (i) => new Date(i.createdAt).getTime() < cutoffMs,
    );
    for (const insp of expired) {
      await deleteVideoBlob(insp.id);
    }
    if (expired.length > 0) {
      const expiredIds = new Set(expired.map((e) => e.id));
      setWorkspace((prev) => ({
        ...prev,
        inspections: prev.inspections.filter((i) => !expiredIds.has(i.id)),
      }));
      appendAudit('RETENTION_PURGE', 'system', 'retention', `${expired.length} verlopen inspectie(s) verwijderd.`);
    }
    showToast(`${expired.length} verlopen inspectie(s) opgeschoond.`);
    return { removedInspections: expired.length };
  }, [appendAudit, showToast]);

  const discardRecoveryDraft = useCallback(async () => {
    await clearRecordingRecovery();
    setRecoveryDraft(null);
    showToast('Tijdelijk opnameconcept verwijderd.');
  }, [showToast]);

  const recoverDraftAndAnalyze = useCallback(async () => {
    if (!recoveryDraft) return;
    setScreen('analyze');
    try {
      await runInspectionPipeline({
        vehicleId: recoveryDraft.vehicleId,
        inspectionType: (recoveryDraft.inspectionType as InspectionType) || 'interim',
        mediaBlob: recoveryDraft.blob,
        cameraTelemetry: {
          activeCameraLabel: 'Herstelde opname uit IndexedDB',
          mimeType: recoveryDraft.mimeType,
        },
      });
    } catch {
      // handled in analysisProgress
    }
  }, [recoveryDraft, runInspectionPipeline]);

  const value = useMemo<DeukerContextValue>(
    () => ({
      screen,
      navigate,
      session,
      authReady,
      authError,
      firestoreStatus,
      workspace,
      workspaceLoaded,
      recoveryDraft,
      selectedVehicleId,
      setSelectedVehicleId,
      selectedInspectionId,
      setSelectedInspectionId,
      selectedDamageId,
      setSelectedDamageId,
      pendingScan,
      setPendingScan,
      analysisProgress,
      resetAnalysisError,
      loginWithGoogle,
      enterLocalWorkspace,
      logout,
      upsertVehicle,
      runInspectionPipeline,
      confirmReferenceScan,
      updateDamageReview,
      addManualDamage,
      addRepairLog,
      addAnnotation,
      deleteAnnotation,
      saveTestRun,
      deleteTestRun,
      setActiveModel,
      updateSettings,
      purgeExpiredData,
      discardRecoveryDraft,
      recoverDraftAndAnalyze,
      logAudit: appendAudit,
      toastMessage,
      showToast,
    }),
    [
      screen,
      navigate,
      session,
      authReady,
      authError,
      firestoreStatus,
      workspace,
      workspaceLoaded,
      recoveryDraft,
      selectedVehicleId,
      selectedInspectionId,
      selectedDamageId,
      pendingScan,
      analysisProgress,
      resetAnalysisError,
      loginWithGoogle,
      enterLocalWorkspace,
      logout,
      upsertVehicle,
      runInspectionPipeline,
      confirmReferenceScan,
      updateDamageReview,
      addManualDamage,
      addRepairLog,
      addAnnotation,
      deleteAnnotation,
      saveTestRun,
      deleteTestRun,
      setActiveModel,
      updateSettings,
      purgeExpiredData,
      discardRecoveryDraft,
      recoverDraftAndAnalyze,
      appendAudit,
      toastMessage,
      showToast,
    ],
  );

  return <DeukerContext.Provider value={value}>{children}</DeukerContext.Provider>;
}

export function useDeuker(): DeukerContextValue {
  const ctx = useContext(DeukerContext);
  if (!ctx) throw new Error('useDeuker must be used inside DeukerProvider');
  return ctx;
}
