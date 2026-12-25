'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bug,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Plus,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { Vehicle3DModel } from '@/components/Vehicle3DModel';
import {
  exportDebugPackageZip,
  exportEvidenceZip,
  exportInspectionCSV,
  exportInspectionJSON,
  exportInspectionPDF,
} from '@/lib/export/reports';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES } from '@/lib/vehicle-catalog';
import { DamageInstance } from '@/lib/types';

type ResultTab = 'new' | 'known' | 'uncertain' | 'missing' | 'frames' | 'summary';

const INSPECTION_STATUS_LABELS: Record<string, string> = {
  completed: 'Voltooid',
  review_required: 'Controle vereist',
  failed: 'Mislukt',
  in_progress: 'Bezig',
};

const COMPARISON_STATUS_LABELS: Record<string, string> = {
  NEW_DAMAGE: 'Nieuwe schade',
  KNOWN_DAMAGE: 'Bekende schade',
  POSSIBLY_WORSENED: 'Mogelijk verergerd',
  UNCERTAIN_CHANGE: 'Onzekere verandering',
  UNEXPECTED_VISUAL_CHANGE: 'Visuele afwijking',
  POSSIBLY_REPAIRED: 'Mogelijk hersteld',
  INSUFFICIENT_EVIDENCE: 'Onvoldoende bewijs',
};

const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending: 'Te controleren',
  confirmed: 'Bevestigd',
  manual_added: 'Handmatig toegevoegd',
  rejected_no_damage: 'Afgewezen (geen schade)',
  reflection: 'Afgewezen (reflectie)',
  dirt: 'Afgewezen (vuil/water)',
  known_existing: 'Bestaande schade',
  insufficient_visibility: 'Onvoldoende zichtbaar',
};

