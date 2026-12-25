'use client';

import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Plus,
  Scale,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { computeBenchmarkMetrics } from '@/lib/engine/quality-coverage';
import {
  ExternalScannerResult,
  GroundTruthBox,
  TestRunRecord,
} from '@/lib/types';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES, TESTLAB_BENCHMARK_CASES } from '@/lib/vehicle-catalog';

const SAMPLE_DENTRA_JSON: ExternalScannerResult = {
  scannerName: 'DENTRA',
  modelVersion: 'R48-export',
  testCaseId: 'TEST-02',
  processingTimeMs: 4820,
  coveragePercent: 78,
  retakesRequired: 1,
  humanReviewsRequired: 2,
  detections: [
    {
      id: 'dentra-1',
      partId: 'front_bumper',
      category: 'bumper_damage',
      bbox: { x: 0.30, y: 0.45, width: 0.22, height: 0.16 },
      confidence: 0.84,
      comparisonStatus: 'NEW_DAMAGE',
    },
    {
      id: 'dentra-2',
      partId: 'tire_fl',
      category: 'sidewall_damage',
      bbox: { x: 0.12, y: 0.62, width: 0.14, height: 0.14 },
      confidence: 0.61,
      comparisonStatus: 'NEW_DAMAGE',
    },
  ],
};

