import {
  BoundingBox,
  ComparisonStatus,
  ComputedBenchmarkMetrics,
  CoverageReport,
  DamageInstance,
  ExtractedFrame,
  GroundTruthBox,
  PartCoverageRecord,
  PartCoverageState,
  RawDetectionCandidate,
  RejectedDetection,
  VehicleBodyType,
} from '../types';
import { getCategoryDefinition, getPartLabel, getPartsForBodyType } from '../vehicle-catalog';

// Weighted formula from Section 06:
// Visibility 25% | Sharpness 20% | Effective Resolution 15% | Exposure 10% | Viewing Angle 10% | Occlusion 10% | Multi-view 10%
export const COVERAGE_WEIGHTS = {
  visibility: 0.25,
  sharpness: 0.20,
  effectiveResolution: 0.15,
  exposure: 0.10,
  viewingAngle: 0.10,
  occlusion: 0.10,
  multiViewEvidence: 0.10,
} as const;

// Hard minimums so a high average can never mask an uninspected, blurry, or single-glimpse part
export const PART_HARD_MINIMUMS = {
  visibility: 0.45,
  sharpness: 0.30,
  effectiveResolution: 0.35,
  exposure: 0.25,
  occlusion: 0.40,
  minWeightedScore: 60,
  minEvidenceFrames: 1,
} as const;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function computePartWeightedScore(metrics: {
  visibility: number;
  sharpness: number;
  effectiveResolution: number;
  exposure: number;
  viewingAngle: number;
  occlusion: number;
  multiViewEvidence: number;
}): number {
  const score =
    clamp01(metrics.visibility) * COVERAGE_WEIGHTS.visibility +
    clamp01(metrics.sharpness) * COVERAGE_WEIGHTS.sharpness +
    clamp01(metrics.effectiveResolution) * COVERAGE_WEIGHTS.effectiveResolution +
    clamp01(metrics.exposure) * COVERAGE_WEIGHTS.exposure +
    clamp01(metrics.viewingAngle) * COVERAGE_WEIGHTS.viewingAngle +
    clamp01(metrics.occlusion) * COVERAGE_WEIGHTS.occlusion +
    clamp01(metrics.multiViewEvidence) * COVERAGE_WEIGHTS.multiViewEvidence;
  return Math.round(score * 100);
}

export function evaluatePartHardMinimums(record: {
  visibility: number;
  sharpness: number;
  effectiveResolution: number;
  exposure: number;
  occlusion: number;
  weightedScore: number;
  evidenceFrameCount: number;
}): { ok: boolean; reason?: string } {
  if (record.evidenceFrameCount < PART_HARD_MINIMUMS.minEvidenceFrames || record.visibility <= 0.05) {
    return { ok: false, reason: 'Niet zichtbaar in bruikbare frames' };
  }
  if (record.visibility < PART_HARD_MINIMUMS.visibility) {
    return { ok: false, reason: 'Onvoldoende zichtbaarheid in beeld' };
  }
  if (record.sharpness < PART_HARD_MINIMUMS.sharpness) {
    return { ok: false, reason: 'Te onscherp voor betrouwbare controle' };
  }
  if (record.effectiveResolution < PART_HARD_MINIMUMS.effectiveResolution) {
    return { ok: false, reason: 'Te ver weg (effectieve resolutie te laag)' };
  }
  if (record.exposure < PART_HARD_MINIMUMS.exposure) {
    return { ok: false, reason: 'Slechte belichting (onder- of overbelicht)' };
  }
  if (record.occlusion < PART_HARD_MINIMUMS.occlusion) {
    return { ok: false, reason: 'Gedeeltelijk geblokkeerd of te veel reflectie' };
  }
  if (record.weightedScore < PART_HARD_MINIMUMS.minWeightedScore) {
    return { ok: false, reason: 'Totale opnamekwaliteit onder minimumnorm (60%)' };
  }
  return { ok: true };
}

