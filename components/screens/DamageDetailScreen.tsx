'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  CheckCircle2,
  Columns2,
  Layers,
  Play,
  SlidersHorizontal,
  StepBack,
  StepForward,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { loadVideoBlob } from '@/lib/storage/idb';
import { BoundingBox, ReviewStatus } from '@/lib/types';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES, getCategoryDefinition } from '@/lib/vehicle-catalog';

type CompareMode = 'single' | 'slider' | 'overlay' | 'side-by-side';

const COMPARISON_LABELS: Record<string, string> = {
  NEW_DAMAGE: 'Nieuwe schade',
  KNOWN_DAMAGE: 'Bekende schade',
  POSSIBLY_WORSENED: 'Mogelijk verergerd',
  UNCERTAIN_CHANGE: 'Onzekere verandering',
  UNEXPECTED_VISUAL_CHANGE: 'Visuele afwijking',
  POSSIBLY_REPAIRED: 'Mogelijk hersteld',
  INSUFFICIENT_EVIDENCE: 'Onvoldoende bewijs',
};

export function DamageDetailScreen() {
  const {
    workspace,
    selectedInspectionId,
    selectedDamageId,
    navigate,
    updateDamageReview,
    addAnnotation,
  } = useDeuker();

  const inspection =
    workspace.inspections.find((i) => i.id === selectedInspectionId) ?? workspace.inspections[0];
  const damage =
    inspection?.damages.find((d) => d.id === selectedDamageId) ?? inspection?.damages[0];

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [compareMode, setCompareMode] = useState<CompareMode>('single');
  const [sliderPos, setSliderPos] = useState(50);
  const [overlayOpacity, setOverlayOpacity] = useState(50);

  const [editPartId, setEditPartId] = useState(damage?.partId || 'front_bumper');
  const [editCategory, setEditCategory] = useState(damage?.category || 'scratch');
  const [editBbox, setEditBbox] = useState<BoundingBox>(
    damage?.bbox || { x: 0.25, y: 0.25, width: 0.25, height: 0.25 },
  );
  const [notes, setNotes] = useState(damage?.humanCorrection?.notes || '');
  const [draggingBbox, setDraggingBbox] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const imgBoxRef = useRef<HTMLDivElement | null>(null);

  const [trackedDamageId, setTrackedDamageId] = useState<string | undefined>(damage?.id);
  if (damage && damage.id !== trackedDamageId) {
    setTrackedDamageId(damage.id);
    setEditPartId(damage.partId);
    setEditCategory(damage.category);
    setEditBbox(damage.bbox);
    setNotes(damage.humanCorrection?.notes || '');
  }

  // Load real video blob from IndexedDB for exact timestamp seeking
  useEffect(() => {
    if (!inspection) return;
    let url: string | null = null;
    let active = true;
    void loadVideoBlob(inspection.id).then((blob) => {
      if (!active || !blob || !blob.type.startsWith('video/')) return;
      url = URL.createObjectURL(blob);
      setVideoUrl(url);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
      setVideoUrl(null);
    };
  }, [inspection]);

  if (!inspection || !damage) {
    return (
      <div className="max-w-xl mx-auto rounded-xl border border-white/10 bg-[#141619] p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Geen schadedetail geselecteerd</h2>
        <button
          type="button"
          onClick={() => navigate('results')}
          className="rounded-lg bg-[#FF6A00] px-4 py-2 text-xs font-semibold text-white"
        >
          Terug naar resultaten
        </button>
      </div>
    );
  }

  const currentFrame =
    inspection.frames.find((f) => f.id === damage.detailFrameId || f.id === damage.overviewFrameId) ??
    inspection.frames[0];
  const catDef = getCategoryDefinition(editCategory);

  const jumpToTimestamp = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, damage.timestampSec);
    void videoRef.current.play();
  };

  const stepVideo = (delta: number) => {
    if (!videoRef.current) return;
    videoRef.current.pause();
    videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime + delta);
  };

  // Interactive manual bounding box drawing on the frame
  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingBbox || !imgBoxRef.current) return;
    const rect = imgBoxRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDragStart({ x: nx, y: ny });
    setEditBbox({ x: nx, y: ny, width: 0.02, height: 0.02 });
  };

  const handleBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingBbox || !dragStart || !imgBoxRef.current) return;
    const rect = imgBoxRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setEditBbox({
      x: Math.min(dragStart.x, nx),
      y: Math.min(dragStart.y, ny),
      width: Math.max(0.03, Math.abs(nx - dragStart.x)),
      height: Math.max(0.03, Math.abs(ny - dragStart.y)),
    });
  };

  const handleBoxPointerUp = () => {
    if (draggingBbox && dragStart) {
      setDragStart(null);
      setDraggingBbox(false);
    }
  };

  const applyReview = (status: ReviewStatus) => {
    updateDamageReview(inspection.id, damage.id, {
      reviewStatus: status,
      partId: editPartId,
      category: editCategory,
      bbox: editBbox,
      notes,
    });
  };

  const saveAsTrainingSample = (isHardNegative: boolean) => {
    addAnnotation({
      inspectionId: inspection.id,
      frameId: currentFrame?.id || 'frame',
      frameDataUrl: currentFrame?.dataUrl,
      partId: editPartId,
      category: editCategory,
      bbox: editBbox,
      isHardNegative,
      hardNegativeReason: isHardNegative ? notes || damage.reviewStatus : undefined,
      consentGranted: workspace.settings.trainingConsentEnabled,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('results')}
            className="p-2 rounded-lg border border-white/10 bg-[#141619] text-[#9198A1] hover:text-white"
            aria-label="Terug naar resultaten"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-xl font-bold font-display text-white">
              {damage.partLabel} · {damage.categoryLabel}
            </h1>
            <p className="text-xs text-[#9198A1]">
              <span className="font-mono text-white">{inspection.vehiclePlate}</span> ·{' '}
              {COMPARISON_LABELS[damage.comparisonStatus] || damage.comparisonStatus} · t ={' '}
              {damage.timestampSec.toFixed(2)}s · Zekerheid {Math.round(damage.detectionScore * 100)}%
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDraggingBbox((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-xs font-medium min-h-[40px] ${
              draggingBbox
                ? 'border-[#FF6A00] bg-[#FF6A00] text-white'
                : 'border-white/15 bg-[#141619] text-white hover:bg-white/5'
            }`}
          >
            {draggingBbox ? 'Sleep nu kader over beeld...' : 'Kader handmatig tekenen'}
          </button>
        </div>
      </div>

      {catDef.safetyDisclaimer && (
        <div className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 p-3.5 flex items-start gap-2.5 text-xs text-[#FDE68A]">
          <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <div>
            <strong className="text-white">Veiligheidsbeperking (RGB-beeld):</strong>{' '}
            {catDef.safetyDisclaimer}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: Evidence Visual + Before/After + Video Jump */}
        <div className="lg:col-span-7 space-y-4">
          {/* Comparison Mode Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#141619] px-3.5 py-2.5">
            <span className="text-xs text-[#9198A1]">Weergavemodus bewijsframe</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'single', label: 'Detail + kader', icon: CheckCircle2 },
                  { id: 'slider', label: 'Slider voor/na', icon: SlidersHorizontal },
                  { id: 'overlay', label: 'Overlay', icon: Layers },
                  { id: 'side-by-side', label: 'Naast elkaar', icon: Columns2 },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={m.id !== 'single' && !damage.referenceFrameUrl}
                  onClick={() => setCompareMode(m.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 ${
                    compareMode === m.id
                      ? 'bg-[#FF6A00] text-white'
                      : 'text-[#9198A1] hover:text-white bg-[#090A0C]'
                  }`}
                >
                  <m.icon className="w-3.5 h-3.5" />
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Main Frame Container */}
          {currentFrame && (
            <div className="rounded-xl border border-white/10 bg-[#050608] overflow-hidden">
              {compareMode === 'single' && (
                <div className="bg-black flex items-center justify-center min-h-[240px]">
                  <div
                    ref={imgBoxRef}
                    onPointerDown={handleBoxPointerDown}
                    onPointerMove={handleBoxPointerMove}
                    onPointerUp={handleBoxPointerUp}
                    className={`relative inline-block select-none ${draggingBbox ? 'cursor-crosshair' : ''}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentFrame.dataUrl}
                      alt={damage.partLabel}
                      className="block max-h-[440px] max-w-full w-auto h-auto"
                      draggable={false}
                    />
                    <div
                      className="absolute border-2 border-[#FF6A00] bg-[#FF6A00]/15 pointer-events-none"
                      style={{
                        left: `${editBbox.x * 100}%`,
                        top: `${editBbox.y * 100}%`,
                        width: `${editBbox.width * 100}%`,
                        height: `${editBbox.height * 100}%`,
                      }}
                    >
                      <span className="absolute -top-5 left-0 bg-[#FF6A00] text-white font-mono text-[10px] px-1.5 py-0.5 whitespace-nowrap">
                        {damage.categoryLabel}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {compareMode === 'slider' && damage.referenceFrameUrl && (
                <div className="p-3 space-y-2">
                  <div className="relative w-full aspect-video overflow-hidden rounded-lg bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentFrame.dataUrl}
                      alt="Huidige opname"
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={damage.referenceFrameUrl}
                        alt="Referentie"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-[#FF6A00]"
                      style={{ left: `${sliderPos}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#9198A1]">
                    <span>Referentie</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sliderPos}
                      onChange={(e) => setSliderPos(Number(e.target.value))}
                      className="flex-1 accent-[#FF6A00]"
                    />
                    <span>Huidig</span>
                  </div>
                </div>
              )}

              {compareMode === 'overlay' && damage.referenceFrameUrl && (
                <div className="p-3 space-y-2">
                  <div className="relative w-full aspect-video overflow-hidden rounded-lg bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={damage.referenceFrameUrl}
                      alt="Referentie"
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentFrame.dataUrl}
                      alt="Huidig"
                      style={{ opacity: overlayOpacity / 100 }}
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#9198A1]">
                    <span>Transparantie huidig: {overlayOpacity}%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={overlayOpacity}
                      onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                      className="flex-1 accent-[#FF6A00]"
                    />
                  </div>
                </div>
              )}

              {compareMode === 'side-by-side' && damage.referenceFrameUrl && (
                <div className="grid sm:grid-cols-2 gap-2 p-2">
                  <div className="space-y-1">
                    <div className="text-[11px] text-[#9198A1] px-1">Referentiebeeld</div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={damage.referenceFrameUrl}
                      alt="Referentie"
                      className="w-full h-56 object-contain bg-black rounded"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] text-[#9198A1] px-1">Huidige opname</div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentFrame.dataUrl}
                      alt="Huidig"
                      className="w-full h-56 object-contain bg-black rounded"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Real Video Playback with Timestamp Jump & Frame Stepping */}
          <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">
                Originele inspectievideo (spring direct naar {damage.timestampSec.toFixed(2)}s)
              </div>
              {videoUrl && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepVideo(-0.1)}
                    className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#090A0C] px-2.5 py-1.5 text-xs text-white"
                  >
                    <StepBack className="w-3.5 h-3.5" /> -0.1s
                  </button>
                  <button
                    type="button"
                    onClick={jumpToTimestamp}
                    className="inline-flex items-center gap-1 rounded bg-[#FF6A00] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Play className="w-3.5 h-3.5" /> Spring naar moment
                  </button>
                  <button
                    type="button"
                    onClick={() => stepVideo(0.1)}
                    className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#090A0C] px-2.5 py-1.5 text-xs text-white"
                  >
                    +0.1s <StepForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                playsInline
                onLoadedMetadata={() => {
                  if (videoRef.current) videoRef.current.currentTime = damage.timestampSec;
                }}
                className="w-full max-h-72 rounded-lg bg-black"
              />
            ) : (
              <p className="text-xs text-[#9198A1]">
                Geen videobestand beschikbaar voor deze inspectie (mogelijk betrof het een losse foto of
                is de lokale videoblob opgeschoond).
              </p>
            )}
          </div>
        </div>

        {/* Right: Human Review, Corrections & Active Learning Feedback */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Menselijke beoordeling & correctie</h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#9198A1] mb-1">Onderdeel</label>
                <select
                  value={editPartId}
                  onChange={(e) => setEditPartId(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white min-h-[42px]"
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
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-white min-h-[42px]"
                >
                  {DAMAGE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} {c.supportTier === 'experimental' ? '(Exp)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#9198A1] mb-1">Notitie / motivatie inspecteur</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optionele toelichting voor het dossier of rapport..."
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white focus:border-[#FF6A00] focus:outline-none"
                />
              </div>
            </div>

            {/* Section 16 Review Actions */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => applyReview('confirmed')}
                className="rounded-lg bg-[#22C55E] hover:bg-[#1ea851] text-[#090A0C] font-semibold text-xs py-2.5 px-3 min-h-[42px]"
              >
                Bevestig schade
              </button>
              <button
                type="button"
                onClick={() => applyReview('rejected_no_damage')}
                className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#FCA5A5] font-semibold text-xs py-2.5 px-3 min-h-[42px]"
              >
                Afwijzen (geen schade)
              </button>
              <button
                type="button"
                onClick={() => applyReview('known_existing')}
                className="rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white text-xs py-2 px-3 min-h-[40px]"
              >
                Bestaande schade
              </button>
              <button
                type="button"
                onClick={() => applyReview('reflection')}
                className="rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white text-xs py-2 px-3 min-h-[40px]"
              >
                Reflectie
              </button>
              <button
                type="button"
                onClick={() => applyReview('dirt')}
                className="rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white text-xs py-2 px-3 min-h-[40px]"
              >
                Vuil / waterdruppel
              </button>
              <button
                type="button"
                onClick={() => applyReview('insufficient_visibility')}
                className="rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white text-xs py-2 px-3 min-h-[40px]"
              >
                Onvoldoende zichtbaar
              </button>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-2">
              <div className="text-[11px] text-[#9198A1]">
                Active-learning datasetfeedback (alleen bij expliciete toestemming in Privacy-beheer)
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => saveAsTrainingSample(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3 py-2 text-xs text-white"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-[#22C55E]" />
                  Bewaar als positief voorbeeld
                </button>
                <button
                  type="button"
                  onClick={() => saveAsTrainingSample(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 px-3 py-2 text-xs text-white"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-[#F59E0B]" />
                  Bewaar als hard negative
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-1.5 text-xs">
            <div className="font-semibold text-white">Technische herkomst</div>
            <div className="flex justify-between text-[#9198A1]">
              <span>Grootteklasse</span>
              <span className="text-white">{damage.sizeClass}</span>
            </div>
            <div className="flex justify-between text-[#9198A1]">
              <span>Gekalibreerde zekerheid</span>
              <span className="font-mono text-white">
                {damage.calibratedConfidence !== null ? `${Math.round(damage.calibratedConfidence * 100)}%` : 'Niet gekalibreerd'}
              </span>
            </div>
            <div className="flex justify-between text-[#9198A1]">
              <span>Samengevoegde kandidaten</span>
              <span className="font-mono text-white">{damage.mergedCandidateCount} ({damage.temporalFrameCount} frames)</span>
            </div>
            <div className="text-[11px] text-[#9198A1] pt-1">{damage.sizeConfidenceNote}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
