'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  Search,
  Upload,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { normalizeDutchPlate } from '@/lib/engine/quality-coverage';
import { extractFrameFromImageFile } from '@/lib/engine/frame-analyzer';
import { VehicleBodyType } from '@/lib/types';
import { VEHICLE_BODY_TYPES } from '@/lib/vehicle-catalog';

export function PlateScannerScreen() {
  const { workspace, upsertVehicle, setSelectedVehicleId, navigate, showToast } = useDeuker();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrInfo, setOcrInfo] = useState<string | null>(null);
  const [rdwLoading, setRdwLoading] = useState(false);
  const [rdwStatus, setRdwStatus] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const [plateInput, setPlateInput] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [bodyType, setBodyType] = useState<VehicleBodyType>('hatchback');
  const [fuelType, setFuelType] = useState('');
  const [massKg, setMassKg] = useState<number | undefined>(undefined);
  const [firstRegistration, setFirstRegistration] = useState('');
  const [vehicleKind, setVehicleKind] = useState('');
  const [rdwVerified, setRdwVerified] = useState(false);

  const norm = normalizeDutchPlate(plateInput);
  const matchingExisting = workspace.vehicles.find(
    (v) => normalizeDutchPlate(v.plate).rawClean === norm.rawClean && norm.rawClean.length >= 4,
  );

  const stopCam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const runRdwLookup = async (plateToQuery: string) => {
    const cleaned = normalizeDutchPlate(plateToQuery);
    if (!cleaned.rawClean || cleaned.rawClean.length < 4) {
      setRdwStatus({ type: 'warn', text: 'Voer een geldig Nederlands of Europees kenteken in.' });
      return;
    }
    setRdwLoading(true);
    setRdwStatus(null);
    try {
      const res = await fetch(`/api/rdw?plate=${encodeURIComponent(cleaned.rawClean)}`);
      const data = await res.json();
      if (data.found) {
        setPlateInput(data.plate || cleaned.formatted);
        setMake(data.make || '');
        setModel(data.model || '');
        setColor(data.color || '');
        setBodyType((data.bodyType as VehicleBodyType) || 'hatchback');
        setFuelType(data.fuelType || '');
        setMassKg(typeof data.massKg === 'number' ? data.massKg : undefined);
        setFirstRegistration(data.firstRegistration || '');
        setVehicleKind(data.vehicleKind || '');
        setRdwVerified(true);
        setRdwStatus({
          type: 'ok',
          text: `RDW geverifieerd (${data.make} ${data.model}, ${data.color || 'kleur onbekend'}).`,
        });
      } else {
        setRdwVerified(false);
        setRdwStatus({
          type: 'warn',
          text: data.error || data.message || 'Geen RDW-gegevens gevonden. Vul voertuiggegevens handmatig in.',
        });
      }
    } catch {
      setRdwVerified(false);
      setRdwStatus({
        type: 'err',
        text: 'Kon RDW Open Data momenteel niet bereiken. U kunt handmatig doorgaan.',
      });
    } finally {
      setRdwLoading(false);
    }
  };

  const sendFramesToOcr = async (frames: string[]) => {
    setOcrLoading(true);
    setOcrInfo(null);
    try {
      const res = await fetch('/api/ai/plate-ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOcrInfo(data.error || 'Kenteken-OCR mislukt.');
        return;
      }
      if (data.plate) {
        setPlateInput(data.plate);
        setOcrInfo(
          `Herkend kenteken: ${data.plate} (score ${Math.round((data.confidence || 0) * 100)}%, ${data.latencyMs}ms). Controleer en bevestig.`,
        );
        await runRdwLookup(data.plate);
      } else {
        setOcrInfo(
          data.notes || 'Geen leesbaar kenteken aangetroffen in dit beeld. Voer het kenteken handmatig in.',
        );
      }
    } catch {
      setOcrInfo('Netwerkfout bij kenteken-OCR.');
    } finally {
      setOcrLoading(false);
    }
  };

  const openPlateCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 80);
    } catch (err) {
      showToast(
        err instanceof Error
          ? `Camera niet beschikbaar: ${err.message}`
          : 'Camera niet beschikbaar. Upload een kentekenfoto of typ het kenteken.',
      );
    }
  };

  const captureFromCamera = async () => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1280, vid.videoWidth);
    canvas.height = Math.round((vid.videoHeight / vid.videoWidth) * canvas.width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCam();
    await sendFramesToOcr([dataUrl]);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const frame = await extractFrameFromImageFile(file);
      await sendFramesToOcr([frame.dataUrl]);
    } catch (err) {
      setOcrInfo(err instanceof Error ? err.message : 'Foto kon niet worden gelezen.');
    }
  };

  const handleSaveAndContinue = (useExistingId?: string) => {
    if (!norm.rawClean || norm.rawClean.length < 4) {
      setRdwStatus({ type: 'warn', text: 'Voer eerst een geldig kenteken in.' });
      return;
    }
    const saved = upsertVehicle({
      id: useExistingId,
      plate: norm.formatted || plateInput,
      make: make || matchingExisting?.make || 'Onbekend merk',
      model: model || matchingExisting?.model || 'Onbekend model',
      color: color || matchingExisting?.color || 'Onbekend',
      bodyType,
      fuelType: fuelType || undefined,
      massKg,
      firstRegistration: firstRegistration || undefined,
      vehicleKind: vehicleKind || undefined,
      rdwVerified,
    });
    setSelectedVehicleId(saved.id);
    navigate('inspection-select');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-display text-white">Kentekenscanner & Voertuigidentificatie</h1>
        <p className="text-sm text-[#9198A1] mt-1">
          Scan het kenteken met de camera, upload een foto of voer direct in. DEUKER haalt actuele
          voertuiggegevens op via RDW Open Data en scheidt dossiers op onafhankelijk voertuig-ID.
        </p>
      </div>

      {/* OCR Capture Bar */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-white">
            1. Kenteken herkennen (optionele gratis Gemini OCR — typen + RDW werkt zonder AI)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={cameraOpen ? stopCam : openPlateCamera}
              className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white min-h-[44px]"
            >
              <Camera className="w-4 h-4" />
              {cameraOpen ? 'Sluit camera' : 'Scan met camera'}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={ocrLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-4 py-2.5 text-xs font-medium text-white min-h-[44px]"
            >
              <Upload className="w-4 h-4 text-[#FF6A00]" />
              Foto uploaden voor OCR
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </div>
        </div>

        {cameraOpen && (
          <div className="relative rounded-lg overflow-hidden border border-white/10 bg-black">
            <video ref={videoRef} playsInline muted autoPlay className="w-full h-64 object-cover" />
            <div className="absolute inset-x-10 top-1/2 -translate-y-1/2 h-16 border-2 border-[#FF6A00] rounded-md pointer-events-none" />
            <div className="absolute bottom-3 inset-x-0 flex justify-center">
              <button
                type="button"
                onClick={captureFromCamera}
                className="rounded-lg bg-[#FF6A00] px-5 py-2.5 text-xs font-semibold text-white shadow-lg min-h-[44px]"
              >
                Leg kenteken vast & lees uit
              </button>
            </div>
          </div>
        )}

        {ocrLoading && (
          <div className="flex items-center gap-2 text-xs text-[#FF6A00]">
            <Loader2 className="w-4 h-4 animate-spin" />
            Bezig met multimodale kenteken-OCR via Gemini Helium...
          </div>
        )}

        {ocrInfo && (
          <div className="rounded-lg border border-white/10 bg-[#090A0C] p-3 text-xs text-[#E2E8F0]">
            {ocrInfo}
          </div>
        )}
      </div>

      {/* Plate input & RDW Lookup */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-5">
        <div className="text-sm font-semibold text-white">2. Kenteken valideren & RDW ophalen</div>

        <div className="flex flex-col sm:flex-row gap-3">
          {/* Dutch style plate input */}
          <div className="flex-1 flex items-stretch rounded-lg border-2 border-[#FF6A00]/60 bg-[#090A0C] overflow-hidden">
            <div className="w-10 bg-[#1D4ED8] text-white flex flex-col items-center justify-center text-[10px] font-bold shrink-0">
              <span>EU</span>
              <span>NL</span>
            </div>
            <input
              type="text"
              value={plateInput}
              onChange={(e) => {
                setPlateInput(e.target.value.toUpperCase());
                setRdwVerified(false);
              }}
              placeholder="G-123-AB"
              aria-label="Kenteken"
              className="flex-1 bg-transparent px-4 py-3 text-xl font-mono font-bold tracking-[0.14em] text-white placeholder-[#9198A1]/40 focus:outline-none uppercase"
            />
          </div>

          <button
            type="button"
            onClick={() => void runRdwLookup(plateInput)}
            disabled={rdwLoading || !norm.rawClean}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-white text-[#090A0C] hover:bg-white/90 disabled:opacity-50 font-semibold text-sm px-5 py-3 min-h-[48px] shrink-0"
          >
            {rdwLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            RDW ophalen
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#9198A1]">
          <span>
            Genormaliseerd:{' '}
            <strong className="font-mono text-white">{norm.formatted || '—'}</strong>
          </span>
          <span>
            Formaat:{' '}
            <strong className={norm.isValidDutch ? 'text-[#22C55E]' : norm.isValidEuropean ? 'text-[#F59E0B]' : 'text-[#9198A1]'}>
              {norm.isValidDutch
                ? 'Geldig NL-kenteken (sidecode 1–14)'
                : norm.isValidEuropean
                  ? 'Europees kentekenformaat'
                  : 'Nog niet gevalideerd'}
            </strong>
          </span>
        </div>

        {rdwStatus && (
          <div
            className={`rounded-lg border p-3 text-xs flex items-start gap-2 ${
              rdwStatus.type === 'ok'
                ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]'
                : rdwStatus.type === 'warn'
                  ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FDE68A]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
            }`}
          >
            {rdwStatus.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{rdwStatus.text}</span>
          </div>
        )}

        {/* Existing vehicle dossier match warning (prevents accidental dossier merges) */}
        {matchingExisting && (
          <div className="rounded-lg border border-[#3B82F6]/40 bg-[#3B82F6]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-white">
                Bestaand voertuigdossier gevonden ({matchingExisting.plate})
              </div>
              <div className="text-xs text-[#9198A1]">
                {matchingExisting.make} {matchingExisting.model} · Kleur: {matchingExisting.color} ·{' '}
                {matchingExisting.activeReferenceVersion
                  ? `Actieve referentie v${matchingExisting.activeReferenceVersion}`
                  : 'Nog geen bevestigde referentie'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSaveAndContinue(matchingExisting.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white min-h-[42px] shrink-0"
            >
              Open bestaand dossier
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Editable Vehicle Specification Form */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-white/10">
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Merk</label>
            <input
              type="text"
              value={make}
              onChange={(e) => setMake(e.target.value)}
              placeholder="Bijv. VOLKSWAGEN"
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Model / Handelsbenaming</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Bijv. GOLF"
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Kleur</label>
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="Bijv. ZWART"
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Carrosserietype (3D & onderdelenlijst)</label>
            <select
              value={bodyType}
              onChange={(e) => setBodyType(e.target.value as VehicleBodyType)}
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            >
              {VEHICLE_BODY_TYPES.map((bt) => (
                <option key={bt.id} value={bt.id}>
                  {bt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Brandstof (optioneel)</label>
            <input
              type="text"
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              placeholder="Benzine / Elektriciteit"
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#9198A1] mb-1">Eerste toelating (optioneel)</label>
            <input
              type="text"
              value={firstRegistration}
              onChange={(e) => setFirstRegistration(e.target.value)}
              placeholder="DD-MM-JJJJ"
              className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleSaveAndContinue(undefined)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-5 py-3 text-sm font-semibold text-white min-h-[46px]"
          >
            {matchingExisting ? 'Als nieuw apart voertuig registreren' : 'Voertuig bevestigen & inspectie kiezen'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