export function buildCoverageReport(params: {
  bodyType: VehicleBodyType;
  frames: ExtractedFrame[];
  observedPartsByFrame: Record<string, { partId: string; visibility: number; viewingAngle: number }[]>;
  damages: DamageInstance[];
  requestedPartial?: boolean;
}): CoverageReport {
  const partDefs = getPartsForBodyType(params.bodyType);
  const frameById = new Map(params.frames.map((f) => [f.id, f]));

  const parts: PartCoverageRecord[] = partDefs.map((def) => {
    const matchingObs: Array<{ frame: ExtractedFrame; visibility: number; viewingAngle: number }> = [];
    for (const [frameId, obsList] of Object.entries(params.observedPartsByFrame)) {
      const frame = frameById.get(frameId);
      if (!frame) continue;
      for (const obs of obsList) {
        if (obs.partId === def.id) {
          matchingObs.push({
            frame,
            visibility: clamp01(obs.visibility),
            viewingAngle: clamp01(obs.viewingAngle),
          });
        }
      }
    }

    const evidenceFrameIds = matchingObs.map((m) => m.frame.id);
    const count = matchingObs.length;

    const visibility = count > 0 ? Math.max(...matchingObs.map((m) => m.visibility)) : 0;
    const sharpness = count > 0 ? Math.max(...matchingObs.map((m) => m.frame.quality.sharpness)) : 0;
    const effectiveResolution =
      count > 0 ? Math.max(...matchingObs.map((m) => m.frame.quality.effectiveResolution)) : 0;
    const exposure =
      count > 0
        ? matchingObs.reduce((acc, m) => acc + m.frame.quality.exposure, 0) / count
        : 0;
    const viewingAngle = count > 0 ? Math.max(...matchingObs.map((m) => m.viewingAngle)) : 0;
    const occlusion =
      count > 0
        ? Math.max(
            ...matchingObs.map(
              (m) => clamp01(1 - Math.max(m.frame.quality.occlusionScore, m.frame.quality.reflectionScore * 0.7)),
            ),
          )
        : 0;
    const usableAngles = count;
    const multiViewEvidence = clamp01(usableAngles / 3);

    const weightedScore =
      count > 0
        ? computePartWeightedScore({
            visibility,
            sharpness,
            effectiveResolution,
            exposure,
            viewingAngle,
            occlusion,
            multiViewEvidence,
          })
        : 0;

    const hardGate = evaluatePartHardMinimums({
      visibility,
      sharpness,
      effectiveResolution,
      exposure,
      occlusion,
      weightedScore,
      evidenceFrameCount: count,
    });

    const partDamages = params.damages.filter(
      (d) =>
        d.partId === def.id &&
        d.reviewStatus !== 'rejected_no_damage' &&
        d.reviewStatus !== 'reflection' &&
        d.reviewStatus !== 'dirt',
    );
    const hasNewOrPossible = partDamages.some(
      (d) =>
        d.comparisonStatus === 'NEW_DAMAGE' ||
        d.comparisonStatus === 'POSSIBLY_WORSENED' ||
        d.comparisonStatus === 'UNCERTAIN_CHANGE' ||
        d.comparisonStatus === 'UNEXPECTED_VISUAL_CHANGE',
    );
    const hasKnown = partDamages.some((d) => d.comparisonStatus === 'KNOWN_DAMAGE');

    let state: PartCoverageState = 'uninspected';
    if (hasNewOrPossible) {
      state = 'possible_damage';
    } else if (hasKnown) {
      state = 'known_damage';
    } else if (hardGate.ok) {
      state = 'sufficient';
    } else if (count > 0 && visibility > 0.05) {
      state = 'partial';
    } else {
      state = 'uninspected';
    }

    return {
      partId: def.id,
      label: def.label,
      side: def.side,
      mandatory: def.mandatoryInFullScan,
      limitedInStandardWalkaround: def.limitedInStandardWalkaround,
      visibility: Number(visibility.toFixed(2)),
      sharpness: Number(sharpness.toFixed(2)),
      effectiveResolution: Number(effectiveResolution.toFixed(2)),
      exposure: Number(exposure.toFixed(2)),
      viewingAngle: Number(viewingAngle.toFixed(2)),
      occlusion: Number(occlusion.toFixed(2)),
      multiViewEvidence: Number(multiViewEvidence.toFixed(2)),
      usableAngles,
      evidenceFrameIds,
      weightedScore,
      meetsHardMinimums: hardGate.ok,
      missingReason: hardGate.ok ? undefined : hardGate.reason,
      state,
    };
  });

  const mandatoryParts = parts.filter((p) => p.mandatory);
  const mandatorySufficient = mandatoryParts.filter((p) => p.meetsHardMinimums).length;
  const missingMandatoryParts = mandatoryParts
    .filter((p) => !p.meetsHardMinimums)
    .map((p) => p.label);
  const limitedVisibilityParts = parts
    .filter((p) => p.limitedInStandardWalkaround && !p.meetsHardMinimums)
    .map((p) => p.label);

  // Strict rule: 100% ONLY when every mandatory part meets hard minimums
  const overallPercent =
    mandatoryParts.length === 0
      ? 0
      : mandatorySufficient === mandatoryParts.length
        ? 100
        : Math.min(
            99,
            Math.round(
              (mandatoryParts.reduce((sum, p) => sum + (p.meetsHardMinimums ? 100 : Math.min(p.weightedScore, 55)), 0) /
                (mandatoryParts.length * 100)) *
                100,
            ),
          );

  const visibleSides = new Set(parts.filter((p) => p.usableAngles > 0).map((p) => p.side));
  const isPartialScan =
    Boolean(params.requestedPartial) ||
    visibleSides.size <= 1 ||
    mandatorySufficient < Math.ceil(mandatoryParts.length * 0.45);

  const partialScanReason = isPartialScan
    ? visibleSides.size <= 1
      ? 'Opname bevat slechts één voertuigzijde of close-up; geen volledige rondgang.'
      : `Slechts ${mandatorySufficient} van ${mandatoryParts.length} verplichte onderdelen voldoen aan de kwaliteitsnorm.`
    : undefined;

  return {
    overallPercent,
    mandatoryTotal: mandatoryParts.length,
    mandatorySufficient,
    isPartialScan,
    partialScanReason,
    missingMandatoryParts,
    limitedVisibilityParts,
    parts,
  };
}

