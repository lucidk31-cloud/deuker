import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoverageReport,
  compareWithReference,
  computeBenchmarkMetrics,
  computeIoU,
  computePartWeightedScore,
  evaluatePartHardMinimums,
  generateTechnicalSummary,
  normalizeDutchPlate,
  selectConsensusPlate,
  verifyAndClusterDetections,
} from './quality-coverage';
import type { DamageInstance, ExtractedFrame } from '../types';

function makeFrame(id: string, overrides: Partial<ExtractedFrame['quality']> = {}): ExtractedFrame {
  return {
    id,
    timestampSec: 1.5,
    width: 1920,
    height: 1080,
    dataUrl: 'data:image/jpeg;base64,AA==',
    selectionReason: 'quality_peak',
    quality: {
      sharpness: 0.85,
      exposure: 0.9,
      meanBrightness: 130,
      motionBlur: 0.1,
      reflectionScore: 0.1,
      occlusionScore: 0.05,
      effectiveResolution: 0.9,
      sceneDelta: 0.2,
      compositeScore: 0.86,
      coachingHints: [],
      ...overrides,
    },
  };
}

test('weighted part quality score sums exact weights and hard minimums block blurry parts', () => {
  const full = computePartWeightedScore({
    visibility: 1,
    sharpness: 1,
    effectiveResolution: 1,
    exposure: 1,
    viewingAngle: 1,
    occlusion: 1,
    multiViewEvidence: 1,
  });
  assert.equal(full, 100);

  const blurryGate = evaluatePartHardMinimums({
    visibility: 0.95,
    sharpness: 0.15,
    effectiveResolution: 0.9,
    exposure: 0.9,
    occlusion: 0.9,
    weightedScore: 78,
    evidenceFrameCount: 3,
  });
  assert.equal(blurryGate.ok, false);
  assert.match(blurryGate.reason ?? '', /onscherp/i);
});

test('coverage report flags single-wheel close-up as partial scan and never reaches 100% with missing parts', () => {
  const frame = makeFrame('f1');
  const report = buildCoverageReport({
    bodyType: 'hatchback',
    frames: [frame],
    observedPartsByFrame: {
      f1: [{ partId: 'tire_fl', visibility: 0.9, viewingAngle: 0.9 }],
    },
    damages: [],
  });
  assert.equal(report.isPartialScan, true);
  assert.ok(report.overallPercent < 50);
  assert.ok(report.missingMandatoryParts.length > 10);
});

test('Dutch license plate normalization & multi-frame consensus', () => {
  const n1 = normalizeDutchPlate('k123ab');
  assert.equal(n1.isValidDutch, true);
  assert.equal(n1.formatted, 'K-123-AB');

  const n2 = normalizeDutchPlate('ab-123-c');
  assert.equal(n2.isValidDutch, true);
  assert.equal(n2.formatted, 'AB-123-C');

  const consensus = selectConsensusPlate([
    { text: 'K-123-AB', confidence: 0.91 },
    { text: 'K123AB', confidence: 0.88 },
    { text: 'K-128-AB', confidence: 0.55 },
  ]);
  assert.equal(consensus.bestPlate, 'K-123-AB');
  assert.equal(consensus.needsConfirmation, false);
});

test('verifyAndClusterDetections merges multi-frame duplicates and rejects tire lettering noise', () => {
  const f1 = makeFrame('f1');
  const f2 = makeFrame('f2');
  const { instances, rejected, mergedCount } = verifyAndClusterDetections({
    vehicleId: 'v1',
    inspectionId: 'ins1',
    modelVersion: 'gemini-helium',
    frames: [f1, f2],
    candidates: [
      {
        id: 'c1',
        frameId: 'f1',
        timestampSec: 1.0,
        partId: 'front_bumper',
        side: 'front',
        category: 'scratch',
        bbox: { x: 0.2, y: 0.3, width: 0.15, height: 0.08 },
        confidence: 0.86,
        description: 'Kras op voorbumper',
        sizeClass: 'middelgroot',
        sizeConfidence: 'geen_fysieke_schaal',
      },
      {
        id: 'c2',
        frameId: 'f2',
        timestampSec: 1.4,
        partId: 'front_bumper',
        side: 'front',
        category: 'scratch',
        bbox: { x: 0.21, y: 0.31, width: 0.14, height: 0.08 },
        confidence: 0.8,
        description: 'Kras op voorbumper (frame 2)',
        sizeClass: 'middelgroot',
        sizeConfidence: 'geen_fysieke_schaal',
      },
      {
        id: 'c3',
        frameId: 'f1',
        timestampSec: 1.0,
        partId: 'tire_fl',
        side: 'wheels',
        category: 'sidewall_damage',
        bbox: { x: 0.5, y: 0.5, width: 0.1, height: 0.1 },
        confidence: 0.72,
        description: 'Michelin tekst',
        isTireOrRimNoiseSuspect: true,
        sizeClass: 'klein',
        sizeConfidence: 'geen_fysieke_schaal',
      },
    ],
  });

  assert.equal(instances.length, 1);
  assert.equal(mergedCount, 1);
  assert.equal(rejected.some((r) => r.reason === 'tire_lettering_or_tread_pattern'), true);
  assert.equal(rejected.some((r) => r.reason === 'merged_duplicate'), true);
});

