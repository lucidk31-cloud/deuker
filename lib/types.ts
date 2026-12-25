export type VehicleBodyType =
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'stationwagen'
  | 'coupe'
  | 'cabriolet'
  | 'bestelbus'
  | 'personenbus'
  | 'ev';

export type VehicleSide = 'front' | 'left' | 'right' | 'rear' | 'top' | 'wheels';

export type InspectionType =
  | 'first_reference'
  | 'checkout'
  | 'checkin'
  | 'interim'
  | 'partial'
  | 'video_analysis';

export type InspectionStatus =
  | 'recording'
  | 'analyzing'
  | 'review_required'
  | 'completed'
  | 'failed';

export type ComparisonStatus =
  | 'NEW_DAMAGE'
  | 'KNOWN_DAMAGE'
  | 'POSSIBLY_WORSENED'
  | 'POSSIBLY_REPAIRED'
  | 'UNCERTAIN_CHANGE'
  | 'UNEXPECTED_VISUAL_CHANGE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'NO_VISIBLE_CHANGE'
  | 'UNINSPECTED';

export type ReviewStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected_no_damage'
  | 'known_existing'
  | 'wrong_part'
  | 'wrong_category'
  | 'reflection'
  | 'dirt'
  | 'insufficient_visibility'
  | 'manual_added';

export type DamageSizeClass = 'klein' | 'middelgroot' | 'groot' | 'onbekend';

export type UserRole = 'admin' | 'manager' | 'inspector' | 'viewer';

export type ModelLifecycleStage =
  | 'research'
  | 'experimental'
  | 'candidate'
  | 'validated'
  | 'production';

export type PartCoverageState =
  | 'uninspected'   // Grijs
  | 'partial'       // Oranje
  | 'sufficient'    // Groen
  | 'possible_damage' // Rood
  | 'known_damage'; // Blauw

export interface VehiclePartDefinition {
  id: string;
  label: string;
  side: VehicleSide;
  mandatoryInFullScan: boolean;
  limitedInStandardWalkaround?: boolean;
  bodyTypes?: VehicleBodyType[];
  excludedBodyTypes?: VehicleBodyType[];
  meshKey: string;
}

export interface DamageCategoryDefinition {
  id: string;
  label: string;
  group: 'carrosserie' | 'glas_verlichting' | 'velgen' | 'banden' | 'overig';
  supportTier: 'supported' | 'experimental';
  safetyDisclaimer?: string;
}

