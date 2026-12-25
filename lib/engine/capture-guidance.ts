import { FrameQualityMetrics, VehicleSide } from '../types';

export interface GuidedCaptureStep {
  id: string;
  order: number;
  label: string;
  shortLabel: string;
  side?: VehicleSide;
  instruction: string;
  voiceMovePrompt: string;
  silhouette: 'front' | 'corner_fl' | 'side_l' | 'corner_rl' | 'rear' | 'corner_rr' | 'side_r' | 'corner_fr' | 'closeup';
}

export const FULL_WALKAROUND_STEPS: GuidedCaptureStep[] = [
  {
    id: 'front_center',
    order: 1,
    label: 'Voorzijde',
    shortLabel: 'Voor',
    side: 'front',
    instruction: 'Sta recht voor de auto (±1,5 m) met hele voorbumper en motorkap in het kader.',
    voiceMovePrompt: 'Begin aan de voorzijde van de auto.',
    silhouette: 'front',
  },
  {
    id: 'front_left',
    order: 2,
    label: 'Linksvoor (hoek & wiel)',
    shortLabel: 'LV-hoek',
    side: 'front',
    instruction: 'Loop naar linksboven (45°) — richt op bumperhoek, koplamp en linkervoorwiel.',
    voiceMovePrompt: 'Ga naar links voor, op de hoek bij het voorwiel.',
    silhouette: 'corner_fl',
  },
  {
    id: 'left_side',
    order: 3,
    label: 'Linkerzijde',
    shortLabel: 'Links',
    side: 'left',
    instruction: 'Sta recht naast de linkerkant — beide portieren, spiegel en dorpel in beeld.',
    voiceMovePrompt: 'Loop door naar de linkerzijde van de auto.',
    silhouette: 'side_l',
  },
  {
    id: 'rear_left',
    order: 4,
    label: 'Linksachter (hoek & wiel)',
    shortLabel: 'LA-hoek',
    side: 'rear',
    instruction: 'Stap naar linksachter (45°) — achterspatbord, achterwiel en bumperhoek.',
    voiceMovePrompt: 'Ga naar links achter, op de hoek bij het achterwiel.',
    silhouette: 'corner_rl',
  },
  {
    id: 'rear_center',
    order: 5,
    label: 'Achterzijde',
    shortLabel: 'Achter',
    side: 'rear',
    instruction: 'Sta recht achter de auto — achterklep, bumper en beide achterlichten in beeld.',
    voiceMovePrompt: 'Loop recht achter de auto voor de achterzijde.',
    silhouette: 'rear',
  },
  {
    id: 'rear_right',
    order: 6,
    label: 'Rechtsachter (hoek & wiel)',
    shortLabel: 'RA-hoek',
    side: 'rear',
    instruction: 'Stap naar rechtsachter (45°) — rechter achterspatbord, wiel en bumperhoek.',
    voiceMovePrompt: 'Ga naar rechts achter, op de hoek.',
    silhouette: 'corner_rr',
  },
  {
    id: 'right_side',
    order: 7,
    label: 'Rechterzijde',
    shortLabel: 'Rechts',
    side: 'right',
    instruction: 'Sta recht naast de rechterkant — beide portieren, spiegel en dorpel in beeld.',
    voiceMovePrompt: 'Loop door naar de rechterzijde van de auto.',
    silhouette: 'side_r',
  },
  {
    id: 'front_right',
    order: 8,
    label: 'Rechtsvoor (hoek & wiel)',
    shortLabel: 'RV-hoek',
    side: 'front',
    instruction: 'Laatste hoek — rechtervoorwiel, spatbord, koplamp en bumperhoek in kader.',
    voiceMovePrompt: 'Laatste hoek: ga naar rechts voor bij het voorwiel.',
    silhouette: 'corner_fr',
  },
];

export const PARTIAL_CAPTURE_STEPS: GuidedCaptureStep[] = [
  {
    id: 'panel_overview',
    order: 1,
    label: 'Overzicht paneel / hoek',
    shortLabel: 'Overzicht',
    instruction: 'Breng het hele paneel of de hoek scherp in het kader op ±1 meter afstand.',
    voiceMovePrompt: 'Richt op het te controleren paneel.',
    silhouette: 'closeup',
  },
  {
    id: 'panel_closeup',
    order: 2,
    label: 'Close-up detail',
    shortLabel: 'Close-up',
    instruction: 'Kom iets dichterbij (50–70 cm) voor scherp detailbeeld van lak of schade.',
    voiceMovePrompt: 'Kom nu iets dichterbij voor een scherp detailbeeld.',
    silhouette: 'closeup',
  },
];

