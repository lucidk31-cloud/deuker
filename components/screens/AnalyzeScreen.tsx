'use client';

import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Loader2, RotateCcw } from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';

const PIPELINE_STEPS = [
  'Video of begeleide HD-opnames verwerken',
  'Beeldkwaliteit, scherpte & reflectie meten',
  'Fase 1: Schade- en onderdeeldetectie',
  'Fase 2: Ingezoomde close-up verificatie & reflectiefilter',
  'Referentie vergelijken & 3D-dekking berekenen',
  'Bewijs, 3D-status en rapport genereren',
];

export function AnalyzeScreen() {
  const { analysisProgress, resetAnalysisError, navigate } = useDeuker();

  return (
    <div className="max-w-2xl mx-auto py-6 space-y-6">
      <div className="rounded-2xl border border-white/10 bg-[#141619] p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="text-xs font-mono uppercase tracking-wider text-[#FF6A00]">
            DEUKER Verwerkingspipeline
          </div>
          <h1 className="text-2xl font-bold font-display text-white">
            {analysisProgress.error
              ? 'Analyse gestopt met foutmelding'
              : analysisProgress.active
                ? 'Inspectie wordt daadwerkelijk geanalyseerd'
                : 'Geen actieve analyse'}
          </h1>
          <p className="text-xs text-[#9198A1]">
            {analysisProgress.detail ||
              'Alleen werkelijke verwerkingsstappen worden weergegeven. DEUKER simuleert geen voortgang.'}
          </p>
        </div>

        {/* Real progress bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-mono text-[#9198A1] tabular-nums">
            <span>{analysisProgress.stepLabel || 'Wachten op opname of upload'}</span>
            <span className="text-white">{analysisProgress.percent}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#090A0C] overflow-hidden border border-white/5">
            <div
              className={`h-full transition-all duration-300 ${
                analysisProgress.error ? 'bg-[#EF4444]' : 'bg-[#FF6A00]'
              }`}
              style={{ width: `${analysisProgress.percent}%` }}
            />
          </div>
        </div>

        {/* Steps checklist */}
        <div className="space-y-2.5 pt-2">
          {PIPELINE_STEPS.map((label, idx) => {
            const done = !analysisProgress.error && analysisProgress.stepIndex > idx;
            const current = analysisProgress.active && analysisProgress.stepIndex === idx;
            return (
              <div
                key={label}
                className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                  current
                    ? 'border-[#FF6A00]/60 bg-[#FF6A00]/10 text-white'
                    : done
                      ? 'border-white/10 bg-[#090A0C] text-[#E2E8F0]'
                      : 'border-white/5 bg-[#090A0C]/40 text-[#9198A1]'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                ) : current ? (
                  <Loader2 className="w-4 h-4 text-[#FF6A00] animate-spin shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-white/20 shrink-0" />
                )}
                <span>{label}</span>
              </div>
            );
          })}
        </div>

        {/* Honest error panel — NEVER claims "geen schade gevonden" */}
        {analysisProgress.error && (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-[#FCA5A5]">
              <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-white">Analyse niet betrouwbaar voltooid</div>
                <p>{analysisProgress.error}</p>
                <p className="text-[#9198A1]">
                  Belangrijk: een mislukte analyse mag nooit worden geïnterpreteerd als &ldquo;geen schade
                  gevonden&rdquo;.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  resetAnalysisError();
                  navigate('live-scanner');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Opnieuw opnemen / uploaden
              </button>
              {analysisProgress.inspectionId && (
                <button
                  type="button"
                  onClick={() => navigate('results')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] px-4 py-2 text-xs font-medium text-white min-h-[40px]"
                >
                  Open foutlog & diagnose
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
