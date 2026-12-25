'use client';

import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { Inspection, ModelRegistryEntry, OrganizationSettings, Vehicle } from '../types';
import { anonymizeFrameForExport } from '../engine/frame-analyzer';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function scrubSensitive(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^"'\s,}]+/gi, '$1=[REDACTED]');
}

export function exportInspectionJSON(inspection: Inspection, vehicle?: Vehicle) {
  const payload = {
    schema: 'deuker-inspection-v1',
    exportedAt: new Date().toISOString(),
    vehicle: vehicle ?? { id: inspection.vehicleId, plate: inspection.vehiclePlate },
    inspection: {
      ...inspection,
      frames: inspection.frames.map((f) => ({
        id: f.id,
        timestampSec: f.timestampSec,
        width: f.width,
        height: f.height,
        selectionReason: f.selectionReason,
        quality: f.quality,
      })),
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `DEUKER-${inspection.vehiclePlate}-${inspection.id.slice(0, 8)}.json`);
}

export function exportInspectionCSV(inspection: Inspection) {
  const headers = [
    'damage_id',
    'plate',
    'part',
    'side',
    'category',
    'support_tier',
    'comparison_status',
    'review_status',
    'size_class',
    'detection_score',
    'timestamp_sec',
    'model_version',
    'description',
  ];
  const rows = inspection.damages.map((d) => [
    d.id,
    inspection.vehiclePlate,
    d.partLabel,
    d.side,
    d.categoryLabel,
    d.supportTier,
    d.comparisonStatus,
    d.reviewStatus,
    d.sizeClass,
    d.detectionScore.toString(),
    d.timestampSec.toFixed(2),
    d.modelVersion,
    `"${(d.description || '').replace(/"/g, '""')}"`,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `DEUKER-schades-${inspection.vehiclePlate}.csv`);
}

export async function exportInspectionPDF(
  inspection: Inspection,
  vehicle: Vehicle | undefined,
  settings: OrganizationSettings,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 16;

  const ensureSpace = (needed: number) => {
    if (y + needed > 276) {
      doc.addPage();
      y = 18;
    }
  };

  // Dark automotive header band
  doc.setFillColor(9, 10, 12);
  doc.rect(0, 0, pageW, 32, 'F');
  doc.setFillColor(255, 106, 0);
  doc.rect(0, 31, pageW, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('DEUKER', 14, 15);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(180, 188, 198);
  doc.text('Voertuiginspectierapport & Schadebewijs', 14, 22);
  doc.text(settings.organizationName, pageW - 14, 14, { align: 'right' });
  doc.text(`Inspectienr: ${inspection.id}`, pageW - 14, 21, { align: 'right' });
  doc.text(new Date(inspection.createdAt).toLocaleString('nl-NL'), pageW - 14, 27, { align: 'right' });

  y = 42;
  doc.setTextColor(20, 22, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Voertuig- en Inspectiegegevens', 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const metaRows: Array<[string, string]> = [
    ['Kenteken', inspection.vehiclePlate],
    ['Merk & Model', vehicle ? `${vehicle.make} ${vehicle.model}` : inspection.vehicleLabel],
    ['Kleur / Carrosserie', vehicle ? `${vehicle.color || 'Onbekend'} · ${vehicle.bodyType}` : inspection.vehicleBodyType],
    ['Inspectietype', inspection.inspectionType],
    ['Medewerker', inspection.inspectorName],
    ['Status', inspection.status],
    ['Scanvolledigheid', `${inspection.coverage.overallPercent}% (${inspection.coverage.mandatorySufficient}/${inspection.coverage.mandatoryTotal} verplichte onderdelen)`],
    ['Gebruikte AI-modelversie', inspection.modelVersion],
  ];

  for (const [k, v] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${k}:`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(v, 66, y);
    y += 5.5;
  }

  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Technische Samenvatting & Beperkingen', 14, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const summaryLines = doc.splitTextToSize(inspection.debugSession.technicalSummary, pageW - 28);
  doc.text(summaryLines, 14, y);
  y += summaryLines.length * 4.5 + 4;

  // Explicit distinction AI vs Human review
  doc.setFillColor(245, 246, 248);
  doc.rect(14, y, pageW - 28, 12, 'F');
  doc.setFontSize(8.5);
  doc.setTextColor(60, 66, 74);
  doc.text(
    'Onderscheid AI vs. Mens: AI-waarnemingen zijn voorstellen met indicatieve grootteklassen (zonder fysieke mm/cm-schaal). Alleen als "Bevestigd" gemarkeerde posten zijn menselijk geaccordeerd.',
    16,
    y + 5,
    { maxWidth: pageW - 32 },
  );
  y += 17;

  // Damages table
  ensureSpace(22);
  doc.setTextColor(20, 22, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`3. Waargenomen & Beoordeelde Schades (${inspection.damages.length})`, 14, y);
  y += 6;

  if (inspection.damages.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(
      inspection.status === 'failed'
        ? 'Analyse mislukt — geen betrouwbare schadeconclusie mogelijk.'
        : 'Geen schadegevallen geregistreerd binnen de geïnspecteerde onderdelen.',
      14,
      y,
    );
    y += 8;
  } else {
    for (const d of inspection.damages) {
      ensureSpace(34);
      doc.setDrawColor(220, 224, 230);
      doc.line(14, y, pageW - 14, y);
      y += 5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(`${d.partLabel} — ${d.categoryLabel} [${d.comparisonStatus}]`, 14, y);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(
        `Menselijke beoordeling: ${d.reviewStatus} | AI-score: ${Math.round(d.detectionScore * 100)}% | Grootteklasse: ${d.sizeClass} | Tijdstip: ${d.timestampSec.toFixed(1)}s`,
        14,
        y,
      );
      y += 4.5;
      const descLines = doc.splitTextToSize(`${d.description} (${d.comparisonExplanation})`, pageW - 28);
      doc.text(descLines, 14, y);
      y += descLines.length * 4 + 3;

      const frame = inspection.frames.find((f) => f.id === d.detailFrameId || f.id === d.overviewFrameId);
      if (frame?.dataUrl?.startsWith('data:image/jpeg')) {
        ensureSpace(44);
        try {
          const imgSrc = settings.blurFacesAndPlatesOnExport
            ? await anonymizeFrameForExport(frame.dataUrl)
            : frame.dataUrl;
          doc.addImage(imgSrc, 'JPEG', 14, y, 64, 38);
          if (d.referenceFrameUrl?.startsWith('data:image/jpeg')) {
            doc.addImage(d.referenceFrameUrl, 'JPEG', 84, y, 64, 38);
            doc.setFontSize(7.5);
            doc.text('Huidige opname', 14, y + 41);
            doc.text('Referentiebeeld', 84, y + 41);
          } else {
            doc.setFontSize(7.5);
            doc.text(`Bewijsframe (${d.timestampSec.toFixed(1)}s)`, 14, y + 41);
          }
          y += 46;
        } catch {
          // ignore unreadable image
        }
      }
    }
  }

  // Missing parts section
  if (inspection.coverage.missingMandatoryParts.length > 0) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('4. Onvoldoende Geïnspecteerde Verplichte Onderdelen', 14, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const missLines = doc.splitTextToSize(inspection.coverage.missingMandatoryParts.join(', '), pageW - 28);
    doc.text(missLines, 14, y);
    y += missLines.length * 4.5 + 4;
  }

  doc.save(`DEUKER-Rapport-${inspection.vehiclePlate}-${inspection.id.slice(0, 8)}.pdf`);
}

export async function exportEvidenceZip(
  inspection: Inspection,
  vehicle: Vehicle | undefined,
  anonymize: boolean,
) {
  const zip = new JSZip();
  zip.file(
    'inspection.json',
    JSON.stringify(
      {
        vehicle,
        inspection: {
          ...inspection,
          frames: inspection.frames.map((f) => ({ ...f, dataUrl: `frames/${f.id}.jpg` })),
        },
      },
      null,
      2,
    ),
  );

  const framesFolder = zip.folder('frames');
  if (framesFolder) {
    for (const f of inspection.frames) {
      const src = anonymize ? await anonymizeFrameForExport(f.dataUrl) : f.dataUrl;
      const base64 = src.split(',')[1];
      if (base64) {
        framesFolder.file(`${f.id}.jpg`, base64, { base64: true });
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `DEUKER-Bewijs-${inspection.vehiclePlate}-${inspection.id.slice(0, 8)}.zip`);
}

/**
 * Section 15: EXPORT DEBUG PACKAGE
 * Exports all 10 required diagnostic artifacts + optional anonymized evidence frames,
 * with API keys / bearer tokens scrubbed from all logs.
 */
export async function exportDebugPackageZip(params: {
  inspection: Inspection;
  models: ModelRegistryEntry[];
  includeAnonymizedFrames: boolean;
}) {
  const { inspection, models, includeAnonymizedFrames } = params;
  const dbg = inspection.debugSession;
  const zip = new JSZip();

  zip.file('debug.json', scrubSensitive(JSON.stringify(dbg, null, 2)));
  zip.file(
    'system_info.json',
    scrubSensitive(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
          platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
          camera: dbg.camera,
          system: dbg.system,
        },
        null,
        2,
      ),
    ),
  );
  zip.file('model_versions.json', JSON.stringify(models, null, 2));

  const frameCsvHeader =
    'frame_id,timestamp_sec,width,height,selection_reason,sharpness,exposure,mean_brightness,motion_blur,reflection_score,occlusion_score,effective_resolution,scene_delta,composite_score';
  const frameCsvRows = inspection.frames.map((f) =>
    [
      f.id,
      f.timestampSec.toFixed(3),
      f.width,
      f.height,
      f.selectionReason,
      f.quality.sharpness,
      f.quality.exposure,
      f.quality.meanBrightness,
      f.quality.motionBlur,
      f.quality.reflectionScore,
      f.quality.occlusionScore,
      f.quality.effectiveResolution,
      f.quality.sceneDelta,
      f.quality.compositeScore,
    ].join(','),
  );
  zip.file('frame_analysis.csv', [frameCsvHeader, ...frameCsvRows].join('\n'));
  zip.file('detections.json', scrubSensitive(JSON.stringify(inspection.damages, null, 2)));
  zip.file('rejected_detections.json', scrubSensitive(JSON.stringify(inspection.rejectedDetections, null, 2)));
  zip.file('coverage.json', JSON.stringify(inspection.coverage, null, 2));
  zip.file('comparison.json', JSON.stringify(dbg.reference, null, 2));
  zip.file(
    'performance.json',
    JSON.stringify(
      {
        processingTimeMs: dbg.system.processingTimeMs,
        avgLatencyMs: dbg.ai.avgLatencyMs,
        inferenceCalls: dbg.ai.inferenceCalls,
        analyzedFrames: dbg.ai.analyzedFrames,
        skippedFrames: dbg.ai.skippedFrames,
      },
      null,
      2,
    ),
  );
  zip.file(
    'errors.log',
    scrubSensitive(
      dbg.system.errors.length > 0
        ? dbg.system.errors.join('\n')
        : 'Geen runtime-fouten geregistreerd tijdens deze inspectie.',
    ),
  );

  if (includeAnonymizedFrames) {
    const folder = zip.folder('evidence_anonymized');
    if (folder) {
      for (const f of inspection.frames.slice(0, 8)) {
        const anon = await anonymizeFrameForExport(f.dataUrl);
        const b64 = anon.split(',')[1];
        if (b64) folder.file(`${f.id}.jpg`, b64, { base64: true });
      }
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `DEUKER-DebugPackage-${inspection.vehiclePlate}-${inspection.id.slice(0, 8)}.zip`);
}