export type GuidanceDirection = 'none' | 'left' | 'right' | 'up' | 'down' | 'closer' | 'steady' | 'angle';

export type GuidancePhase = 'searching' | 'holding' | 'captured' | 'move_next';

export interface SpatialFramingStats {
  centerEdge: number;
  leftEdge: number;
  rightEdge: number;
  topEdge: number;
  bottomEdge: number;
  topBrightRatio: number;
  bottomFlatRatio: number;
}

export interface GuidedFrameEvaluation {
  readyToHold: boolean;
  direction: GuidanceDirection;
  primaryMessage: string;
  secondaryMessage: string;
  movedEnoughForNext: boolean;
  checks: {
    subjectPresent: boolean;
    framed: boolean;
    steady: boolean;
    sharp: boolean;
    lightingOk: boolean;
    levelOk: boolean;
  };
}

export function computeSpatialFramingStats(
  gray: Uint8Array,
  width: number,
  height: number,
): SpatialFramingStats {
  if (width < 12 || height < 12 || gray.length < width * height) {
    return {
      centerEdge: 0,
      leftEdge: 0,
      rightEdge: 0,
      topEdge: 0,
      bottomEdge: 0,
      topBrightRatio: 0,
      bottomFlatRatio: 0,
    };
  }

  const x1 = Math.floor(width * 0.28);
  const x2 = Math.floor(width * 0.72);
  const y1 = Math.floor(height * 0.25);
  const y2 = Math.floor(height * 0.78);

  let centerSum = 0, centerCnt = 0;
  let leftSum = 0, leftCnt = 0;
  let rightSum = 0, rightCnt = 0;
  let topSum = 0, topCnt = 0, topBright = 0;
  let botSum = 0, botCnt = 0, botFlat = 0;

  for (let y = 1; y < height - 1; y += 2) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 2) {
      const idx = row + x;
      const luma = gray[idx];
      const gx = Math.abs(gray[idx + 1] - luma);
      const gy = Math.abs(gray[idx + width] - luma);
      const edge = (gx + gy) * 0.5;

      if (x >= x1 && x <= x2 && y >= y1 && y <= y2) {
        centerSum += edge;
        centerCnt++;
      }
      if (x < x1 && y >= y1 && y <= y2) {
        leftSum += edge;
        leftCnt++;
      } else if (x > x2 && y >= y1 && y <= y2) {
        rightSum += edge;
        rightCnt++;
      }
      if (y < y1) {
        topSum += edge;
        topCnt++;
        if (luma >= 210) topBright++;
      } else if (y > y2) {
        botSum += edge;
        botCnt++;
        if (edge < 7) botFlat++;
      }
    }
  }

  const norm = (sum: number, cnt: number) => Math.min(1, sum / Math.max(1, cnt) / 24);

  return {
    centerEdge: Number(norm(centerSum, centerCnt).toFixed(3)),
    leftEdge: Number(norm(leftSum, leftCnt).toFixed(3)),
    rightEdge: Number(norm(rightSum, rightCnt).toFixed(3)),
    topEdge: Number(norm(topSum, topCnt).toFixed(3)),
    bottomEdge: Number(norm(botSum, botCnt).toFixed(3)),
    topBrightRatio: Number((topBright / Math.max(1, topCnt)).toFixed(3)),
    bottomFlatRatio: Number((botFlat / Math.max(1, botCnt)).toFixed(3)),
  };
}