export function TestLabScreen() {
  const { workspace, upsertVehicle, runInspectionPipeline, saveTestRun, deleteTestRun, showToast } =
    useDeuker();

  const [selectedCaseId, setSelectedCaseId] = useState(TESTLAB_BENCHMARK_CASES[0].id);
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.42);
  const [groundTruth, setGroundTruth] = useState<GroundTruthBox[]>([]);
  const [gtPart, setGtPart] = useState('front_bumper');
  const [gtCat, setGtCat] = useState('bumper_damage');
  const [gtKnown, setGtKnown] = useState(false);

  const [runningDeuker, setRunningDeuker] = useState(false);
  const [externalJson, setExternalJson] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Autonomous AI Research Lab state
  const [researchTopic, setResearchTopic] = useState(
    'Vergelijk CarDD, VehiDE en TyreNet voor voertuigschadedetectie en reflectiefiltering op iPhone-videobeelden (YOLO11-Seg vs RT-DETR vs Grounded-SAM2).',
  );
  const [researchMode, setResearchMode] = useState<'helium-search' | 'deep-research'>('helium-search');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchReport, setResearchReport] = useState<string>('');
  const [researchThoughts, setResearchThoughts] = useState<string[]>([]);
  const [researchQueries, setResearchQueries] = useState<string[]>([]);
  const [researchModelUsed, setResearchModelUsed] = useState<string>('');
  const [pollingId, setPollingId] = useState<string | null>(null);

  const activeCase =
    TESTLAB_BENCHMARK_CASES.find((c) => c.id === selectedCaseId) ?? TESTLAB_BENCHMARK_CASES[0];

  const caseRuns = workspace.testRuns.filter((r) => r.testCaseId === selectedCaseId);

  // Poll Deep Research background interaction if started
  useEffect(() => {
    if (!pollingId) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/ai/research?id=${encodeURIComponent(pollingId)}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setResearchError(data.error || 'Polling mislukt.');
          setPollingId(null);
          setResearchLoading(false);
          return;
        }
        if (Array.isArray(data.thoughts)) setResearchThoughts(data.thoughts);
        if (Array.isArray(data.searchQueries)) setResearchQueries(data.searchQueries);
        if (data.report) setResearchReport(data.report);
        if (data.status === 'completed' || data.status === 'failed') {
          if (data.status === 'failed') setResearchError(data.error || 'Onderzoek mislukt.');
          setPollingId(null);
          setResearchLoading(false);
        }
      } catch {
        // retry on next tick
      }
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollingId]);

  const addGroundTruthBox = () => {
    setGroundTruth((prev) => [
      ...prev,
      {
        id: `gt-${Date.now().toString(36)}`,
        partId: gtPart,
        category: gtCat,
        bbox: { x: 0.3, y: 0.45, width: 0.22, height: 0.16 },
        isKnownExisting: gtKnown,
      },
    ]);
  };

  const handleRunDeukerOnTestMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRunningDeuker(true);
    try {
      const testVehicle = upsertVehicle({
        plate: `TL-${selectedCaseId.replace('TEST-', '')}-NL`,
        make: 'TESTLAB',
        model: activeCase.code,
        color: 'N.V.T.',
        bodyType: 'hatchback',
        rdwVerified: false,
      });

      const insp = await runInspectionPipeline({
        vehicleId: testVehicle.id,
        inspectionType: 'video_analysis',
        mediaBlob: file,
        isImage: file.type.startsWith('image/'),
        navigateToResults: false,
        cameraTelemetry: {
          activeCameraLabel: `TestLab ${activeCase.code} (${file.name})`,
          mimeType: file.type,
        },
      });

      const preds = insp.damages
        .filter((d) => d.detectionScore >= confidenceThreshold)
        .map((d) => ({
          id: d.id,
          partId: d.partId,
          category: d.category,
          bbox: d.bbox,
          confidence: d.detectionScore,
          comparisonStatus: d.comparisonStatus,
        }));

      const metrics = computeBenchmarkMetrics(groundTruth, preds, 0.5);
      const record: TestRunRecord = {
        id: `run-${Date.now().toString(36)}`,
        testCaseId: selectedCaseId,
        scannerName: 'DEUKER',
        modelVersion: insp.modelVersion,
        executedAt: new Date().toISOString(),
        processingTimeMs: insp.debugSession.system.processingTimeMs,
        coveragePercent: insp.coverage.overallPercent,
        retakesRequired: insp.coverage.missingMandatoryParts.length > 0 ? 1 : 0,
        humanReviewsRequired: insp.damages.filter((d) => d.reviewStatus === 'pending').length,
        detectionsCount: preds.length,
        groundTruth: [...groundTruth],
        detections: preds,
        metrics,
        inspectionId: insp.id,
      };
      saveTestRun(record);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Testuitvoering mislukt.');
    } finally {
      setRunningDeuker(false);
      e.target.value = '';
    }
  };

  const handleImportExternalJson = () => {
    setImportError(null);
    try {
      const parsed = JSON.parse(externalJson) as ExternalScannerResult;
      if (!parsed.scannerName || !Array.isArray(parsed.detections)) {
        setImportError('JSON mist verplichte velden "scannerName" en "detections[]".');
        return;
      }
      const targetCase = parsed.testCaseId || selectedCaseId;
      const filteredPreds = parsed.detections.filter((d) => d.confidence >= confidenceThreshold);
      const metrics = computeBenchmarkMetrics(groundTruth, filteredPreds, 0.5);
      const record: TestRunRecord = {
        id: `ext-${Date.now().toString(36)}`,
        testCaseId: targetCase,
        scannerName: parsed.scannerName,
        modelVersion: parsed.modelVersion || 'extern',
        executedAt: new Date().toISOString(),
        processingTimeMs: Number(parsed.processingTimeMs) || 0,
        coveragePercent: Number(parsed.coveragePercent) || 0,
        retakesRequired: Number(parsed.retakesRequired) || 0,
        humanReviewsRequired: Number(parsed.humanReviewsRequired) || 0,
        detectionsCount: filteredPreds.length,
        groundTruth: [...groundTruth],
        detections: filteredPreds,
        metrics,
      };
      saveTestRun(record);
      setSelectedCaseId(targetCase);
    } catch (err) {
      setImportError(err instanceof Error ? `Ongeldige JSON: ${err.message}` : 'Ongeldige JSON.');
    }
  };

  const runAiResearch = async () => {
    setResearchLoading(true);
    setResearchError(null);
    setResearchReport('');
    setResearchThoughts([]);
    setResearchQueries([]);
    try {
      const res = await fetch('/api/ai/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: researchTopic, mode: researchMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResearchError(data.error || 'Onderzoeksaanvraag mislukt.');
        setResearchLoading(false);
        return;
      }
      setResearchModelUsed(data.modelUsed || researchMode);
      if (data.mode === 'deep-research' && data.interactionId) {
        setPollingId(data.interactionId);
      } else {
        setResearchThoughts(data.thoughts || []);
        setResearchQueries(data.searchQueries || []);
        setResearchReport(data.report || '');
        setResearchLoading(false);
      }
    } catch {
      setResearchError('Netwerkfout bij starten van AI-onderzoek.');
      setResearchLoading(false);
    }
  };

  const fmtPct = (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-display text-white">
          Testlab & Benchmarkvergelijking (DEUKER vs Extern / DENTRA)
        </h1>
        <p className="text-xs text-[#9198A1] mt-1">
          Alle 20 testcases starten strikt op <span className="font-mono text-white">NOT_RUN</span>.
          Precision, Recall, F1, mAP50, IoU en ECE worden uitsluitend berekend op echte runs en
          geïmporteerde resultaten.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: 20 Benchmark Test Cases */}
        <aside className="lg:col-span-4 rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between text-xs">
            <span className="font-semibold text-white">20 Standaard Testcases</span>
            <span className="font-mono text-[#9198A1]">
              {new Set(workspace.testRuns.map((r) => r.testCaseId)).size}/20 uitgevoerd
            </span>
          </div>
          <div className="divide-y divide-white/5 max-h-[600px] overflow-y-auto">
            {TESTLAB_BENCHMARK_CASES.map((tc) => {
              const runs = workspace.testRuns.filter((r) => r.testCaseId === tc.id);
              const selected = tc.id === selectedCaseId;
              return (
                <button
                  key={tc.id}
                  type="button"
                  onClick={() => setSelectedCaseId(tc.id)}
                  className={`w-full text-left px-3.5 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                    selected ? 'bg-[#FF6A00]/15 border-l-2 border-[#FF6A00]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      <span className="font-mono text-[#FF6A00] mr-1.5">{tc.code}</span>
                      {tc.title}
                    </div>
                    <div className="text-[11px] text-[#9198A1] truncate">{tc.focusArea}</div>
                  </div>
                  <span
                    className={`font-mono text-[10px] shrink-0 ${
                      runs.length > 0 ? 'text-[#22C55E]' : 'text-[#9198A1]'
                    }`}
                  >
                    {runs.length > 0 ? `${runs.length} RUN` : 'NOT_RUN'}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Active Case Runner, Ground Truth & DEUKER vs DENTRA Table */}
        <section className="lg:col-span-8 space-y-5">
          {/* Active Case Overview + DEUKER Execution */}
          <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#FF6A00]">
                  {activeCase.code} · {activeCase.focusArea}
                </div>
                <h2 className="text-lg font-bold text-white">{activeCase.title}</h2>
                <p className="text-xs text-[#9198A1] mt-0.5">{activeCase.description}</p>
              </div>
              <button
                type="button"
                disabled={runningDeuker}
                onClick={() => videoInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
              >
                {runningDeuker ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                {runningDeuker ? 'DEUKER draait...' : 'Testvideo / foto draaien op DEUKER'}
              </button>
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*,image/*"
                onChange={handleRunDeukerOnTestMedia}
                className="hidden"
              />
            </div>

            {/* Threshold & Ground Truth Editor */}
            <div className="rounded-lg border border-white/10 bg-[#090A0C] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-white">
                  Ground Truth & Drempelwaarde (IoU &ge; 0.50)
                </span>
                <label className="flex items-center gap-2 text-[#9198A1]">
                  <span>Confidence drempel:</span>
                  <input
                    type="range"
                    min={0.1}
                    max={0.95}
                    step={0.05}
                    value={confidenceThreshold}
                    onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
                    className="w-24 accent-[#FF6A00]"
                  />
                  <span className="font-mono text-white w-9">{Math.round(confidenceThreshold * 100)}%</span>
                </label>
              </div>

              <div className="grid sm:grid-cols-4 gap-2">
                <select
                  value={gtPart}
                  onChange={(e) => setGtPart(e.target.value)}
                  className="rounded border border-white/10 bg-[#141619] px-2.5 py-2 text-white"
                >
                  {ALL_VEHICLE_PARTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <select
                  value={gtCat}
                  onChange={(e) => setGtCat(e.target.value)}
                  className="rounded border border-white/10 bg-[#141619] px-2.5 py-2 text-white"
                >
                  {DAMAGE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 text-[#9198A1] px-2">
                  <input
                    type="checkbox"
                    checked={gtKnown}
                    onChange={(e) => setGtKnown(e.target.checked)}
                    className="accent-[#FF6A00]"
                  />
                  Bestaande schade
                </label>
                <button
                  type="button"
                  onClick={addGroundTruthBox}
                  className="inline-flex items-center justify-center gap-1 rounded bg-white text-[#090A0C] font-semibold px-3 py-2"
                >
                  <Plus className="w-3.5 h-3.5" /> GT toevoegen
                </button>
              </div>

              {groundTruth.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {groundTruth.map((g) => (
                    <div
                      key={g.id}
                      className="inline-flex items-center gap-2 rounded border border-white/10 bg-[#141619] px-2.5 py-1 text-[11px] text-white"
                    >
                      <span>
                        {g.partId} · {g.category} {g.isKnownExisting ? '(bekend)' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => setGroundTruth((prev) => prev.filter((x) => x.id !== g.id))}
                        className="text-[#9198A1] hover:text-[#EF4444]"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Import External Scanner / DENTRA JSON */}
          <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-white">
                <Scale className="w-4 h-4 text-[#FF6A00]" />
                Importeer externe scannerresultaten (JSON / bijv. DENTRA)
              </div>
              <button
                type="button"
                onClick={() => {
                  const template = { ...SAMPLE_DENTRA_JSON, testCaseId: selectedCaseId };
                  setExternalJson(JSON.stringify(template, null, 2));
                }}
                className="text-[#FF6A00] hover:underline"
              >
                Vul voorbeeldsjabloon (JSON-structuur)
              </button>
            </div>
            <textarea
              rows={5}
              value={externalJson}
              onChange={(e) => setExternalJson(e.target.value)}
              placeholder='Plak hier geëxporteerde JSON van een externe scanner (zoals DENTRA)...'
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] p-3 font-mono text-[11px] text-white focus:border-[#FF6A00] focus:outline-none"
            />
            {importError && (
              <div className="text-[#FCA5A5] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444]" />
                {importError}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!externalJson.trim()}
                onClick={handleImportExternalJson}
                className="rounded-lg border border-[#FF6A00]/50 bg-[#FF6A00]/15 hover:bg-[#FF6A00]/25 disabled:opacity-40 px-4 py-2 font-semibold text-white"
              >
                Importeer & bereken echte metrics
              </button>
            </div>
          </div>

          {/* Real Computed Comparison Table */}
          <div className="rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <FlaskConical className="w-4 h-4 text-[#FF6A00]" />
                Gemeten resultaten voor {activeCase.code} ({caseRuns.length})
              </div>
            </div>

            {caseRuns.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#9198A1]">
                Status: <strong className="font-mono text-white">NOT_RUN</strong>. Upload een echte
                testvideo voor DEUKER of importeer externe JSON-resultaten om metrics te berekenen.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-[#090A0C] text-[#9198A1] border-b border-white/10">
                    <tr>
                      <th className="px-3 py-2.5">Scanner</th>
                      <th className="px-3 py-2.5">TP/FP/FN</th>
                      <th className="px-3 py-2.5">Prec.</th>
                      <th className="px-3 py-2.5">Recall</th>
                      <th className="px-3 py-2.5">F1</th>
                      <th className="px-3 py-2.5">mAP50</th>
                      <th className="px-3 py-2.5">IoU</th>
                      <th className="px-3 py-2.5">Dekking</th>
                      <th className="px-3 py-2.5">Tijd</th>
                      <th className="px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-white">
                    {caseRuns.map((run) => (
                      <tr key={run.id} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2.5 font-sans">
                          <div className="font-semibold">{run.scannerName}</div>
                          <div className="text-[10px] text-[#9198A1] font-mono">{run.modelVersion}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          {run.metrics
                            ? `${run.metrics.truePositives}/${run.metrics.falsePositives}/${run.metrics.falseNegatives}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5">{fmtPct(run.metrics?.precision)}</td>
                        <td className="px-3 py-2.5">{fmtPct(run.metrics?.recall)}</td>
                        <td className="px-3 py-2.5 text-[#FF6A00]">{fmtPct(run.metrics?.f1Score)}</td>
                        <td className="px-3 py-2.5">{fmtPct(run.metrics?.map50)}</td>
                        <td className="px-3 py-2.5">{fmtPct(run.metrics?.meanIoU)}</td>
                        <td className="px-3 py-2.5">{run.coveragePercent}%</td>
                        <td className="px-3 py-2.5">{(run.processingTimeMs / 1000).toFixed(2)}s</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => deleteTestRun(run.id)}
                            className="text-[#9198A1] hover:text-[#EF4444]"
                            aria-label="Verwijder testrun"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Autonomous AI Research Lab (Section 01 & 29) */}
      <section className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#FF6A00]" />
            <h2 className="text-base font-semibold text-white">
              Autonoom AI-Onderzoekslab (Datasets, Modellen & R&D)
            </h2>
          </div>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => setResearchMode('helium-search')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                researchMode === 'helium-search'
                  ? 'bg-[#FF6A00] text-white'
                  : 'bg-[#090A0C] text-[#9198A1] border border-white/10'
              }`}
            >
              Gemini Helium + Google Search
            </button>
            <button
              type="button"
              onClick={() => setResearchMode('deep-research')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                researchMode === 'deep-research'
                  ? 'bg-[#FF6A00] text-white'
                  : 'bg-[#090A0C] text-[#9198A1] border border-white/10'
              }`}
            >
              Deep Research Agent (betaalde sleutel)
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={researchTopic}
            onChange={(e) => setResearchTopic(e.target.value)}
            className="flex-1 rounded-lg border border-white/10 bg-[#090A0C] px-3.5 py-2.5 text-xs text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
          />
          <button
            type="button"
            disabled={researchLoading}
            onClick={() => void runAiResearch()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-white min-h-[44px] shrink-0"
          >
            {researchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {researchLoading ? 'Onderzoek loopt...' : 'Start onderzoek'}
          </button>
        </div>

        {researchError && (
          <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
            {researchError}
          </div>
        )}

        {(researchQueries.length > 0 || researchThoughts.length > 0) && (
          <div className="rounded-lg border border-white/10 bg-[#090A0C] p-3 text-[11px] space-y-1.5 text-[#9198A1]">
            <div className="font-mono text-white">
              Live onderzoeksstappen ({researchModelUsed})
            </div>
            {researchQueries.length > 0 && (
              <div>Zoekopdrachten: {researchQueries.join(' · ')}</div>
            )}
            {researchThoughts.slice(-3).map((t, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0 mt-0.5" />
                <span>{t}</span>
              </div>
            ))}
          </div>
        )}

        {researchReport && (
          <div className="rounded-xl border border-white/10 bg-[#090A0C] p-5 prose prose-invert prose-sm max-w-none text-xs leading-relaxed">
            <Markdown>{researchReport}</Markdown>
          </div>
        )}
      </section>
    </div>
  );
}