export interface BoundingBox {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface FrameQualityMetrics {
  sharpness: number; // 0..1
  exposure: number; // 0..1 (1 = optimal)
  meanBrightness: number; // 0..255
  motionBlur: number; // 0..1 (higher = more blur)
  reflectionScore: number; // 0..1 (higher = stronger specular reflection)
  occlusionScore: number; // 0..1 (higher = more occluded)
  effectiveResolution: number; // 0..1
  sceneDelta: number; // 0..1 inter-frame change
  compositeScore: number; // 0..1
  coachingHints: string[];
}

export interface ExtractedFrame {
  id: string;
  timestampSec: number;
  width: number;
  height: number;
  dataUrl: string;
  thumbnailUrl?: string;
  quality: FrameQualityMetrics;
  selectionReason:
    | 'initial'
    | 'perspective_change'
    | 'quality_peak'
    | 'new_part'
    | 'damage_candidate'
    | 'manual';
  detectedSide?: VehicleSide | 'unknown';
  detectedParts?: string[];
}

export interface PartCoverageRecord {
  partId: string;
  label: string;
  side: VehicleSide;
  mandatory: boolean;
  limitedInStandardWalkaround?: boolean;
  visibility: number; // 0..1
  sharpness: number; // 0..1
  effectiveResolution: number; // 0..1
  exposure: number; // 0..1
  viewingAngle: number; // 0..1
  occlusion: number; // 0..1 (1 = no occlusion)
  multiViewEvidence: number; // 0..1
  usableAngles: number;
  evidenceFrameIds: string[];
  weightedScore: number; // 0..100
  meetsHardMinimums: boolean;
  missingReason?: string;
  state: PartCoverageState;
}

export interface CoverageReport {
  overallPercent: number;
  mandatoryTotal: number;
  mandatorySufficient: number;
  isPartialScan: boolean;
  partialScanReason?: string;
  missingMandatoryParts: string[];
  limitedVisibilityParts: string[];
  parts: PartCoverageRecord[];
}

export interface RawDetectionCandidate {
  id: string;
  frameId: string;
  timestampSec: number;
  partId: string;
  side: VehicleSide;
  category: string;
  bbox: BoundingBox;
  confidence: number;
  description: string;
  isTireOrRimNoiseSuspect?: boolean;
  reflectionRisk?: number;
  sizeClass: DamageSizeClass;
  sizeConfidence: 'laag' | 'gemiddeld' | 'hoog' | 'geen_fysieke_schaal';
}

export interface RejectedDetection {
  id: string;
  frameId: string;
  timestampSec: number;
  partId: string;
  category: string;
  confidence: number;
  reason:
    | 'possible_reflection'
    | 'tire_lettering_or_tread_pattern'
    | 'factory_seam_or_sensor'
    | 'motion_blur_too_high'
    | 'water_droplet_or_soap_bubble'
    | 'merged_duplicate'
    | 'below_confidence_threshold';
  explanation: string;
}

export interface DamageInstance {
  id: string;
  vehicleId: string;
  inspectionId: string;
  partId: string;
  partLabel: string;
  side: VehicleSide;
  category: string;
  categoryLabel: string;
  supportTier: 'supported' | 'experimental';
  bbox: BoundingBox;
  relativePosition: string;
  detectionScore: number;
  calibratedConfidence: number | null;
  imageQuality: number;
  timestampSec: number;
  overviewFrameId?: string;
  detailFrameId?: string;
  alternateFrameId?: string;
  referenceFrameUrl?: string;
  referenceDamageId?: string;
  comparisonStatus: ComparisonStatus;
  comparisonExplanation: string;
  reviewStatus: ReviewStatus;
  sizeClass: DamageSizeClass;
  sizeConfidenceNote: string;
  mergedCandidateCount: number;
  temporalFrameCount: number;
  modelVersion: string;
  description: string;
  humanCorrection?: {
    reviewerName: string;
    reviewedAt: string;
    originalCategory?: string;
    originalPartId?: string;
    notes?: string;
  };
  createdAt: string;
}

export interface ReferenceScan {
  id: string;
  vehicleId: string;
  inspectionId: string;
  version: number;
  active: boolean;
  confirmedBy: string;
  confirmedAt: string;
  partFrames: Record<string, string>; // partId -> frame dataUrl (stored in IndexedDB)
  knownDamages: DamageInstance[];
  coveragePercent: number;
  modelVersion: string;
}

export interface Vehicle {
  id: string; // independent internal ID
  organizationId: string;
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
  activeReferenceId?: string;
  activeReferenceVersion?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InferenceCallLog {
  id: string;
  endpoint: string;
  model: string;
  latencyMs: number;
  status: 'ok' | 'error';
  frameCount: number;
  errorMessage?: string;
  timestamp: string;
}

export interface DebugSession {
  id: string;
  inspectionId: string;
  createdAt: string;
  camera: {
    activeCameraLabel: string;
    resolution: string;
    actualFps: number;
    mimeType: string;
    codecSupport: Record<string, boolean>;
    torchSupported: boolean;
    focusMode: string;
    droppedFrames: number;
    deviceCapabilities: {
      webGpu: boolean;
      webCodecs: boolean;
      wasm: boolean;
      mediaRecorder: boolean;
      deviceOrientation: boolean;
      isIOS: boolean;
    };
  };
  ai: {
    activeModel: string;
    modelVersion: string;
    backend: string;
    inferenceCalls: InferenceCallLog[];
    avgLatencyMs: number;
    analyzedFrames: number;
    skippedFrames: number;
    detectionsBeforeFiltering: number;
    detectionsAfterFiltering: number;
    rejectedDetections: RejectedDetection[];
  };
  imageQuality: {
    avgSharpness: number;
    avgExposure: number;
    avgMotionBlur: number;
    avgReflection: number;
    avgOcclusion: number;
    avgEffectiveResolution: number;
  };
  tracking: {
    recognizedSides: VehicleSide[];
    recognizedParts: string[];
    missingMandatoryParts: string[];
    scanCoveragePercent: number;
    isPartialScan: boolean;
  };
  reference: {
    vehicleMatched: boolean;
    previousInspectionFound: boolean;
    referenceVersion?: number;
    matchedKnownCount: number;
    newChangeCandidates: number;
    failedComparisons: string[];
  };
  system: {
    processingTimeMs: number;
    storageUsedMb: number | null;
    storageQuotaMb: number | null;
    memoryUsedMb: number | null;
    errors: string[];
    recoveryAttempts: number;
  };
  technicalSummary: string;
}

export interface Inspection {
  id: string;
  organizationId: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleLabel: string;
  vehicleBodyType: VehicleBodyType;
  inspectionType: InspectionType;
  status: InspectionStatus;
  inspectorName: string;
  modelVersion: string;
  referenceScanId?: string;
  videoDurationSec: number;
  videoMimeType?: string;
  hasLocalVideoBlob: boolean;
  frames: ExtractedFrame[];
  coverage: CoverageReport;
  damages: DamageInstance[];
  rejectedDetections: RejectedDetection[];
  debugSession: DebugSession;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RepairLogEntry {
  id: string;
  vehicleId: string;
  damageId?: string;
  partLabel: string;
  description: string;
  repairedAt: string;
  recordedBy: string;
}

export interface GroundTruthBox {
  id: string;
  partId: string;
  category: string;
  bbox: BoundingBox;
  isKnownExisting?: boolean;
}

export interface TestCaseDefinition {
  id: string;
  code: string;
  title: string;
  description: string;
  focusArea: string;
  requiresReferencePair: boolean;
}

export interface ExternalScannerResult {
  scannerName: string; // e.g., "DENTRA"
  modelVersion: string;
  testCaseId: string;
  processingTimeMs: number;
  detectionTimeMs?: number;
  coveragePercent: number;
  retakesRequired?: number;
  humanReviewsRequired?: number;
  detections: Array<{
    id: string;
    partId: string;
    category: string;
    bbox: BoundingBox;
    confidence: number;
    comparisonStatus?: ComparisonStatus;
  }>;
}

export interface ComputedBenchmarkMetrics {
  groundTruthCount: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  duplicateDetections: number;
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
  meanIoU: number | null;
  map50: number | null;
  knownDamageMatched: number;
  knownMisclassifiedAsNew: number;
  calibrationError: number | null;
  note: string;
}

export interface TestRunRecord {
  id: string;
  testCaseId: string;
  scannerName: string;
  modelVersion: string;
  executedAt: string;
  processingTimeMs: number;
  coveragePercent: number;
  retakesRequired: number;
  humanReviewsRequired: number;
  detectionsCount: number;
  groundTruth: GroundTruthBox[];
  detections: ExternalScannerResult['detections'];
  metrics: ComputedBenchmarkMetrics | null;
  inspectionId?: string;
}

export interface ModelRegistryEntry {
  id: string;
  name: string;
  provider: string;
  version: string;
  stage: ModelLifecycleStage;
  active: boolean;
  requiresPaidKey: boolean;
  capabilities: string[];
  notes: string;
}

export interface TrainingAnnotation {
  id: string;
  inspectionId: string;
  frameId: string;
  frameDataUrl?: string;
  partId: string;
  category: string;
  bbox: BoundingBox;
  isHardNegative: boolean;
  hardNegativeReason?: string;
  consentGranted: boolean;
  createdBy: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface OrganizationSettings {
  organizationName: string;
  country: string;
  retentionDays: number;
  allowExternalAi: boolean;
  blurFacesAndPlatesOnExport: boolean;
  trainingConsentEnabled: boolean;
  activeModelId: string;
  developerMode: boolean;
}