export function evaluateGuidedCaptureFrame(params: {
  metrics: FrameQualityMetrics;
  framing: SpatialFramingStats;
  rollDeg?: number | null;
  anchorDelta?: number;
}): GuidedFrameEvaluation {
  const { metrics, framing, rollDeg, anchorDelta } = params;

  const lightingOk = metrics.meanBrightness >= 48 && metrics.meanBrightness <= 232 && metrics.exposure >= 0.24;
  const reflectionSevere = metrics.reflectionScore >= 0.62;
  const levelOk = rollDeg === null || rollDeg === undefined || !Number.isFinite(rollDeg) || Math.abs(rollDeg) <= 18;
  const steady = metrics.sceneDelta <= 0.14 && metrics.motionBlur <= 0.48;
  const sharp = metrics.sharpness >= 0.34;
  const subjectPresent = framing.centerEdge >= 0.14;

  let direction: GuidanceDirection = 'none';
  let framingHint: string | null = null;

  if (!subjectPresent) {
    direction = 'closer';
    framingHint = 'Richt het kader op de auto en kom iets dichterbij';
  } else if (framing.topBrightRatio > 0.68 && framing.topEdge < 0.18 && framing.bottomEdge > framing.centerEdge * 0.9) {
    direction = 'down';
    framingHint = 'Kantel camera iets omlaag (te veel lucht in beeld)';
  } else if (framing.bottomFlatRatio > 0.78 && framing.topEdge > framing.centerEdge * 1.15) {
    direction = 'up';
    framingHint = 'Kantel camera iets omhoog (auto valt boven weg)';
  } else if (framing.leftEdge > framing.rightEdge * 2.15 && framing.rightEdge < 0.14 && framing.centerEdge < 0.28) {
    direction = 'left';
    framingHint = 'Draai iets naar links om het paneel te centreren';
  } else if (framing.rightEdge > framing.leftEdge * 2.15 && framing.leftEdge < 0.14 && framing.centerEdge < 0.28) {
    direction = 'right';
    framingHint = 'Draai iets naar rechts om het paneel te centreren';
  }

  const framed = framingHint === null;
  const movedEnoughForNext =
    (anchorDelta !== undefined && anchorDelta >= 0.15) || metrics.sceneDelta >= 0.18;

  if (!lightingOk) {
    const tooDark = metrics.meanBrightness < 48;
    return {
      readyToHold: false,
      direction: 'angle',
      primaryMessage: tooDark ? 'Te donker — zet zaklamp aan' : 'Te fel tegenlicht — draai iets opzij',
      secondaryMessage: tooDark
        ? 'Gebruik de zaklampknop rechtsboven of zoek meer omgevingslicht.'
        : 'Direct zonlicht overbelicht de lak; verplaats een halve stap.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
    };
  }

  if (!levelOk) {
    return {
      readyToHold: false,
      direction: 'angle',
      primaryMessage: 'Houd de telefoon rechter',
      secondaryMessage: 'Kantel uw toestel horizontaal/verticaal recht voor nauwkeurige schademeting.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
    };
  }

  if (!framed && framingHint) {
    return {
      readyToHold: false,
      direction,
      primaryMessage: framingHint,
      secondaryMessage: 'Zet het voertuigdeel mooi midden in het oranje kader.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
    };
  }

  if (!steady) {
    return {
      readyToHold: false,
      direction: 'steady',
      primaryMessage: 'Beweeg rustiger — houd even stil',
      secondaryMessage: 'Zodra de camera stil hangt, legt DEUKER het beeld automatisch haarscherp vast.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
    };
  }

  if (!sharp) {
    return {
      readyToHold: false,
      direction: 'steady',
      primaryMessage: 'Camera stelt scherp — houd stil',
      secondaryMessage: 'Wacht een fractie tot het oppervlak scherp in focus is.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
    };
  }

  if (reflectionSevere) {
    return {
      readyToHold: false,
      direction: 'angle',
      primaryMessage: 'Sterke schittering — stap iets opzij',
      secondaryMessage: 'Een kleine hoekverandering voorkomt felle reflecties op lak of glas.',
      movedEnoughForNext,
      checks: { subjectPresent, framed, steady, sharp, lightingOk: false, levelOk },
    };
  }

  return {
    readyToHold: true,
    direction: 'none',
    primaryMessage: 'Perfect! Houd stil...',
    secondaryMessage: 'Beeld is scherp en stabiel — automatisch vastleggen...',
    movedEnoughForNext,
    checks: { subjectPresent, framed, steady, sharp, lightingOk, levelOk },
  };
}

export function computeBufferDelta(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 1;
  let sum = 0;
  for (let i = 0; i < a.length; i += 2) {
    sum += Math.abs(a[i] - b[i]);
  }
  const samples = Math.ceil(a.length / 2);
  return Math.min(1, sum / (samples * 52));
}