export function ResultsScreen() {
  const {
    workspace,
    selectedInspectionId,
    setSelectedDamageId,
    setSelectedVehicleId,
    navigate,
    confirmReferenceScan,
    updateDamageReview,
    addManualDamage,
    showToast,
  } = useDeuker();

  const inspection =
    workspace.inspections.find((i) => i.id === selectedInspectionId) ?? workspace.inspections[0];

  const vehicle = inspection
    ? workspace.vehicles.find((v) => v.id === inspection.vehicleId)
    : undefined;

  const [tab, setTab] = useState<ResultTab>('new');
  const [selectedPartFilter, setSelectedPartFilter] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);

  // Manual damage form state
  const [manualPartId, setManualPartId] = useState('front_bumper');
  const [manualCategory, setManualCategory] = useState('scratch');
  const [manualDesc, setManualDesc] = useState('');
  const [manualSize, setManualSize] = useState<DamageInstance['sizeClass']>('klein');
  const [manualFrameIdx, setManualFrameIdx] = useState(0);

  const grouped = useMemo(() => {
    if (!inspection) return { newDamages: [], knownDamages: [], uncertainDamages: [] };
    const filtered = selectedPartFilter
      ? inspection.damages.filter(
          (d) => d.partId === selectedPartFilter || d.partId.startsWith(selectedPartFilter),
        )
      : inspection.damages;

    return {
      newDamages: filtered.filter(
        (d) => d.comparisonStatus === 'NEW_DAMAGE' || d.comparisonStatus === 'POSSIBLY_WORSENED',
      ),
      knownDamages: filtered.filter((d) => d.comparisonStatus === 'KNOWN_DAMAGE'),
      uncertainDamages: filtered.filter(
        (d) =>
          d.comparisonStatus === 'UNCERTAIN_CHANGE' ||
          d.comparisonStatus === 'UNEXPECTED_VISUAL_CHANGE' ||
          d.comparisonStatus === 'POSSIBLY_REPAIRED' ||
          d.comparisonStatus === 'INSUFFICIENT_EVIDENCE',
      ),
    };
  }, [inspection, selectedPartFilter]);

  if (!inspection) {
    return (
      <div className="max-w-xl mx-auto rounded-xl border border-white/10 bg-[#141619] p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Nog geen inspectieresultaten</h2>
        <p className="text-sm text-[#9198A1]">
          Voer eerst een live voertuigscan of video-analyse uit om resultaten, 3D-dekking en rapporten
          te bekijken.
        </p>
        <button
          type="button"
          onClick={() => navigate('plate-scanner')}
          className="rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-sm font-semibold text-white"
        >
          Nieuwe inspectie starten
        </button>
      </div>
    );
  }

  const handleExport = async (kind: 'pdf' | 'zip' | 'debug') => {
    setExporting(kind);
    try {
      if (kind === 'pdf') {
        await exportInspectionPDF(inspection, vehicle, workspace.settings);
        showToast('PDF-rapport gedownload.');
      } else if (kind === 'zip') {
        await exportEvidenceZip(inspection, vehicle, workspace.settings.blurFacesAndPlatesOnExport);
        showToast('ZIP-bewijspakket gedownload.');
      } else {
        await exportDebugPackageZip({
          inspection,
          models: workspace.models,
          includeAnonymizedFrames: true,
        });
        showToast('EXPORT DEBUG PACKAGE (10 diagnostische bestanden) gedownload.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Exporteren mislukt.');
    } finally {
      setExporting(null);
    }
  };

  const openDamage = (damageId: string) => {
    setSelectedDamageId(damageId);
    navigate('damage-detail');
  };

  const renderDamageList = (items: DamageInstance[], emptyText: string) => {
    if (items.length === 0) {
      return (
        <div className="p-6 text-center text-xs text-[#9198A1] border border-dashed border-white/10 rounded-xl">
          {emptyText}
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {items.map((d) => {
          const frame = inspection.frames.find(
            (f) => f.id === d.detailFrameId || f.id === d.overviewFrameId,
          );
          return (
            <div
              key={d.id}
              className="rounded-xl border border-white/10 bg-[#090A0C] p-3.5 sm:p-4 flex flex-col sm:flex-row gap-4"
            >
              {frame && (
                <button
                  type="button"
                  onClick={() => openDamage(d.id)}
                  className="relative w-full sm:w-44 h-32 rounded-lg overflow-hidden border border-white/10 shrink-0 bg-black flex items-center justify-center group"
                >
                  <div className="relative inline-block max-w-full max-h-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={frame.dataUrl}
                      alt={`${d.partLabel} ${d.categoryLabel}`}
                      className="block max-h-32 max-w-full w-auto h-auto"
                    />
                    <div
                      className="absolute border-2 border-[#FF6A00] bg-[#FF6A00]/15 pointer-events-none"
                      style={{
                        left: `${d.bbox.x * 100}%`,
                        top: `${d.bbox.y * 100}%`,
                        width: `${d.bbox.width * 100}%`,
                        height: `${d.bbox.height * 100}%`,
                      }}
                    />
                  </div>
                  <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-white">
                    {d.timestampSec.toFixed(1)}s
                  </span>
                </button>
              )}

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => openDamage(d.id)}
                      className="text-sm font-semibold text-white hover:text-[#FF6A00] text-left"
                    >
                      {d.partLabel} · {d.categoryLabel}
                    </button>
                    <div className="text-[11px] text-[#9198A1] mt-0.5">
                      <span className="text-white/90 font-medium">
                        {COMPARISON_STATUS_LABELS[d.comparisonStatus] || d.comparisonStatus}
                      </span>{' '}
                      · Zekerheid <span className="font-mono text-white">{Math.round(d.detectionScore * 100)}%</span> · Grootte:{' '}
                      {d.sizeClass}
                    </div>
                  </div>
                  <div
                    className={`text-xs font-medium ${
                      d.reviewStatus === 'confirmed' || d.reviewStatus === 'manual_added'
                        ? 'text-[#22C55E]'
                        : d.reviewStatus === 'rejected_no_damage' ||
                            d.reviewStatus === 'reflection' ||
                            d.reviewStatus === 'dirt'
                          ? 'text-[#9198A1] line-through'
                          : 'text-[#F59E0B]'
                    }`}
                  >
                    {REVIEW_STATUS_LABELS[d.reviewStatus] || d.reviewStatus}
                  </div>
                </div>

                <p className="text-xs text-[#E2E8F0] leading-relaxed">{d.description}</p>
                <p className="text-[11px] text-[#9198A1]">{d.comparisonExplanation}</p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openDamage(d.id)}
                    className="rounded-md bg-[#FF6A00] hover:bg-[#e85f00] px-3 py-1.5 text-xs font-semibold text-white min-h-[36px]"
                  >
                    Bewijs & video bekijken
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDamageReview(inspection.id, d.id, { reviewStatus: 'confirmed' })
                    }
                    className="rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 hover:bg-[#22C55E]/20 px-2.5 py-1.5 text-xs text-[#86EFAC] min-h-[36px]"
                  >
                    Bevestig schade
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDamageReview(inspection.id, d.id, { reviewStatus: 'rejected_no_damage' })
                    }
                    className="rounded-md border border-white/15 bg-[#141619] hover:bg-white/5 px-2.5 py-1.5 text-xs text-[#9198A1] hover:text-white min-h-[36px]"
                  >
                    Geen schade
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDamageReview(inspection.id, d.id, { reviewStatus: 'reflection' })
                    }
                    className="rounded-md border border-white/15 bg-[#141619] hover:bg-white/5 px-2.5 py-1.5 text-xs text-[#9198A1] hover:text-white min-h-[36px]"
                  >
                    Reflectie
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top header + actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold font-display text-white">
              Inspectieresultaat · {inspection.vehiclePlate}
            </h1>
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                inspection.status === 'failed'
                  ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                  : inspection.status === 'review_required'
                    ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FDE68A]'
                    : 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]'
              }`}
            >
              {INSPECTION_STATUS_LABELS[inspection.status] || inspection.status}
            </span>
          </div>
          <p className="text-xs text-[#9198A1] mt-1">
            {inspection.vehicleLabel} · {new Date(inspection.createdAt).toLocaleString('nl-NL')} ·
            Model: <span className="font-mono text-white">{inspection.modelVersion}</span> · Dekking:{' '}
            <span className="font-mono text-white">{inspection.coverage.overallPercent}%</span> (
            {inspection.coverage.mandatorySufficient}/{inspection.coverage.mandatoryTotal} verplichte delen)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => confirmReferenceScan(inspection.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] hover:bg-[#1ea851] text-[#090A0C] font-semibold text-xs px-3.5 py-2.5 min-h-[42px]"
          >
            <ShieldCheck className="w-4 h-4" />
            Referentie bevestigen & opslaan
          </button>
          <button
            type="button"
            onClick={() => setShowManualModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141619] hover:bg-white/5 text-white text-xs font-medium px-3.5 py-2.5 min-h-[42px]"
          >
            <Plus className="w-4 h-4 text-[#FF6A00]" />
            Handmatig schade toevoegen
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedVehicleId(inspection.vehicleId);
              navigate('live-scanner');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141619] hover:bg-white/5 text-white text-xs font-medium px-3.5 py-2.5 min-h-[42px]"
          >
            <RotateCcw className="w-4 h-4" />
            Opnieuw testen
          </button>
        </div>
      </div>

      {/* Honest Failure or Partial Scan Warning */}
      {inspection.status === 'failed' && (
        <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4 flex items-start gap-3 text-xs text-[#FCA5A5]">
          <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-white">
              Inspectie mislukt — geen geldige schadeconclusie mogelijk
            </div>
            <p>{inspection.failureReason}</p>
          </div>
        </div>
      )}

      {inspection.modelVersion === 'deuker-local-cv-1.0' && inspection.status !== 'failed' && (
        <div className="rounded-xl border border-[#3B82F6]/40 bg-[#3B82F6]/10 p-4 flex items-start gap-3 text-xs text-[#BFDBFE]">
          <CheckCircle2 className="w-5 h-5 text-[#3B82F6] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-white">
              Geanalyseerd met DEUKER Eigen CV-Engine (100% lokaal · zonder externe AI)
            </div>
            <p>
              Krassen, deukdipolen en lakafwijkingen zijn direct op de pixels in uw browser gedetecteerd
              zonder API-key of kosten. Wijs specifieke voertuigonderdelen handmatig toe of gebruik de
              optionele gratis Gemini Helium-modus voor automatische onderdeelherkenning.
            </p>
          </div>
        </div>
      )}

      {inspection.coverage.isPartialScan && inspection.status !== 'failed' && (
        <div className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 p-4 flex items-start gap-3 text-xs text-[#FDE68A]">
          <AlertTriangle className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-white">Gedeeltelijke scan gedetecteerd</div>
            <p>
              {inspection.coverage.partialScanReason} Niet-geïnspecteerde onderdelen zijn grijs
              gemarkeerd in het 3D-sjabloon en worden nooit als &ldquo;schadevrij&rdquo; gerapporteerd.
            </p>
          </div>
        </div>
      )}

      {/* Interactive 3D Vehicle Coverage Viewer */}
      <div className="space-y-2">
        <Vehicle3DModel
          bodyType={inspection.vehicleBodyType}
          parts={inspection.coverage.parts}
          selectedPartId={selectedPartFilter}
          onSelectPart={(meshKey) =>
            setSelectedPartFilter((prev) => (prev === meshKey ? null : meshKey))
          }
        />
        {selectedPartFilter && (
          <div className="flex items-center justify-between rounded-lg border border-[#FF6A00]/40 bg-[#FF6A00]/10 px-3 py-2 text-xs text-white">
            <span>Filter actief op 3D-onderdeel: {selectedPartFilter}</span>
            <button
              type="button"
              onClick={() => setSelectedPartFilter(null)}
              className="text-[#FF6A00] hover:underline"
            >
              Filter wissen
            </button>
          </div>
        )}
      </div>

      {/* Export Bar */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#9198A1]">
          Exporteer bewijs & diagnostiek (privacy-blur export:{' '}
          <strong className="text-white">
            {workspace.settings.blurFacesAndPlatesOnExport ? 'AAN' : 'UIT'}
          </strong>
          )
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-3 py-2 text-xs font-semibold text-white min-h-[38px]"
          >
            <FileText className="w-3.5 h-3.5" />
            {exporting === 'pdf' ? 'Maken...' : 'PDF Rapport'}
          </button>
          <button
            type="button"
            onClick={() => exportInspectionJSON(inspection, vehicle)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3 py-2 text-xs text-white min-h-[38px]"
          >
            <FileJson className="w-3.5 h-3.5" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => exportInspectionCSV(inspection)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3 py-2 text-xs text-white min-h-[38px]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport('zip')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3 py-2 text-xs text-white min-h-[38px]"
          >
            <Archive className="w-3.5 h-3.5" />
            {exporting === 'zip' ? 'Inpakken...' : 'ZIP Bewijs'}
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport('debug')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF6A00]/40 bg-[#FF6A00]/10 hover:bg-[#FF6A00]/20 px-3 py-2 text-xs font-medium text-[#FF6A00] min-h-[38px]"
          >
            <Bug className="w-3.5 h-3.5" />
            {exporting === 'debug' ? 'Exporteren...' : 'EXPORT DEBUG PACKAGE'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
        <div className="flex overflow-x-auto border-b border-white/10">
          {(
            [
              { id: 'new', label: `Nieuwe schade (${grouped.newDamages.length})` },
              { id: 'known', label: `Bekende schade (${grouped.knownDamages.length})` },
              { id: 'uncertain', label: `Onzeker / Verandering (${grouped.uncertainDamages.length})` },
              {
                id: 'missing',
                label: `Ontbrekende delen (${inspection.coverage.missingMandatoryParts.length})`,
              },
              { id: 'frames', label: `Frames (${inspection.frames.length})` },
              { id: 'summary', label: 'Technische samenvatting' },
            ] as Array<{ id: ResultTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-3 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-[#FF6A00] text-white bg-white/[0.02]'
                  : 'border-transparent text-[#9198A1] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-5">
          {tab === 'new' &&
            renderDamageList(
              grouped.newDamages,
              'Geen nieuwe of verergerde beschadigingen binnen de geselecteerde onderdelen.',
            )}

          {tab === 'known' &&
            renderDamageList(
              grouped.knownDamages,
              'Geen bekende schades gekoppeld vanuit een eerdere referentiescan.',
            )}

          {tab === 'uncertain' &&
            renderDamageList(
              grouped.uncertainDamages,
              'Geen onzekere of onverwachte visuele veranderingen geregistreerd.',
            )}

          {tab === 'missing' && (
            <div className="space-y-4">
              <p className="text-xs text-[#9198A1]">
                Onderstaande verplichte onderdelen voldeden niet aan de gewogen kwaliteitsnorm (&ge;
                60%) of harde drempels (scherpte, resolutie, zichtbaarheid, belichting).
              </p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {inspection.coverage.parts
                  .filter((p) => !p.meetsHardMinimums)
                  .map((p) => (
                    <div
                      key={p.partId}
                      className="rounded-lg border border-white/10 bg-[#090A0C] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{p.label}</span>
                        <span className="font-mono text-[#F59E0B]">{p.weightedScore}%</span>
                      </div>
                      <div className="text-[11px] text-[#9198A1]">
                        {p.missingReason || 'Niet vastgelegd'}
                      </div>
                    </div>
                  ))}
              </div>
              {inspection.coverage.missingMandatoryParts.length === 0 && (
                <div className="flex items-center gap-2 text-xs text-[#22C55E]">
                  <CheckCircle2 className="w-4 h-4" />
                  Alle verplichte onderdelen voldoen aan de minimumnorm.
                </div>
              )}
            </div>
          )}

          {tab === 'frames' && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {inspection.frames.map((f) => (
                <div
                  key={f.id}
                  className="rounded-xl border border-white/10 bg-[#090A0C] overflow-hidden"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={f.dataUrl}
                    alt={`Frame ${f.timestampSec}s`}
                    className="w-full h-40 object-cover"
                  />
                  <div className="p-3 text-[11px] font-mono text-[#9198A1] space-y-1 tabular-nums">
                    <div className="flex justify-between text-white">
                      <span>t = {f.timestampSec.toFixed(2)}s</span>
                      <span>{f.selectionReason}</span>
                    </div>
                    <div>
                      Scherpte {Math.round(f.quality.sharpness * 100)}% · Belichting{' '}
                      {Math.round(f.quality.exposure * 100)}% · Reflectie{' '}
                      {Math.round(f.quality.reflectionScore * 100)}%
                    </div>
                    {f.detectedParts && f.detectedParts.length > 0 && (
                      <div className="text-[10px] text-[#9198A1] truncate">
                        Delen: {f.detectedParts.join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'summary' && (
            <div className="space-y-4">
              <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-[#090A0C] p-4 text-xs text-[#E2E8F0] font-sans leading-relaxed">
                {inspection.debugSession.technicalSummary}
              </pre>
              {inspection.rejectedDetections.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-white">
                    Uitgefilterde ruis / samengevoegde duplicaten ({inspection.rejectedDetections.length})
                  </h3>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {inspection.rejectedDetections.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-lg border border-white/5 bg-[#090A0C] px-3 py-2 text-[11px] text-[#9198A1] flex justify-between gap-3"
                      >
                        <span>
                          <strong className="text-white">{r.reason}</strong> — {r.explanation}
                        </span>
                        <span className="font-mono shrink-0">{r.timestampSec.toFixed(1)}s</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleExport('debug')}
                  className="inline-flex items-center gap-1.5 text-xs text-[#FF6A00] hover:underline"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download volledig debugpakket (.zip)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Manual Damage Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#141619] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Handmatig schade toevoegen</h2>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-1.5 text-[#9198A1] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[#9198A1] mb-1">Onderdeel</label>
                <select
                  value={manualPartId}
                  onChange={(e) => setManualPartId(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white"
                >
                  {ALL_VEHICLE_PARTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#9198A1] mb-1">Schadecategorie</label>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white"
                >
                  {DAMAGE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#9198A1] mb-1">Indicatieve grootte</label>
                <select
                  value={manualSize}
                  onChange={(e) => setManualSize(e.target.value as DamageInstance['sizeClass'])}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white"
                >
                  <option value="klein">Klein</option>
                  <option value="middelgroot">Middelgroot</option>
                  <option value="groot">Groot</option>
                  <option value="onbekend">Onbekend</option>
                </select>
              </div>
              <div>
                <label className="block text-[#9198A1] mb-1">Bewijsframe</label>
                <select
                  value={manualFrameIdx}
                  onChange={(e) => setManualFrameIdx(Number(e.target.value))}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white"
                >
                  {inspection.frames.map((f, i) => (
                    <option key={f.id} value={i}>
                      Frame {i + 1} (t = {f.timestampSec.toFixed(1)}s)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[#9198A1] mb-1">Omschrijving</label>
              <textarea
                rows={3}
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="Beschrijf de waargenomen schade en locatie..."
                className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white focus:border-[#FF6A00] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-lg border border-white/15 px-4 py-2 text-xs text-[#9198A1] hover:text-white"
              >
                Annuleren
              </button>
              <button
                type="button"
                onClick={() => {
                  const frame = inspection.frames[manualFrameIdx] ?? inspection.frames[0];
                  addManualDamage(inspection.id, {
                    partId: manualPartId,
                    category: manualCategory,
                    description: manualDesc,
                    frameId: frame?.id || 'manual',
                    timestampSec: frame?.timestampSec ?? 0,
                    bbox: { x: 0.32, y: 0.32, width: 0.28, height: 0.24 },
                    sizeClass: manualSize,
                  });
                  setManualDesc('');
                  setShowManualModal(false);
                }}
                className="rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2 text-xs font-semibold text-white"
              >
                Toevoegen aan inspectie
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