// --- Dutch License Plate Normalization & Validation ---
const DUTCH_SIDECODE_REGEXES: Array<{ regex: RegExp; format: (s: string) => string }> = [
  // Sidecode 1: XX-99-99
  { regex: /^([A-Z]{2})(\d{2})(\d{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 2: 99-99-XX
  { regex: /^(\d{2})(\d{2})([A-Z]{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 3: 99-XX-99
  { regex: /^(\d{2})([A-Z]{2})(\d{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 4: XX-99-XX
  { regex: /^([A-Z]{2})(\d{2})([A-Z]{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 5: XX-XX-99
  { regex: /^([A-Z]{2})([A-Z]{2})(\d{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 6: 99-XX-XX
  { regex: /^(\d{2})([A-Z]{2})([A-Z]{2})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` },
  // Sidecode 7: 99-XXX-9
  { regex: /^(\d{2})([A-Z]{3})(\d{1})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 5)}-${s.slice(5, 6)}` },
  // Sidecode 8: 9-XXX-99
  { regex: /^(\d{1})([A-Z]{3})(\d{2})$/, format: (s) => `${s.slice(0, 1)}-${s.slice(1, 4)}-${s.slice(4, 6)}` },
  // Sidecode 9: XX-999-X
  { regex: /^([A-Z]{2})(\d{3})([A-Z]{1})$/, format: (s) => `${s.slice(0, 2)}-${s.slice(2, 5)}-${s.slice(5, 6)}` },
  // Sidecode 10: X-999-XX
  { regex: /^([A-Z]{1})(\d{3})([A-Z]{2})$/, format: (s) => `${s.slice(0, 1)}-${s.slice(1, 4)}-${s.slice(4, 6)}` },
  // Sidecode 11: XXX-99-X
  { regex: /^([A-Z]{3})(\d{2})([A-Z]{1})$/, format: (s) => `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5, 6)}` },
  // Sidecode 12: X-99-XXX
  { regex: /^([A-Z]{1})(\d{2})([A-Z]{3})$/, format: (s) => `${s.slice(0, 1)}-${s.slice(1, 3)}-${s.slice(3, 6)}` },
  // Sidecode 13: 9-XX-999
  { regex: /^(\d{1})([A-Z]{2})(\d{3})$/, format: (s) => `${s.slice(0, 1)}-${s.slice(1, 3)}-${s.slice(3, 6)}` },
  // Sidecode 14: 999-XX-9
  { regex: /^(\d{3})([A-Z]{2})(\d{1})$/, format: (s) => `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5, 6)}` },
];

export function normalizeDutchPlate(raw: string): {
  rawClean: string;
  formatted: string;
  isValidDutch: boolean;
  isValidEuropean: boolean;
} {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 6) {
    for (const sc of DUTCH_SIDECODE_REGEXES) {
      if (sc.regex.test(cleaned)) {
        return {
          rawClean: cleaned,
          formatted: sc.format(cleaned),
          isValidDutch: true,
          isValidEuropean: true,
        };
      }
    }
  }
  const isValidEuropean = cleaned.length >= 4 && cleaned.length <= 10 && /[A-Z]/.test(cleaned) && /\d/.test(cleaned);
  return {
    rawClean: cleaned,
    formatted: raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').trim() || cleaned,
    isValidDutch: false,
    isValidEuropean,
  };
}

export function selectConsensusPlate(candidates: Array<{ text: string; confidence: number }>): {
  bestPlate: string | null;
  confidence: number;
  needsConfirmation: boolean;
} {
  if (candidates.length === 0) {
    return { bestPlate: null, confidence: 0, needsConfirmation: true };
  }
  const tally = new Map<string, { score: number; count: number; formatted: string; isDutch: boolean }>();
  for (const c of candidates) {
    const norm = normalizeDutchPlate(c.text);
    if (!norm.rawClean) continue;
    const bonus = norm.isValidDutch ? 1.25 : norm.isValidEuropean ? 1.0 : 0.6;
    const existing = tally.get(norm.rawClean);
    if (existing) {
      existing.score += clamp01(c.confidence) * bonus;
      existing.count += 1;
    } else {
      tally.set(norm.rawClean, {
        score: clamp01(c.confidence) * bonus,
        count: 1,
        formatted: norm.formatted,
        isDutch: norm.isValidDutch,
      });
    }
  }
  let best: { score: number; count: number; formatted: string; isDutch: boolean } | null = null;
  for (const item of tally.values()) {
    if (!best || item.score > best.score) best = item;
  }
  if (!best) return { bestPlate: null, confidence: 0, needsConfirmation: true };
  const avgConfidence = clamp01(best.score / (best.count * (best.isDutch ? 1.25 : 1)));
  return {
    bestPlate: best.formatted,
    confidence: Number(avgConfidence.toFixed(2)),
    needsConfirmation: !best.isDutch || avgConfidence < 0.82,
  };
}

// --- Spatial Geometry & Deduplication ---
export function computeIoU(a: BoundingBox, b: BoundingBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  const areaA = Math.max(0, a.width) * Math.max(0, a.height);
  const areaB = Math.max(0, b.width) * Math.max(0, b.height);
  const union = areaA + areaB - interArea;
  return union <= 0 ? 0 : interArea / union;
}

export function computeCentroidDistance(a: BoundingBox, b: BoundingBox): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

// DENTRA lessons A, B, C, D: filter reflection/tire noise and merge multi-frame duplicates
export function verifyAndClusterDetections(params: {
  vehicleId: string;
  inspectionId: string;
  modelVersion: string;
  candidates: RawDetectionCandidate[];
  frames: ExtractedFrame[];
  confidenceThreshold?: number;
}): {
  instances: DamageInstance[];
  rejected: RejectedDetection[];
  mergedCount: number;
} {
  const threshold = params.confidenceThreshold ?? 0.42;
  const frameMap = new Map(params.frames.map((f) => [f.id, f]));
  const rejected: RejectedDetection[] = [];
  const surviving: RawDetectionCandidate[] = [];

  for (const c of params.candidates) {
    const frame = frameMap.get(c.frameId);
    const motionBlur = frame?.quality.motionBlur ?? 0;
    const candidateReflectionRisk = c.reflectionRisk ?? 0;

    if (c.confidence < threshold) {
      rejected.push({
        id: `rej-${c.id}`,
        frameId: c.frameId,
        timestampSec: c.timestampSec,
        partId: c.partId,
        category: c.category,
        confidence: c.confidence,
        reason: 'below_confidence_threshold',
        explanation: `Detectiescore (${Math.round(c.confidence * 100)}%) ligt onder de ingestelde drempel (${Math.round(threshold * 100)}%).`,
      });
      continue;
    }

    if (motionBlur > 0.78 && c.confidence < 0.85) {
      rejected.push({
        id: `rej-${c.id}`,
        frameId: c.frameId,
        timestampSec: c.timestampSec,
        partId: c.partId,
        category: c.category,
        confidence: c.confidence,
        reason: 'motion_blur_too_high',
        explanation: 'Afgewezen vanwege hoge bewegingsonscherpte in het bronframe.',
      });
      continue;
    }

    if (c.isTireOrRimNoiseSuspect) {
      rejected.push({
        id: `rej-${c.id}`,
        frameId: c.frameId,
        timestampSec: c.timestampSec,
        partId: c.partId,
        category: c.category,
        confidence: c.confidence,
        reason: 'tire_lettering_or_tread_pattern',
        explanation: 'Afgewezen door banden-/velgenfilter (normale bandletters, profiel of ventiel).',
      });
      continue;
    }

    if (candidateReflectionRisk >= 0.65 && c.confidence < 0.85 && c.category !== 'fine_scratch') {
      rejected.push({
        id: `rej-${c.id}`,
        frameId: c.frameId,
        timestampSec: c.timestampSec,
        partId: c.partId,
        category: c.category,
        confidence: c.confidence,
        reason: 'possible_reflection',
        explanation: 'Afgewezen wegens hoog reflectierisico op exact deze locatie.',
      });
      continue;
    }

    surviving.push(c);
  }

  const clusters: RawDetectionCandidate[][] = [];
  for (const cand of surviving) {
    let matchedCluster: RawDetectionCandidate[] | null = null;
    for (const cluster of clusters) {
      const rep = cluster[0];
      const samePart = rep.partId === cand.partId;
      const similarCat =
        rep.category === cand.category ||
        (rep.category.includes('scratch') && cand.category.includes('scratch')) ||
        (rep.category.includes('dent') && cand.category.includes('dent')) ||
        (rep.category.includes('bumper') && cand.category.includes('bumper')) ||
        ((rep.category === 'scuff' || rep.category.includes('scratch')) &&
          (cand.category === 'scuff' || cand.category.includes('scratch')));
      const iou = computeIoU(rep.bbox, cand.bbox);
      const dist = computeCentroidDistance(rep.bbox, cand.bbox);
      if (samePart && similarCat && (iou >= 0.2 || dist <= 0.22)) {
        matchedCluster = cluster;
        break;
      }
    }
    if (matchedCluster) {
      matchedCluster.push(cand);
    } else {
      clusters.push([cand]);
    }
  }

  let mergedCount = 0;
  const instances: DamageInstance[] = clusters.map((cluster, idx) => {
    // Pick sharpest/highest-confidence representative
    const sorted = [...cluster].sort((a, b) => {
      const qa = (frameMap.get(a.frameId)?.quality.compositeScore ?? 0.5) * a.confidence;
      const qb = (frameMap.get(b.frameId)?.quality.compositeScore ?? 0.5) * b.confidence;
      return qb - qa;
    });
    const best = sorted[0];
    const alt = sorted.find((c) => c.frameId !== best.frameId);
    if (cluster.length > 1) {
      mergedCount += cluster.length - 1;
      for (let i = 1; i < sorted.length; i++) {
        rejected.push({
          id: `dup-${sorted[i].id}`,
          frameId: sorted[i].frameId,
          timestampSec: sorted[i].timestampSec,
          partId: sorted[i].partId,
          category: sorted[i].category,
          confidence: sorted[i].confidence,
          reason: 'merged_duplicate',
          explanation: `Samengevoegd met schadegeval #${idx + 1} op ${getPartLabel(best.partId)} om dubbele tellingen te voorkomen.`,
        });
      }
    }

    const catDef = getCategoryDefinition(best.category);
    const uniqueFrameIds = new Set(cluster.map((c) => c.frameId));
    const bestFrame = frameMap.get(best.frameId);
    const isUnexpectedObject = best.category === 'unexpected_visual_change';

    return {
      id: `dmg-${params.inspectionId}-${idx + 1}`,
      vehicleId: params.vehicleId,
      inspectionId: params.inspectionId,
      partId: best.partId,
      partLabel: getPartLabel(best.partId),
      side: best.side,
      category: best.category,
      categoryLabel: catDef.label,
      supportTier: catDef.supportTier,
      bbox: best.bbox,
      relativePosition: `x:${Math.round((best.bbox.x + best.bbox.width / 2) * 100)}% y:${Math.round((best.bbox.y + best.bbox.height / 2) * 100)}%`,
      detectionScore: Number(best.confidence.toFixed(2)),
      calibratedConfidence: null, // Honest: no calibrated probability until validation dataset calibration
      imageQuality: Number((bestFrame?.quality.compositeScore ?? 0.5).toFixed(2)),
      timestampSec: best.timestampSec,
      overviewFrameId: best.frameId,
      detailFrameId: best.frameId,
      alternateFrameId: alt?.frameId,
      comparisonStatus: isUnexpectedObject ? 'UNEXPECTED_VISUAL_CHANGE' : 'NEW_DAMAGE',
      comparisonExplanation: isUnexpectedObject
        ? 'Onverwachte visuele verandering of nieuw object gedetecteerd — controleer of dit schade of een tijdelijk voorwerp is.'
        : 'Nog niet vergeleken met een actieve voertuigreferentie.',
      reviewStatus: 'pending',
      sizeClass: best.sizeClass ?? 'onbekend',
      sizeConfidenceNote:
        best.sizeConfidence === 'geen_fysieke_schaal'
          ? 'Indicatieve grootteklasse zonder fysieke schaalkalibratie (geen mm/cm-claim).'
          : `Indicatieve schatting (${best.sizeConfidence} betrouwbaarheid).`,
      mergedCandidateCount: cluster.length,
      temporalFrameCount: uniqueFrameIds.size,
      modelVersion: params.modelVersion,
      description: best.description,
      createdAt: new Date().toISOString(),
    };
  });

  return { instances, rejected, mergedCount };
}

// --- Smart Reference Comparison Engine (Section 04) ---
export function compareWithReference(params: {
  currentDamages: DamageInstance[];
  referenceDamages: DamageInstance[];
  referencePartFrames: Record<string, string>;
  currentCoverage: CoverageReport;
}): {
  comparedDamages: DamageInstance[];
  matchedKnownCount: number;
  newDamageCount: number;
  worsenedCount: number;
  repairedCandidatesCount: number;
  failedComparisons: string[];
} {
  const partCoverageMap = new Map(params.currentCoverage.parts.map((p) => [p.partId, p]));
  const matchedRefIds = new Set<string>();
  const failedComparisons: string[] = [];

  let matchedKnownCount = 0;
  let newDamageCount = 0;
  let worsenedCount = 0;
  let repairedCandidatesCount = 0;

  const comparedDamages: DamageInstance[] = params.currentDamages.map((curr) => {
    if (curr.category === 'unexpected_visual_change') {
      return {
        ...curr,
        referenceFrameUrl: params.referencePartFrames[curr.partId],
        comparisonStatus: 'UNEXPECTED_VISUAL_CHANGE',
        comparisonExplanation: 'Visuele verandering ten opzichte van referentie (mogelijk tijdelijk voorwerp of sticker).',
      };
    }

    const refCandidates = params.referenceDamages.filter(
      (r) => r.partId === curr.partId && r.reviewStatus !== 'rejected_no_damage',
    );

    let bestRef: DamageInstance | null = null;
    let bestScore = 0;

    for (const ref of refCandidates) {
      const iou = computeIoU(curr.bbox, ref.bbox);
      const dist = computeCentroidDistance(curr.bbox, ref.bbox);
      const catMatch =
        ref.category === curr.category ||
        (ref.category.includes('scratch') && curr.category.includes('scratch')) ||
        (ref.category.includes('dent') && curr.category.includes('dent'));
      const spatialScore = Math.max(iou, clamp01(1 - dist * 2.5));
      const total = spatialScore * (catMatch ? 1.0 : 0.65);
      if (total > bestScore) {
        bestScore = total;
        bestRef = ref;
      }
    }

    const refFrameUrl = params.referencePartFrames[curr.partId];

    if (bestRef && bestScore >= 0.45) {
      matchedRefIds.add(bestRef.id);
      const currArea = curr.bbox.width * curr.bbox.height;
      const refArea = Math.max(0.0001, bestRef.bbox.width * bestRef.bbox.height);
      const areaRatio = currArea / refArea;

      if (areaRatio >= 1.55) {
        worsenedCount += 1;
        return {
          ...curr,
          referenceDamageId: bestRef.id,
          referenceFrameUrl: refFrameUrl,
          comparisonStatus: 'POSSIBLY_WORSENED' as ComparisonStatus,
          comparisonExplanation: `Koppeling met bekende schade (${Math.round(bestScore * 100)}% overeenkomst), maar het aangetaste gebied lijkt groter (${areaRatio.toFixed(1)}x referentieoppervlak).`,
        };
      }

      matchedKnownCount += 1;
      return {
        ...curr,
        referenceDamageId: bestRef.id,
        referenceFrameUrl: refFrameUrl,
        comparisonStatus: 'KNOWN_DAMAGE' as ComparisonStatus,
        comparisonExplanation: `Gekoppeld aan bestaande referentieschade op ${curr.partLabel} (${Math.round(bestScore * 100)}% geometrische overeenkomst).`,
      };
    }

    const partCov = partCoverageMap.get(curr.partId);
    if (!refFrameUrl && params.referenceDamages.length === 0) {
      failedComparisons.push(`Geen referentiebeeld beschikbaar voor ${curr.partLabel}.`);
      return {
        ...curr,
        comparisonStatus: 'UNCERTAIN_CHANGE' as ComparisonStatus,
        comparisonExplanation: `Geen overeenkomstig referentieframe voor ${curr.partLabel}; menselijke controle vereist.`,
      };
    }

    if (partCov && !partCov.meetsHardMinimums) {
      failedComparisons.push(`Referentievergelijking voor ${curr.partLabel} onzeker door onvoldoende opnamekwaliteit.`);
      return {
        ...curr,
        referenceFrameUrl: refFrameUrl,
        comparisonStatus: 'UNCERTAIN_CHANGE' as ComparisonStatus,
        comparisonExplanation: `Nieuwe waarneming, maar opnamekwaliteit van ${curr.partLabel} is onder de norm.`,
      };
    }

    newDamageCount += 1;
    return {
      ...curr,
      referenceFrameUrl: refFrameUrl,
      comparisonStatus: 'NEW_DAMAGE' as ComparisonStatus,
      comparisonExplanation: `Niet aanwezig in actieve referentiescan voor ${curr.partLabel}.`,
    };
  });

  // Check unmatched reference damages: NEVER mark POSSIBLY_REPAIRED if part wasn't sufficiently visible!
  for (const ref of params.referenceDamages) {
    if (matchedRefIds.has(ref.id) || ref.reviewStatus === 'rejected_no_damage') continue;
    const cov = partCoverageMap.get(ref.partId);
    if (cov && cov.meetsHardMinimums) {
      repairedCandidatesCount += 1;
      comparedDamages.push({
        ...ref,
        id: `rep-${ref.id}`,
        referenceDamageId: ref.id,
        referenceFrameUrl: params.referencePartFrames[ref.partId],
        comparisonStatus: 'POSSIBLY_REPAIRED',
        comparisonExplanation: `${ref.partLabel} is voldoende scherp vastgelegd, maar deze bekende schade is niet meer gedetecteerd. Controleer of herstel heeft plaatsgevonden.`,
        reviewStatus: 'pending',
      });
    } else {
      failedComparisons.push(
        `Bekende schade op ${ref.partLabel} niet gecontroleerd: onderdeel is onvoldoende zichtbaar in huidige scan.`,
      );
      comparedDamages.push({
        ...ref,
        id: `insuff-${ref.id}`,
        referenceDamageId: ref.id,
        referenceFrameUrl: params.referencePartFrames[ref.partId],
        comparisonStatus: 'INSUFFICIENT_EVIDENCE',
        comparisonExplanation: `Onderdeel ${ref.partLabel} is onvoldoende vastgelegd — bestaande schade blijft actief en wordt NIET als hersteld beschouwd.`,
        reviewStatus: 'pending',
      });
    }
  }

  return {
    comparedDamages,
    matchedKnownCount,
    newDamageCount,
    worsenedCount,
    repairedCandidatesCount,
    failedComparisons,
  };
}

// --- TestLab Metrics Engine (Section 18, strictly real math, no fake numbers) ---
export function computeBenchmarkMetrics(
  groundTruth: GroundTruthBox[],
  predictions: Array<{
    id: string;
    partId: string;
    category: string;
    bbox: BoundingBox;
    confidence: number;
    comparisonStatus?: ComparisonStatus;
  }>,
  iouThreshold = 0.5,
): ComputedBenchmarkMetrics {
  if (groundTruth.length === 0 && predictions.length === 0) {
    return {
      groundTruthCount: 0,
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 0,
      duplicateDetections: 0,
      precision: null,
      recall: null,
      f1Score: null,
      meanIoU: null,
      map50: null,
      knownDamageMatched: 0,
      knownMisclassifiedAsNew: 0,
      calibrationError: null,
      note: 'Geen schade in ground truth en 0 meldingen (correct negatief).',
    };
  }

  const sortedPreds = [...predictions].sort((a, b) => b.confidence - a.confidence);
  const matchedGt = new Set<string>();
  let tp = 0;
  let fp = 0;
  let duplicateDetections = 0;
  let knownDamageMatched = 0;
  let knownMisclassifiedAsNew = 0;
  const matchedIoUs: number[] = [];
  const confOutcomePairs: Array<{ conf: number; correct: number }> = [];

  for (const pred of sortedPreds) {
    let bestGt: GroundTruthBox | null = null;
    let bestIoU = 0;

    for (const gt of groundTruth) {
      if (gt.partId !== pred.partId) continue;
      const iou = computeIoU(pred.bbox, gt.bbox);
      if (iou > bestIoU) {
        bestIoU = iou;
        bestGt = gt;
      }
    }

    if (bestGt && bestIoU >= iouThreshold) {
      if (matchedGt.has(bestGt.id)) {
        duplicateDetections += 1;
        fp += 1;
        confOutcomePairs.push({ conf: clamp01(pred.confidence), correct: 0 });
      } else {
        matchedGt.add(bestGt.id);
        tp += 1;
        matchedIoUs.push(bestIoU);
        confOutcomePairs.push({ conf: clamp01(pred.confidence), correct: 1 });
        if (bestGt.isKnownExisting) {
          if (pred.comparisonStatus === 'KNOWN_DAMAGE') knownDamageMatched += 1;
          else if (pred.comparisonStatus === 'NEW_DAMAGE') knownMisclassifiedAsNew += 1;
        }
      }
    } else {
      fp += 1;
      confOutcomePairs.push({ conf: clamp01(pred.confidence), correct: 0 });
    }
  }

  const fn = groundTruth.length - matchedGt.size;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const f1Score =
    precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const meanIoU = matchedIoUs.length > 0 ? matchedIoUs.reduce((a, b) => a + b, 0) / matchedIoUs.length : null;

  // Approximate AP@50 via precision-recall curve integration
  let map50: number | null = null;
  if (groundTruth.length > 0 && sortedPreds.length > 0) {
    let runningTp = 0;
    let apSum = 0;
    const seen = new Set<string>();
    sortedPreds.forEach((pred, i) => {
      const hit = groundTruth.find(
        (gt) => gt.partId === pred.partId && !seen.has(gt.id) && computeIoU(pred.bbox, gt.bbox) >= iouThreshold,
      );
      if (hit) {
        seen.add(hit.id);
        runningTp += 1;
        apSum += runningTp / (i + 1);
      }
    });
    map50 = apSum / groundTruth.length;
  }

  // Expected Calibration Error (5 bins)
  let calibrationError: number | null = null;
  if (confOutcomePairs.length > 0) {
    let ece = 0;
    for (let b = 0; b < 5; b++) {
      const lo = b * 0.2;
      const hi = (b + 1) * 0.2 + (b === 4 ? 0.01 : 0);
      const bin = confOutcomePairs.filter((p) => p.conf >= lo && p.conf < hi);
      if (bin.length === 0) continue;
      const avgConf = bin.reduce((s, p) => s + p.conf, 0) / bin.length;
      const avgAcc = bin.reduce((s, p) => s + p.correct, 0) / bin.length;
      ece += (bin.length / confOutcomePairs.length) * Math.abs(avgConf - avgAcc);
    }
    calibrationError = ece;
  }

  return {
    groundTruthCount: groundTruth.length,
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    duplicateDetections,
    precision: precision !== null ? Number(precision.toFixed(3)) : null,
    recall: recall !== null ? Number(recall.toFixed(3)) : null,
    f1Score: f1Score !== null ? Number(f1Score.toFixed(3)) : null,
    meanIoU: meanIoU !== null ? Number(meanIoU.toFixed(3)) : null,
    map50: map50 !== null ? Number(map50.toFixed(3)) : null,
    knownDamageMatched,
    knownMisclassifiedAsNew,
    calibrationError: calibrationError !== null ? Number(calibrationError.toFixed(3)) : null,
    note:
      groundTruth.length === 0
        ? `Schoon voertuig met ${fp} onterechte melding(en).`
        : `Berekend op ${groundTruth.length} unieke ground-truth schade(s) bij IoU >= ${iouThreshold}.`,
  };
}

// --- Honest Dutch Technical Summary Generator (Section 15) ---
export function generateTechnicalSummary(params: {
  status: 'completed' | 'review_required' | 'failed';
  coverage: CoverageReport;
  damages: DamageInstance[];
  rejected: RejectedDetection[];
  failedComparisons: string[];
  failureReason?: string;
}): string {
  if (params.status === 'failed') {
    return `Inspectie mislukt. ${params.failureReason ?? 'Onbekende fout tijdens verwerking.'} Dit resultaat mag niet als "geen schade" worden geïnterpreteerd.`;
  }

  const lines: string[] = [];
  const hasWarnings =
    params.coverage.missingMandatoryParts.length > 0 ||
    params.coverage.isPartialScan ||
    params.failedComparisons.length > 0;

  lines.push(hasWarnings ? 'Inspectie voltooid met waarschuwingen.' : 'Inspectie volledig voltooid.');

  if (params.coverage.isPartialScan && params.coverage.partialScanReason) {
    lines.push(params.coverage.partialScanReason);
  }

  if (params.coverage.missingMandatoryParts.length > 0) {
    const sample = params.coverage.missingMandatoryParts.slice(0, 4).join(', ');
    const more =
      params.coverage.missingMandatoryParts.length > 4
        ? ` (+${params.coverage.missingMandatoryParts.length - 4} overige)`
        : '';
    lines.push(`Onvoldoende vastgelegde verplichte onderdelen: ${sample}${more}.`);
  }

  const merged = params.rejected.filter((r) => r.reason === 'merged_duplicate').length;
  if (merged > 0) {
    lines.push(
      `${merged + params.damages.length} ruwe detecties zijn samengevoegd tot ${params.damages.length} unieke schadegevallen.`,
    );
  }

  const reflections = params.rejected.filter((r) => r.reason === 'possible_reflection').length;
  if (reflections > 0) {
    lines.push(`${reflections} detectie(s) zijn afgewezen wegens mogelijke reflectie.`);
  }

  const tireNoise = params.rejected.filter((r) => r.reason === 'tire_lettering_or_tread_pattern').length;
  if (tireNoise > 0) {
    lines.push(`${tireNoise} detectie(s) op banden/velgen zijn uitgefilterd als normale bandstructuur of belettering.`);
  }

  for (const fail of params.failedComparisons.slice(0, 3)) {
    lines.push(fail);
  }

  if (params.damages.length === 0 && !hasWarnings) {
    lines.push('Geen nieuwe beschadigingen gedetecteerd binnen de vastgelegde beelddekking.');
  }

  return lines.join('\n');
}