test('smart reference comparison preserves existing damage when part is uninspected and detects worsened/known damage', () => {
  const f1 = makeFrame('f1');
  const cov = buildCoverageReport({
    bodyType: 'hatchback',
    frames: [f1],
    observedPartsByFrame: {
      f1: [{ partId: 'front_bumper', visibility: 0.9, viewingAngle: 0.9 }],
    },
    damages: [],
  });

  const baseRefDamage: DamageInstance = {
    id: 'ref-d1',
    vehicleId: 'v1',
    inspectionId: 'ins-ref',
    partId: 'front_bumper',
    partLabel: 'Voorbumper',
    side: 'front',
    category: 'scratch',
    categoryLabel: 'Kras',
    supportTier: 'supported',
    bbox: { x: 0.2, y: 0.3, width: 0.1, height: 0.05 },
    relativePosition: 'x:25% y:33%',
    detectionScore: 0.85,
    calibratedConfidence: null,
    imageQuality: 0.9,
    timestampSec: 2,
    comparisonStatus: 'KNOWN_DAMAGE',
    comparisonExplanation: '',
    reviewStatus: 'confirmed',
    sizeClass: 'klein',
    sizeConfidenceNote: '',
    mergedCandidateCount: 1,
    temporalFrameCount: 1,
    modelVersion: 'gemini-helium',
    description: 'Bestaande kras voorbumper',
    createdAt: new Date().toISOString(),
  };

  const uninspectedPartRefDamage: DamageInstance = {
    ...baseRefDamage,
    id: 'ref-d2',
    partId: 'rear_bumper',
    partLabel: 'Achterbumper',
    side: 'rear',
  };

  const currentWorsened: DamageInstance = {
    ...baseRefDamage,
    id: 'cur-d1',
    inspectionId: 'ins-2',
    bbox: { x: 0.19, y: 0.29, width: 0.2, height: 0.09 }, // > 1.55x area
  };

  const res = compareWithReference({
    currentDamages: [currentWorsened],
    referenceDamages: [baseRefDamage, uninspectedPartRefDamage],
    referencePartFrames: { front_bumper: 'data:image/jpeg;base64,AA==' },
    currentCoverage: cov,
  });

  assert.equal(res.worsenedCount, 1);
  const uninspectedResult = res.comparedDamages.find((d) => d.partId === 'rear_bumper');
  assert.equal(uninspectedResult?.comparisonStatus, 'INSUFFICIENT_EVIDENCE');
});

test('TestLab metrics engine calculates exact precision, recall, F1, IoU and prevents duplicate inflation', () => {
  assert.equal(
    Number(computeIoU({ x: 0, y: 0, width: 0.5, height: 0.5 }, { x: 0, y: 0, width: 0.5, height: 0.5 }).toFixed(2)),
    1,
  );

  const metrics = computeBenchmarkMetrics(
    [{ id: 'gt1', partId: 'front_bumper', category: 'scratch', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } }],
    [
      { id: 'p1', partId: 'front_bumper', category: 'scratch', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, confidence: 0.9 },
      { id: 'p2', partId: 'front_bumper', category: 'scratch', bbox: { x: 0.11, y: 0.1, width: 0.19, height: 0.2 }, confidence: 0.8 },
    ],
  );

  assert.equal(metrics.truePositives, 1);
  assert.equal(metrics.duplicateDetections, 1);
  assert.equal(metrics.falsePositives, 1);
  assert.equal(metrics.precision, 0.5);
  assert.equal(metrics.recall, 1);
});

test('technical summary never claims no damage on failed analysis', () => {
  const f1 = makeFrame('f1');
  const cov = buildCoverageReport({
    bodyType: 'sedan',
    frames: [f1],
    observedPartsByFrame: {},
    damages: [],
  });
  const summary = generateTechnicalSummary({
    status: 'failed',
    coverage: cov,
    damages: [],
    rejected: [],
    failedComparisons: [],
    failureReason: 'API-timeout bij Gemini-verificatie.',
  });
  assert.match(summary, /mislukt/i);
  assert.match(summary, /niet als "geen schade"/i);
});
