'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Cpu,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { InspectionType } from '@/lib/types';

const INSPECTION_OPTIONS: Array<{
  id: InspectionType;
  title: string;
  desc: string;
}> = [
  {
    id: 'first_reference',
    title: 'Eerste referentiescan',
    desc: 'Legt de nulmeting van het voertuig en alle bestaande schades vast voor toekomstige vergelijking.',
  },
  {
    id: 'checkout',
    title: 'Uitgifte-inspectie',
    desc: 'Controle vóór verhuur; vergelijkt tegen actieve referentie en legt uitgiftestatus vast.',
  },
  {
    id: 'checkin',
    title: 'Inname-inspectie',
    desc: 'Retourcontrole na verhuur; onderscheidt nieuwe schade scherp van bekende schade.',
  },
  {
    id: 'interim',
    title: 'Tussentijdse inspectie',
    desc: 'Periodieke vlootcontrole tijdens langlopende verhuur of na werkplaatsbezoek.',
  },
  {
    id: 'partial',
    title: 'Gedeeltelijke inspectie',
    desc: 'Gerichte opname van een enkel paneel, bumper, velg of specifieke schadeplek.',
  },
  {
    id: 'video_analysis',
    title: 'Bestaande video analyseren',
    desc: 'Upload een reeds opgenomen MP4/MOV/WebM-video of foto voor volledige DEUKER-analyse.',
  },
];

