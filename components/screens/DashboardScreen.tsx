'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Car,
  ClipboardCheck,
  FileWarning,
  FlaskConical,
  History,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { TESTLAB_BENCHMARK_CASES } from '@/lib/vehicle-catalog';

export function DashboardScreen() {
  const {
    workspace,
    session,
    firestoreStatus,
    recoveryDraft,
    navigate,
    setSelectedInspectionId,
    setSelectedVehicleId,
    recoverDraftAndAnalyze,
    discardRecoveryDraft,
  } = useDeuker();

  const inspections = workspace.inspections;
  const openReviews = inspections.filter((i) => i.status === 'review_required');
  const newDamageCount = inspections.reduce(
    (sum, insp) =>
      sum +
      insp.damages.filter(
        (d) =>
          (d.comparisonStatus === 'NEW_DAMAGE' || d.comparisonStatus === 'POSSIBLY_WORSENED') &&
          d.reviewStatus !== 'rejected_no_damage',
      ).length,
    0,
  );
  const completedBenchmarks = new Set(workspace.testRuns.map((r) => r.testCaseId)).size;
  const activeModel =
    workspace.models.find((m) => m.id === workspace.settings.activeModelId) ?? workspace.models[0];

  const openInspection = (inspectionId: string) => {
    setSelectedInspectionId(inspectionId);
    navigate('results');
  };

  return (
    <div className="space-y-6">
      {/* Recovery draft banner if iPhone/Safari closed mid-recording */}
      {recoveryDraft && (
        <div className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-white">
                Afgebroken opname herstelbaar ({recoveryDraft.plate})
              </div>
              <div className="text-xs text-[#9198A1]">
                Laatst opgeslagen: {new Date(recoveryDraft.updatedAt).toLocaleString('nl-NL')} ·{' '}
                {(recoveryDraft.blob.size / (1024 * 1024)).toFixed(2)} MB
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void recoverDraftAndAnalyze()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-3.5 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Herstel & analyseer
            </button>
            <button
              type="button"
              onClick={() => void discardRecoveryDraft()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141619] px-3 py-2 text-xs text-[#9198A1] hover:text-white min-h-[40px]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Verwijder
            </button>
          </div>
        </div>
      )}

      {/* Primary Hero Action Bar */}
      <div className="rounded-2xl border border-white/10 bg-[#141619] p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="text-xs font-mono text-[#9198A1]">
            {workspace.settings.organizationName} · Ingelogd als {session?.displayName}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-white">
            Inspectiedashboard
          </h1>
          <p className="text-sm text-[#9198A1] max-w-2xl">
            Start een nieuwe kentekenscan of upload een inspectievideo. Alle getoonde cijfers komen
            uitsluitend uit daadwerkelijk uitgevoerde inspecties en metingen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('plate-scanner')}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] text-white font-semibold text-sm px-5 py-3 min-h-[46px] transition-colors"
          >
            <Plus className="w-4 h-4" />
            Nieuwe inspectie
          </button>
          <button
            type="button"
            onClick={() => {
              if (workspace.vehicles.length > 0) {
                setSelectedVehicleId(workspace.vehicles[0].id);
                navigate('inspection-select');
              } else {
                navigate('plate-scanner');
              }
            }}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white font-medium text-sm px-4 py-3 min-h-[46px]"
          >
            <Upload className="w-4 h-4 text-[#FF6A00]" />
            Video analyseren
          </button>
        </div>
      </div>

      {/* Real KPI Summary Strip (zero fabricated stats) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#9198A1]">
            <span>Voertuigen in dossier</span>
            <Car className="w-4 h-4 text-[#9198A1]" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {workspace.vehicles.length}
          </div>
          <div className="text-[11px] text-[#9198A1]">
            {workspace.referenceScans.filter((r) => r.active).length} met actieve referentie
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#9198A1]">
            <span>Uitgevoerde inspecties</span>
            <ClipboardCheck className="w-4 h-4 text-[#22C55E]" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {inspections.length}
          </div>
          <div className="text-[11px] text-[#9198A1]">
            {openReviews.length} wachten op menselijke review
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#9198A1]">
            <span>Nieuwe schademeldingen</span>
            <FileWarning className="w-4 h-4 text-[#EF4444]" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {newDamageCount}
          </div>
          <div className="text-[11px] text-[#9198A1]">
            Exclusief afgewezen of bekende schades
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#9198A1]">
            <span>Testlab dekking</span>
            <FlaskConical className="w-4 h-4 text-[#FF6A00]" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {completedBenchmarks}/{TESTLAB_BENCHMARK_CASES.length}
          </div>
          <div className="text-[11px] text-[#9198A1]">
            Uitgevoerde benchmark-testcases
          </div>
        </div>
      </div>

      {/* Main 2-column content */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Recent Inspections */}
        <section className="lg:col-span-8 rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#FF6A00]" />
              <h2 className="text-sm font-semibold text-white">Recente inspecties</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('vehicles')}
              className="text-xs text-[#FF6A00] hover:underline"
            >
              Alle voertuigdossiers
            </button>
          </div>

          {inspections.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-white">Nog geen inspecties uitgevoerd</p>
              <p className="text-xs text-[#9198A1] max-w-md mx-auto">
                DEUKER toont nooit verzonnen demodata. Begin met het scannen of invoeren van een
                kenteken om uw eerste echte inspectie of video-analyse uit te voeren.
              </p>
              <button
                type="button"
                onClick={() => navigate('plate-scanner')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white"
              >
                Eerste voertuig registreren
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {inspections.slice(0, 8).map((insp) => {
                const newCount = insp.damages.filter(
                  (d) =>
                    (d.comparisonStatus === 'NEW_DAMAGE' || d.comparisonStatus === 'POSSIBLY_WORSENED') &&
                    d.reviewStatus !== 'rejected_no_damage',
                ).length;
                return (
                  <button
                    key={insp.id}
                    type="button"
                    onClick={() => openInspection(insp.id)}
                    className="w-full text-left px-5 py-3.5 hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono font-semibold text-sm text-white">
                          {insp.vehiclePlate}
                        </span>
                        <span className="text-xs text-[#9198A1] truncate">{insp.vehicleLabel}</span>
                      </div>
                      <div className="text-xs text-[#9198A1] mt-0.5">
                        {new Date(insp.createdAt).toLocaleString('nl-NL')} · {insp.inspectionType} ·{' '}
                        Dekking <span className="font-mono text-white">{insp.coverage.overallPercent}%</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <div
                        className={`text-xs font-semibold ${
                          insp.status === 'failed'
                            ? 'text-[#EF4444]'
                            : insp.status === 'review_required'
                              ? 'text-[#F59E0B]'
                              : 'text-[#22C55E]'
                        }`}
                      >
                        {insp.status === 'failed'
                          ? 'Mislukt'
                          : insp.status === 'review_required'
                            ? 'Review nodig'
                            : 'Voltooid'}
                      </div>
                      <div className="text-[11px] font-mono text-[#9198A1] tabular-nums">
                        {newCount} nieuw · {insp.damages.length} totaal
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Quick Access & Honest Runtime Info */}
        <div className="lg:col-span-4 space-y-4">
          <section className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Snelle acties</h2>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => navigate('plate-scanner')}
                className="w-full flex items-center justify-between rounded-lg border border-white/10 bg-[#090A0C] hover:border-[#FF6A00]/50 px-3.5 py-3 text-xs font-medium text-white transition-colors min-h-[44px]"
              >
                <span>Kenteken scannen & RDW opvragen</span>
                <ArrowRight className="w-4 h-4 text-[#FF6A00]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('vehicles')}
                className="w-full flex items-center justify-between rounded-lg border border-white/10 bg-[#090A0C] hover:border-white/25 px-3.5 py-3 text-xs font-medium text-white transition-colors min-h-[44px]"
              >
                <span>Voertuigdossiers & referenties</span>
                <ArrowRight className="w-4 h-4 text-[#9198A1]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('testlab')}
                className="w-full flex items-center justify-between rounded-lg border border-white/10 bg-[#090A0C] hover:border-white/25 px-3.5 py-3 text-xs font-medium text-white transition-colors min-h-[44px]"
              >
                <span>Testlab (20 cases & DENTRA-vergelijking)</span>
                <ArrowRight className="w-4 h-4 text-[#9198A1]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('admin')}
                className="w-full flex items-center justify-between rounded-lg border border-white/10 bg-[#090A0C] hover:border-white/25 px-3.5 py-3 text-xs font-medium text-white transition-colors min-h-[44px]"
              >
                <span>Beheer, Privacy & Debugcenter</span>
                <ArrowRight className="w-4 h-4 text-[#9198A1]" />
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-2.5 text-xs">
            <h2 className="text-sm font-semibold text-white">Actieve configuratie</h2>
            <div className="flex justify-between gap-2 py-1 border-b border-white/5">
              <span className="text-[#9198A1]">AI-engine</span>
              <span className="font-mono text-white text-right">{activeModel?.version}</span>
            </div>
            <div className="flex justify-between gap-2 py-1 border-b border-white/5">
              <span className="text-[#9198A1]">Opslagmodus</span>
              <span className="font-mono text-white">
                {session?.mode === 'firebase' && firestoreStatus === 'connected'
                  ? 'Firestore + IndexedDB'
                  : 'Lokaal (IndexedDB)'}
              </span>
            </div>
            <div className="flex justify-between gap-2 py-1 border-b border-white/5">
              <span className="text-[#9198A1]">RDW Open Data</span>
              <span className="font-mono text-[#22C55E]">Live API actief</span>
            </div>
            <div className="flex justify-between gap-2 py-1">
              <span className="text-[#9198A1]">Bewaartermijn</span>
              <span className="font-mono text-white">{workspace.settings.retentionDays} dagen</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
