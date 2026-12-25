'use client';

import React, { useEffect, useState } from 'react';
import {
  Bug,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Lock,
  Shield,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { exportDebugPackageZip } from '@/lib/export/reports';
import { getStorageEstimateMb } from '@/lib/storage/idb';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES, getPartLabel } from '@/lib/vehicle-catalog';

type AdminTab = 'debug' | 'models' | 'annotations' | 'privacy' | 'users';

export function AdminScreen() {
  const {
    workspace,
    session,
    setActiveModel,
    updateSettings,
    purgeExpiredData,
    deleteAnnotation,
    showToast,
  } = useDeuker();

  const [tab, setTab] = useState<AdminTab>('debug');
  const [selectedDebugInspId, setSelectedDebugInspId] = useState<string>(
    workspace.inspections[0]?.id ?? '',
  );
  const [storageInfo, setStorageInfo] = useState<{ usedMb: number | null; quotaMb: number | null }>({
    usedMb: null,
    quotaMb: null,
  });
  const [includeAnonFrames, setIncludeAnonFrames] = useState(true);
  const [exportingDebug, setExportingDebug] = useState(false);

  useEffect(() => {
    void getStorageEstimateMb().then(setStorageInfo);
  }, [workspace.inspections.length]);

  const debugInspection =
    workspace.inspections.find((i) => i.id === selectedDebugInspId) ?? workspace.inspections[0];

  const handleExportDebug = async () => {
    if (!debugInspection) return;
    setExportingDebug(true);
    try {
      await exportDebugPackageZip({
        inspection: debugInspection,
        models: workspace.models,
        includeAnonymizedFrames: includeAnonFrames,
      });
      showToast('EXPORT DEBUG PACKAGE gedownload (10 bestanden + geanonimiseerde frames).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export mislukt.');
    } finally {
      setExportingDebug(false);
    }
  };

  const exportAnnotationsDataset = (format: 'json' | 'yolo') => {
    const allowed = workspace.annotations.filter((a) => a.consentGranted);
    if (allowed.length === 0) {
      showToast('Geen annotaties met geldige trainingstoestemming beschikbaar om te exporteren.');
      return;
    }

    let content = '';
    let filename = '';
    let mime = 'application/json';

    if (format === 'json') {
      content = JSON.stringify(
        {
          schema: 'deuker-training-dataset-v1',
          exportedAt: new Date().toISOString(),
          count: allowed.length,
          annotations: allowed.map((a) => ({
            ...a,
            frameDataUrl: undefined,
          })),
        },
        null,
        2,
      );
      filename = `deuker-annotations-${Date.now()}.json`;
    } else {
      const catIndex = new Map(DAMAGE_CATEGORIES.map((c, idx) => [c.id, idx]));
      content = allowed
        .map((a) => {
          const cls = a.isHardNegative ? -1 : catIndex.get(a.category) ?? 0;
          const cx = (a.bbox.x + a.bbox.width / 2).toFixed(6);
          const cy = (a.bbox.y + a.bbox.height / 2).toFixed(6);
          return `# ${a.frameId} ${a.partId} ${a.isHardNegative ? 'HARD_NEGATIVE' : a.category}\n${cls} ${cx} ${cy} ${a.bbox.width.toFixed(6)} ${a.bbox.height.toFixed(6)}`;
        })
        .join('\n');
      filename = `deuker-yolo-labels-${Date.now()}.txt`;
      mime = 'text/plain;charset=utf-8';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Dataset geëxporteerd (${allowed.length} gelabelde records).`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-display text-white">Beheerpaneel & Debugcenter</h1>
          <p className="text-xs text-[#9198A1]">
            Beheer modelversies, annotaties, AVG/GDPR-privacyinstellingen, opslag en diepgaande
            inspectiediagnostiek.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#141619] px-3 py-2 text-xs text-white cursor-pointer">
          <input
            type="checkbox"
            checked={workspace.settings.developerMode}
            onChange={(e) => updateSettings({ developerMode: e.target.checked })}
            className="accent-[#FF6A00]"
          />
          <span>Developer Mode (live scanner-overlay)</span>
        </label>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex overflow-x-auto gap-2 border-b border-white/10 pb-2">
        {(
          [
            { id: 'debug', label: 'Debugcenter', icon: Bug },
            { id: 'models', label: 'Modelbeheer', icon: Cpu },
            { id: 'annotations', label: `Annotatie (${workspace.annotations.length})`, icon: Tag },
            { id: 'privacy', label: 'Privacy & Opslag', icon: Lock },
            { id: 'users', label: 'Gebruikers & Auditlog', icon: Users },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap min-h-[40px] ${
              tab === t.id
                ? 'bg-[#FF6A00] text-white'
                : 'border border-white/10 bg-[#141619] text-[#9198A1] hover:text-white'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DEBUG CENTER (Section 15) */}
      {tab === 'debug' && (
        <div className="space-y-4">
          {!debugInspection ? (
            <div className="rounded-xl border border-white/10 bg-[#141619] p-8 text-center text-xs text-[#9198A1]">
              Voer eerst een inspectie uit om live camera-, AI-, framekwaliteits- en referentietelemetrie te bekijken of een Debug Package te exporteren.
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-white/10 bg-[#141619] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <select
                    value={debugInspection.id}
                    onChange={(e) => setSelectedDebugInspId(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-xs text-white"
                  >
                    {workspace.inspections.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.vehiclePlate} · {new Date(i.createdAt).toLocaleString('nl-NL')} ({i.status})
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-2 text-xs text-[#9198A1]">
                    <input
                      type="checkbox"
                      checked={includeAnonFrames}
                      onChange={(e) => setIncludeAnonFrames(e.target.checked)}
                      className="accent-[#FF6A00]"
                    />
                    Inclusief geanonimiseerde frames
                  </label>
                </div>

                <button
                  type="button"
                  disabled={exportingDebug}
                  onClick={() => void handleExportDebug()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
                >
                  <Download className="w-4 h-4" />
                  {exportingDebug ? 'Exporteren...' : 'EXPORT DEBUG PACKAGE'}
                </button>
              </div>

              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                {/* Camera & Device */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">1. Camera & Hardware</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1]">
                    <div>Bron: <span className="text-white">{debugInspection.debugSession.camera.activeCameraLabel}</span></div>
                    <div>Resolutie: <span className="text-white">{debugInspection.debugSession.camera.resolution}</span></div>
                    <div>FPS: <span className="text-white">{debugInspection.debugSession.camera.actualFps}</span></div>
                    <div>MIME: <span className="text-white">{debugInspection.debugSession.camera.mimeType}</span></div>
                    <div>Zaklamp: <span className="text-white">{debugInspection.debugSession.camera.torchSupported ? 'Ja' : 'Nee'}</span></div>
                    <div>
                      WebGPU: {debugInspection.debugSession.camera.deviceCapabilities.webGpu ? 'Ja' : 'Nee'} ·
                      WebCodecs: {debugInspection.debugSession.camera.deviceCapabilities.webCodecs ? 'Ja' : 'Nee'} ·
                      iOS: {debugInspection.debugSession.camera.deviceCapabilities.isIOS ? 'Ja' : 'Nee'}
                    </div>
                  </div>
                </div>

                {/* AI & Inference */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">2. AI & Inferentie</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1]">
                    <div>Model: <span className="text-white">{debugInspection.debugSession.ai.modelVersion}</span></div>
                    <div>Gem. latency: <span className="text-white">{debugInspection.debugSession.ai.avgLatencyMs} ms</span></div>
                    <div>Frames geanalyseerd: <span className="text-white">{debugInspection.debugSession.ai.analyzedFrames}</span></div>
                    <div>Overgeslagen frames: <span className="text-white">{debugInspection.debugSession.ai.skippedFrames}</span></div>
                    <div>Ruwe detecties: <span className="text-white">{debugInspection.debugSession.ai.detectionsBeforeFiltering}</span></div>
                    <div>Na deduplicatie/filter: <span className="text-white">{debugInspection.debugSession.ai.detectionsAfterFiltering}</span></div>
                  </div>
                </div>

                {/* Image Quality */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">3. Gemeten Beeldkwaliteit</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1] tabular-nums">
                    <div>Scherpte: <span className="text-white">{Math.round(debugInspection.debugSession.imageQuality.avgSharpness * 100)}%</span></div>
                    <div>Belichting: <span className="text-white">{Math.round(debugInspection.debugSession.imageQuality.avgExposure * 100)}%</span></div>
                    <div>Motion blur: <span className="text-white">{Math.round(debugInspection.debugSession.imageQuality.avgMotionBlur * 100)}%</span></div>
                    <div>Reflectie: <span className="text-white">{Math.round(debugInspection.debugSession.imageQuality.avgReflection * 100)}%</span></div>
                    <div>Effectieve resolutie: <span className="text-white">{Math.round(debugInspection.debugSession.imageQuality.avgEffectiveResolution * 100)}%</span></div>
                  </div>
                </div>

                {/* Tracking & Coverage */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">4. Voertuigtracking & Dekking</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1]">
                    <div>Dekking: <span className="text-white">{debugInspection.debugSession.tracking.scanCoveragePercent}%</span></div>
                    <div>Gedeeltelijke scan: <span className="text-white">{debugInspection.debugSession.tracking.isPartialScan ? 'Ja' : 'Nee'}</span></div>
                    <div>Herkende zijden: <span className="text-white">{debugInspection.debugSession.tracking.recognizedSides.join(', ') || 'geen'}</span></div>
                    <div>Ontbrekende delen: <span className="text-white">{debugInspection.debugSession.tracking.missingMandatoryParts.length}</span></div>
                  </div>
                </div>

                {/* Reference Comparison */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">5. Referentievergelijking</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1]">
                    <div>Referentie gevonden: <span className="text-white">{debugInspection.debugSession.reference.previousInspectionFound ? `Ja (v${debugInspection.debugSession.reference.referenceVersion})` : 'Nee'}</span></div>
                    <div>Bekende schades gekoppeld: <span className="text-white">{debugInspection.debugSession.reference.matchedKnownCount}</span></div>
                    <div>Nieuwe kandidaten: <span className="text-white">{debugInspection.debugSession.reference.newChangeCandidates}</span></div>
                    <div>Mislukte vergelijkingen: <span className="text-white">{debugInspection.debugSession.reference.failedComparisons.length}</span></div>
                  </div>
                </div>

                {/* System & Performance */}
                <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-2">
                  <div className="font-semibold text-white">6. Systeem & Fouten</div>
                  <div className="space-y-1 font-mono text-[11px] text-[#9198A1]">
                    <div>Verwerkingstijd: <span className="text-white">{debugInspection.debugSession.system.processingTimeMs} ms</span></div>
                    <div>Opslag gebruikt: <span className="text-white">{debugInspection.debugSession.system.storageUsedMb ?? '—'} MB</span></div>
                    <div>JS Heap: <span className="text-white">{debugInspection.debugSession.system.memoryUsedMb ?? '—'} MB</span></div>
                    <div>Fouten: <span className={debugInspection.debugSession.system.errors.length ? 'text-[#EF4444]' : 'text-[#22C55E]'}>{debugInspection.debugSession.system.errors.length}</span></div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: MODEL REGISTRY */}
      {tab === 'models' && (
        <div className="space-y-3">
          {workspace.models.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                m.active ? 'border-[#FF6A00] bg-[#141619]' : 'border-white/10 bg-[#141619]'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-sm font-semibold text-white">{m.name}</span>
                  <span className="text-[11px] font-mono text-[#FF6A00] uppercase">
                    [{m.stage}]
                  </span>
                  {m.requiresPaidKey && (
                    <span className="text-[11px] font-mono text-[#F59E0B]">
                      Betaalde API-sleutel vereist
                    </span>
                  )}
                </div>
                <div className="text-xs font-mono text-[#9198A1]">
                  Versie: {m.version} · Provider: {m.provider}
                </div>
                <p className="text-xs text-[#9198A1]">{m.notes}</p>
              </div>

              <div className="shrink-0">
                {m.active ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#22C55E]">
                    <CheckCircle2 className="w-4 h-4" /> Actief
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={m.id === 'deuker-deep-research-agent' || m.id === 'deuker-python-yolo11-onnx'}
                    onClick={() => setActiveModel(m.id)}
                    className="rounded-lg border border-white/15 bg-[#090A0C] hover:border-[#FF6A00] disabled:opacity-40 px-3.5 py-2 text-xs font-medium text-white"
                  >
                    Activeer / Rollback
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: ANNOTATION STUDIO */}
      {tab === 'annotations' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#141619] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#9198A1]">
              Gelabelde voorbeelden en hard negatives uit menselijke review ({workspace.annotations.length} totaal,{' '}
              {workspace.annotations.filter((a) => a.consentGranted).length} met trainingstoestemming).
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => exportAnnotationsDataset('json')}
                className="rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-3.5 py-2 text-xs font-semibold text-white"
              >
                Exporteer JSON
              </button>
              <button
                type="button"
                onClick={() => exportAnnotationsDataset('yolo')}
                className="rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3.5 py-2 text-xs text-white"
              >
                Exporteer YOLO (.txt)
              </button>
            </div>
          </div>

          {workspace.annotations.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#141619] p-8 text-center text-xs text-[#9198A1]">
              Nog geen annotaties opgeslagen. Open een schadegeval via Resultaten → Bewijs & video om
              een positief voorbeeld of hard negative (reflectie, waterdruppel, bandenletters) op te slaan.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {workspace.annotations.map((ann) => (
                <div
                  key={ann.id}
                  className="rounded-xl border border-white/10 bg-[#141619] overflow-hidden text-xs"
                >
                  {ann.frameDataUrl && (
                    <div className="relative h-36 bg-black">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={ann.frameDataUrl}
                        alt={ann.partId}
                        className="w-full h-full object-cover"
                      />
                      <div
                        className={`absolute border-2 ${ann.isHardNegative ? 'border-[#F59E0B]' : 'border-[#22C55E]'}`}
                        style={{
                          left: `${ann.bbox.x * 100}%`,
                          top: `${ann.bbox.y * 100}%`,
                          width: `${ann.bbox.width * 100}%`,
                          height: `${ann.bbox.height * 100}%`,
                        }}
                      />
                    </div>
                  )}
                  <div className="p-3 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-white">
                        {getPartLabel(ann.partId)} · {ann.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteAnnotation(ann.id)}
                        className="text-[#9198A1] hover:text-[#EF4444]"
                        aria-label="Verwijder annotatie"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="text-[11px] text-[#9198A1]">
                      {ann.isHardNegative ? `Hard negative (${ann.hardNegativeReason || 'ruis'})` : 'Positieve schade'} ·
                      Toestemming: {ann.consentGranted ? 'Ja' : 'Nee'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PRIVACY & STORAGE (Section 20) */}
      {tab === 'privacy' && (
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Shield className="w-4 h-4 text-[#FF6A00]" />
              AVG / GDPR Privacy-instellingen
            </div>

            <div>
              <label className="block text-[#9198A1] mb-1">Organisatienaam (op PDF-rapporten)</label>
              <input
                type="text"
                value={workspace.settings.organizationName}
                onChange={(e) => updateSettings({ organizationName: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-[#9198A1] mb-1">Bewaartermijn inspecties (dagen)</label>
              <input
                type="number"
                min={7}
                max={1825}
                value={workspace.settings.retentionDays}
                onChange={(e) => updateSettings({ retentionDays: Math.max(7, Number(e.target.value) || 180) })}
                className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white font-mono"
              />
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={workspace.settings.allowExternalAi}
                onChange={(e) => updateSettings({ allowExternalAi: e.target.checked })}
                className="mt-0.5 accent-[#FF6A00]"
              />
              <span>
                <strong className="text-white block">Externe AI-verwerking toestaan (Gemini server-side)</strong>
                <span className="text-[#9198A1]">
                  Indien uitgeschakeld draait de volledige ingebouwde DEUKER Eigen CV-schadedetectie 100% lokaal in de browser (zonder API-key of kosten).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={workspace.settings.blurFacesAndPlatesOnExport}
                onChange={(e) => updateSettings({ blurFacesAndPlatesOnExport: e.target.checked })}
                className="mt-0.5 accent-[#FF6A00]"
              />
              <span>
                <strong className="text-white block">Privacy-anonimisatie op PDF/ZIP-exports</strong>
                <span className="text-[#9198A1]">
                  Past automatische blur-zone en privacy-watermerk toe bij het exporteren van bewijsframes.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={workspace.settings.trainingConsentEnabled}
                onChange={(e) => updateSettings({ trainingConsentEnabled: e.target.checked })}
                className="mt-0.5 accent-[#FF6A00]"
              />
              <span>
                <strong className="text-white block">Expliciete toestemming voor dataset-export</strong>
                <span className="text-[#9198A1]">
                  Zonder deze schakelaar mogen annotaties nooit worden opgenomen in trainingsdatasets.
                </span>
              </span>
            </label>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Database className="w-4 h-4 text-[#FF6A00]" />
              Lokale Opslag & Retentie
            </div>
            <div className="rounded-lg border border-white/10 bg-[#090A0C] p-4 space-y-2 font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#9198A1]">IndexedDB verbruik</span>
                <span className="text-white">{storageInfo.usedMb !== null ? `${storageInfo.usedMb} MB` : 'Onbekend'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9198A1]">Browserquotum</span>
                <span className="text-white">{storageInfo.quotaMb !== null ? `${storageInfo.quotaMb} MB` : 'Onbekend'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9198A1]">Inspecties opgeslagen</span>
                <span className="text-white">{workspace.inspections.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9198A1]">Voertuigdossiers</span>
                <span className="text-white">{workspace.vehicles.length}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void purgeExpiredData()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 px-4 py-2.5 text-xs font-semibold text-[#FCA5A5]"
            >
              <Trash2 className="w-4 h-4" />
              Verlopen inspecties (&gt; {workspace.settings.retentionDays} dagen) opschonen
            </button>
          </div>
        </div>
      )}

      {/* TAB 5: USERS & AUDIT LOG */}
      {tab === 'users' && (
        <div className="grid lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#141619] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Actieve sessie & rollenmodel</h2>
            <div className="rounded-lg border border-white/10 bg-[#090A0C] p-3.5 space-y-1">
              <div className="font-semibold text-white">{session?.displayName}</div>
              <div className="text-[#9198A1]">{session?.email}</div>
              <div className="font-mono text-[#FF6A00]">
                Rol: {session?.role} · Modus: {session?.mode}
              </div>
            </div>
            <div className="space-y-1.5 text-[#9198A1]">
              <div><strong className="text-white">Beheerder:</strong> Volledige toegang, modelbeheer, privacy en Testlab.</div>
              <div><strong className="text-white">Vlootmanager:</strong> Dossiers, referentiebevestiging, rapporten en reviews.</div>
              <div><strong className="text-white">Inspecteur:</strong> Scannen, uploaden en schadebeoordeling.</div>
              <div><strong className="text-white">Lezer:</strong> Alleen-lezen inzage in rapporten en dossiers.</div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 font-semibold text-sm text-white">
              Auditlog ({workspace.auditLogs.length} gebeurtenissen)
            </div>
            {workspace.auditLogs.length === 0 ? (
              <div className="p-6 text-center text-[#9198A1]">Nog geen auditgebeurtenissen.</div>
            ) : (
              <div className="divide-y divide-white/5 max-h-96 overflow-y-auto">
                {workspace.auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-2.5 flex justify-between gap-3">
                    <div>
                      <span className="font-mono text-[#FF6A00] mr-2">{log.action}</span>
                      <span className="text-white">{log.details}</span>
                      <div className="text-[10px] text-[#9198A1]">{log.actorName}</div>
                    </div>
                    <span className="font-mono text-[10px] text-[#9198A1] shrink-0">
                      {new Date(log.createdAt).toLocaleTimeString('nl-NL')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