export function InspectionSelectScreen() {
  const {
    workspace,
    selectedVehicleId,
    setSelectedVehicleId,
    setPendingScan,
    navigate,
    runInspectionPipeline,
  } = useDeuker();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const vehicle =
    workspace.vehicles.find((v) => v.id === selectedVehicleId) ?? workspace.vehicles[0];

  const activeRef = vehicle
    ? workspace.referenceScans.find((r) => r.vehicleId === vehicle.id && r.active)
    : undefined;

  const [selectedType, setSelectedType] = useState<InspectionType>(
    activeRef ? 'checkin' : 'first_reference',
  );
  const [analysisMode, setAnalysisMode] = useState<'local_cv' | 'hybrid_helium' | 'carbon_high'>(() => {
    if (workspace.settings.activeModelId === 'deuker-local-cv-v1' || !workspace.settings.allowExternalAi) {
      return 'local_cv';
    }
    if (workspace.settings.activeModelId === 'deuker-carbon-high-thinking') {
      return 'carbon_high';
    }
    return 'hybrid_helium';
  });

  if (!vehicle) {
    return (
      <div className="max-w-xl mx-auto rounded-xl border border-white/10 bg-[#141619] p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Geen voertuig beschikbaar</h2>
        <p className="text-sm text-[#9198A1]">
          Registreer eerst een voertuig via de kentekenscanner om een inspectietype te kiezen.
        </p>
        <button
          type="button"
          onClick={() => navigate('plate-scanner')}
          className="rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-sm font-semibold text-white"
        >
          Kenteken invoeren
        </button>
      </div>
    );
  }

  const startLiveScanner = () => {
    setPendingScan({
      vehicleId: vehicle.id,
      inspectionType: selectedType,
      captureSource: 'camera',
      useCarbonHighThinking: analysisMode === 'carbon_high',
      analysisMode,
    });
    navigate('live-scanner');
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingScan({
      vehicleId: vehicle.id,
      inspectionType: selectedType,
      captureSource: 'upload',
      useCarbonHighThinking: analysisMode === 'carbon_high',
      analysisMode,
    });
    navigate('analyze');
    try {
      await runInspectionPipeline({
        vehicleId: vehicle.id,
        inspectionType: selectedType,
        mediaBlob: file,
        isImage: file.type.startsWith('image/'),
        useCarbonHighThinking: analysisMode === 'carbon_high',
        analysisMode,
        cameraTelemetry: {
          activeCameraLabel: `Geüpload bestand (${file.name})`,
          mimeType: file.type,
        },
      });
    } catch {
      // handled in AnalyzeScreen
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('plate-scanner')}
            className="p-2 rounded-lg border border-white/10 bg-[#141619] text-[#9198A1] hover:text-white"
            aria-label="Terug"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl font-bold font-display text-white">Inspectiekeuze</h1>
            <p className="text-xs text-[#9198A1]">
              Kies het doel van de inspectie en start live opname of video-upload.
            </p>
          </div>
        </div>

        {workspace.vehicles.length > 1 && (
          <select
            value={vehicle.id}
            onChange={(e) => setSelectedVehicleId(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#141619] px-3 py-2 text-xs text-white min-h-[40px]"
          >
            {workspace.vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate} — {v.make} {v.model}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Selected Vehicle Summary */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-bold text-lg text-white">{vehicle.plate}</span>
            <span className="text-sm text-[#9198A1]">
              {vehicle.make} {vehicle.model} · {vehicle.color}
            </span>
          </div>
          <div className="text-xs text-[#9198A1] mt-0.5">
            Carrosserie: {vehicle.bodyType} · {vehicle.rdwVerified ? 'RDW geverifieerd' : 'Handmatig ingevoerd'}
          </div>
        </div>

        <div className="text-xs flex items-center gap-2">
          <ShieldCheck className={`w-4 h-4 ${activeRef ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`} />
          <span className="text-white">
            {activeRef
              ? `Actieve referentie v${activeRef.version} (${activeRef.knownDamages.length} bekende schades)`
              : 'Nog geen bevestigde referentiescan'}
          </span>
        </div>
      </div>

      {/* Inspection Type Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {INSPECTION_OPTIONS.map((opt) => {
          const active = selectedType === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSelectedType(opt.id)}
              className={`text-left rounded-xl border p-4 transition-colors space-y-1.5 ${
                active
                  ? 'border-[#FF6A00] bg-[#FF6A00]/10'
                  : 'border-white/10 bg-[#141619] hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{opt.title}</span>
                {active && <CheckCircle2 className="w-4 h-4 text-[#FF6A00] shrink-0" />}
              </div>
              <p className="text-xs text-[#9198A1] leading-relaxed">{opt.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Engine selection block */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Cpu className="w-4 h-4 text-[#FF6A00]" />
          Detectie-engine voor deze inspectie
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setAnalysisMode('local_cv')}
            className={`text-left rounded-lg border p-3 text-xs space-y-1 ${
              analysisMode === 'local_cv' ? 'border-[#FF6A00] bg-[#090A0C]' : 'border-white/10 bg-[#090A0C]/50'
            }`}
          >
            <div className="font-semibold text-white">Eigen CV (Zonder AI · Gratis)</div>
            <div className="text-[#9198A1]">
              100% lokaal in de browser (krassen, deukdipolen &amp; lakafwijkingen). Geen API-key of internet nodig.
            </div>
          </button>
          <button
            type="button"
            onClick={() => setAnalysisMode('hybrid_helium')}
            className={`text-left rounded-lg border p-3 text-xs space-y-1 ${
              analysisMode === 'hybrid_helium' ? 'border-[#FF6A00] bg-[#090A0C]' : 'border-white/10 bg-[#090A0C]/50'
            }`}
          >
            <div className="font-semibold text-white">Aanbevolen: 2-Staps Gemini Helium</div>
            <div className="text-[#9198A1]">
              Fase 1 detecteert schade en onderdelen; Fase 2 verifieert elke kandidaat ingezoomd tegen reflecties en ruis.
            </div>
          </button>
          <button
            type="button"
            onClick={() => setAnalysisMode('carbon_high')}
            className={`text-left rounded-lg border p-3 text-xs space-y-1 ${
              analysisMode === 'carbon_high' ? 'border-[#FF6A00] bg-[#090A0C]' : 'border-white/10 bg-[#090A0C]/50'
            }`}
          >
            <div className="font-semibold text-white">Gemini 4 Carbon (Optioneel)</div>
            <div className="text-[#9198A1]">
              Hoog-redenerende verificatie. Vereist een betaalde Gemini API-sleutel in Instellingen &gt; Secrets.
            </div>
          </button>
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={startLiveScanner}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-5 py-3.5 text-sm font-semibold text-white min-h-[48px]"
        >
          <Camera className="w-4 h-4" />
          Start Live Camerascanner
          <ArrowRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#141619] hover:bg-white/5 px-5 py-3.5 text-sm font-semibold text-white min-h-[48px]"
        >
          <Upload className="w-4 h-4 text-[#FF6A00]" />
          Upload video of foto (MP4 / MOV / WebM / JPG)
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,image/*"
          onChange={handleUploadFile}
          className="hidden"
        />
      </div>
    </div>
  );
}
