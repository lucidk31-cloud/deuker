'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Flashlight,
  Pause,
  Play,
  Square,
  Upload,
  Video,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { Vehicle3DModel } from '@/components/Vehicle3DModel';
import { analyzeCanvasImageData, detectDeviceCapabilities } from '@/lib/engine/frame-analyzer';
import { saveRecordingRecovery } from '@/lib/storage/idb';
import { FrameQualityMetrics, PartCoverageRecord } from '@/lib/types';
import { getPartsForBodyType } from '@/lib/vehicle-catalog';

export function LiveScannerScreen() {
  const {
    workspace,
    pendingScan,
    selectedVehicleId,
    navigate,
    runInspectionPipeline,
    showToast,
  } = useDeuker();

  const vehicle =
    workspace.vehicles.find((v) => v.id === (pendingScan?.vehicleId ?? selectedVehicleId)) ??
    workspace.vehicles[0];

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'ready' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraLabel, setCameraLabel] = useState('');
  const [resolutionStr, setResolutionStr] = useState('');
  const [actualFps, setActualFps] = useState(0);
  const [focusMode, setFocusMode] = useState('onbekend');
  const [mimeType, setMimeType] = useState('');
  const [liveMetrics, setLiveMetrics] = useState<FrameQualityMetrics | null>(null);
  const [show3DPreview, setShow3DPreview] = useState(false);

  const capabilities = detectDeviceCapabilities();

  const stopCamera = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  // Recording timer
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recordingState]);

  // Live pixel-level CV quality loop (every 450ms while camera stream is active)
  useEffect(() => {
    if (cameraState !== 'ready') return;
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 135;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const interval = window.setInterval(() => {
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { metrics, grayBuffer } = analyzeCanvasImageData(
        data,
        videoEl.videoWidth,
        videoEl.videoHeight,
        prevGrayRef.current,
      );
      prevGrayRef.current = grayBuffer;
      setLiveMetrics(metrics);
    }, 450);

    return () => window.clearInterval(interval);
  }, [cameraState]);

  const startCamera = async () => {
    setCameraState('starting');
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError(
        'Camera-API (getUserMedia) wordt niet ondersteund in deze browser of vereist HTTPS. Gebruik hieronder "Video of foto uploaden".',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track.getSettings();
      const caps = typeof track.getCapabilities === 'function' ? (track.getCapabilities() as Record<string, unknown>) : {};

      setCameraLabel(track.label || 'Achtercamera');
      setResolutionStr(`${settings.width || 0}x${settings.height || 0}`);
      setActualFps(Math.round(settings.frameRate || 0));
      setTorchSupported(Boolean(caps.torch));
      setFocusMode(
        Array.isArray(caps.focusMode) ? String(caps.focusMode[0]) : String((settings as Record<string, unknown>).focusMode || 'auto'),
      );

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState('ready');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Geen toegang tot camera.';
      setCameraState('error');
      setCameraError(
        `Camera niet beschikbaar (${msg}). Controleer cameramachtigingen in Safari/iOS of upload direct een opgenomen video.`,
      );
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      showToast('Zaklamp kon niet worden geschakeld op deze lens.');
    }
  };

  const startRecording = () => {
    if (!streamRef.current || !vehicle) return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('MediaRecorder niet ondersteund in deze browser — gebruik video-upload.');
      return;
    }

    chunksRef.current = [];
    const chosenMime = capabilities.preferredRecordingMimeType;
    setMimeType(chosenMime);

    try {
      const recorder = MediaRecorder.isTypeSupported(chosenMime)
        ? new MediaRecorder(streamRef.current, { mimeType: chosenMime, videoBitsPerSecond: 4_500_000 })
        : new MediaRecorder(streamRef.current);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          // Flush recovery chunk periodically to IndexedDB for iOS Safari interruption resilience
          if (chunksRef.current.length % 4 === 0) {
            const partialBlob = new Blob(chunksRef.current, { type: recorder.mimeType || chosenMime });
            void saveRecordingRecovery({
              id: `rec-${Date.now()}`,
              vehicleId: vehicle.id,
              plate: vehicle.plate,
              inspectionType: pendingScan?.inspectionType || 'interim',
              mimeType: recorder.mimeType || chosenMime,
              updatedAt: new Date().toISOString(),
              blob: partialBlob,
            });
          }
        }
      };

      recorderRef.current = recorder;
      recorder.start(1000);
      setElapsedSec(0);
      setRecordingState('recording');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Kon video-opname niet starten.');
    }
  };

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (recordingState === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      setRecordingState('paused');
    } else if (recordingState === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      setRecordingState('recording');
    }
  };

  const finishAndAnalyze = () => {
    const rec = recorderRef.current;
    if (!rec || !vehicle) return;

    rec.onstop = async () => {
      const finalBlob = new Blob(chunksRef.current, {
        type: rec.mimeType || mimeType || 'video/mp4',
      });
      stopCamera();
      setRecordingState('idle');
      if (finalBlob.size === 0) {
        showToast('Geen videodata opgenomen. Probeer opnieuw of upload een bestand.');
        return;
      }
      navigate('analyze');
      try {
        await runInspectionPipeline({
          vehicleId: vehicle.id,
          inspectionType: pendingScan?.inspectionType || 'interim',
          mediaBlob: finalBlob,
          useCarbonHighThinking: pendingScan?.useCarbonHighThinking,
          analysisMode: pendingScan?.analysisMode,
          cameraTelemetry: {
            activeCameraLabel: cameraLabel,
            resolution: resolutionStr,
            actualFps,
            mimeType: rec.mimeType || mimeType,
            torchSupported,
            focusMode,
            droppedFrames: 0,
          },
        });
      } catch {
        // handled in AnalyzeScreen
      }
    };

    try {
      rec.stop();
    } catch {
      showToast('Kon opname niet afronden.');
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !vehicle) return;
    stopCamera();
    const isImage = file.type.startsWith('image/');
    navigate('analyze');
    try {
      await runInspectionPipeline({
        vehicleId: vehicle.id,
        inspectionType: pendingScan?.inspectionType || (isImage ? 'partial' : 'video_analysis'),
        mediaBlob: file,
        isImage,
        useCarbonHighThinking: pendingScan?.useCarbonHighThinking,
        analysisMode: pendingScan?.analysisMode,
        cameraTelemetry: {
          activeCameraLabel: isImage ? `Afbeelding (${file.name})` : `Video-upload (${file.name})`,
          mimeType: file.type,
        },
      });
    } catch {
      // handled in AnalyzeScreen
    }
  };

  if (!vehicle) {
    return (
      <div className="max-w-xl mx-auto rounded-xl border border-white/10 bg-[#141619] p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Geen voertuig geselecteerd</h2>
        <p className="text-sm text-[#9198A1]">
          Scan of kies eerst een kenteken voordat u een live voertuigscan of video-analyse start.
        </p>
        <button
          type="button"
          onClick={() => navigate('plate-scanner')}
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-sm font-medium text-white"
        >
          Naar kentekenscanner
        </button>
      </div>
    );
  }

  const blankParts: PartCoverageRecord[] = getPartsForBodyType(vehicle.bodyType).map((p) => ({
    partId: p.id,
    label: p.label,
    side: p.side,
    mandatory: p.mandatoryInFullScan,
    visibility: 0,
    sharpness: 0,
    effectiveResolution: 0,
    exposure: 0,
    viewingAngle: 0,
    occlusion: 0,
    multiViewEvidence: 0,
    usableAngles: 0,
    evidenceFrameIds: [],
    weightedScore: 0,
    meetsHardMinimums: false,
    state: 'uninspected',
  }));

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const primaryHint =
    liveMetrics?.coachingHints[0] ??
    (recordingState === 'recording'
      ? 'Loop rustig rond het voertuig op 1 tot 1,5 meter afstand.'
      : 'Start de camera of upload een video uit uw galerij.');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              navigate('inspection-select');
            }}
            className="p-2 rounded-lg border border-white/10 bg-[#141619] text-[#9198A1] hover:text-white"
            aria-label="Terug"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg sm:text-xl font-semibold font-display text-white">
              Live Scanner · {vehicle.plate}
            </h1>
            <p className="text-xs text-[#9198A1]">
              {vehicle.make} {vehicle.model} · Type: {pendingScan?.inspectionType || 'interim'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShow3DPreview((v) => !v)}
            className="rounded-lg border border-white/10 bg-[#141619] px-3 py-2 text-xs font-medium text-[#9198A1] hover:text-white"
          >
            {show3DPreview ? 'Verberg 3D-gids' : '3D-dekkingsgids'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#FF6A00]/40 bg-[#FF6A00]/10 hover:bg-[#FF6A00]/20 px-3 py-2 text-xs font-medium text-[#FF6A00]"
          >
            <Upload className="w-4 h-4" />
            Video / foto uploaden
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            onChange={handleFileSelected}
            className="hidden"
          />
        </div>
      </div>

      {/* Main camera viewport */}
      <div className="relative rounded-xl border border-white/10 bg-[#050608] overflow-hidden min-h-[360px] sm:min-h-[460px] flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-[380px] sm:h-[480px] object-cover ${cameraState === 'ready' ? 'block' : 'hidden'}`}
        />

        {cameraState !== 'ready' && (
          <div className="p-6 text-center max-w-md space-y-4">
            <div className="mx-auto w-14 h-14 rounded-xl bg-[#141619] border border-white/10 flex items-center justify-center text-[#FF6A00]">
              <Camera className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-white">
                {cameraState === 'starting' ? 'Camera wordt geopend...' : 'Klaar voor live voertuigopname'}
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                DEUKER analyseert scherpte, belichting, reflectie en bewegingsonscherpte live tijdens de opname en slaat herstelchunks op in IndexedDB.
              </p>
            </div>
            {cameraError && (
              <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-left text-xs text-[#FCA5A5] flex gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                <span>{cameraError}</span>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
              <button
                type="button"
                onClick={startCamera}
                disabled={cameraState === 'starting'}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] disabled:opacity-50 px-5 py-3 text-sm font-medium text-white min-h-[44px]"
              >
                <Video className="w-4 h-4" />
                Activeer achtercamera
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#141619] hover:bg-white/5 px-5 py-3 text-sm font-medium text-white min-h-[44px]"
              >
                <Upload className="w-4 h-4" />
                Bestaande video kiezen
              </button>
            </div>
          </div>
        )}

        {/* Live HUD overlays when camera is ready */}
        {cameraState === 'ready' && (
          <>
            {/* Top-left live recording indicator & quality bar */}
            <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none">
              <div className="rounded-lg bg-[#090A0C]/85 border border-white/10 px-3 py-2 text-xs space-y-1 max-w-[75%]">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      recordingState === 'recording'
                        ? 'bg-[#EF4444]'
                        : recordingState === 'paused'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#22C55E]'
                    }`}
                  />
                  <span className="font-mono font-medium text-white tabular-nums">
                    {recordingState === 'recording'
                      ? `REC ${formatTimer(elapsedSec)}`
                      : recordingState === 'paused'
                        ? `GEPAUZEERD ${formatTimer(elapsedSec)}`
                        : 'CAMERA GEREED'}
                  </span>
                </div>
                <p className="text-[11px] text-[#E2E8F0]">{primaryHint}</p>
              </div>

              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`pointer-events-auto p-2.5 rounded-lg border min-w-[44px] min-h-[44px] flex items-center justify-center ${
                    torchOn
                      ? 'bg-[#FF6A00] border-[#FF6A00] text-white'
                      : 'bg-[#090A0C]/85 border-white/15 text-white'
                  }`}
                  aria-label="Zaklamp schakelen"
                >
                  <Flashlight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Developer Mode real-time telemetry overlay */}
            {workspace.settings.developerMode && liveMetrics && (
              <div className="absolute top-20 right-3 rounded-lg bg-[#090A0C]/90 border border-[#FF6A00]/40 p-2.5 font-mono text-[10px] text-[#E2E8F0] space-y-0.5 tabular-nums">
                <div className="text-[#FF6A00] font-semibold">DEV TELEMETRY (LIVE)</div>
                <div>RES: {resolutionStr} · {actualFps} fps</div>
                <div>SHARP: {liveMetrics.sharpness} · EXP: {liveMetrics.exposure}</div>
                <div>BLUR: {liveMetrics.motionBlur} · REFL: {liveMetrics.reflectionScore}</div>
                <div>DELTA: {liveMetrics.sceneDelta} · SCORE: {liveMetrics.compositeScore}</div>
                <div>MIME: {mimeType || capabilities.preferredRecordingMimeType}</div>
              </div>
            )}

            {/* Bottom ergonomic iPhone 16 thumb controls */}
            <div className="absolute bottom-4 inset-x-4 flex items-center justify-center gap-3">
              {recordingState === 'idle' ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-6 py-3.5 text-sm font-semibold text-white min-h-[48px] shadow-lg"
                >
                  <Video className="w-4 h-4" />
                  Start rondgang-opname
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#141619]/95 border border-white/15 px-4 py-3 text-sm font-medium text-white min-h-[48px]"
                  >
                    {recordingState === 'paused' ? (
                      <>
                        <Play className="w-4 h-4 text-[#22C55E]" /> Hervatten
                      </>
                    ) : (
                      <>
                        <Pause className="w-4 h-4 text-[#F59E0B]" /> Pauze
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={finishAndAnalyze}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#22C55E] hover:bg-[#1ea851] px-5 py-3 text-sm font-semibold text-[#090A0C] min-h-[48px]"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    Inspectie afronden
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Measured live quality strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Scherpte (Laplacian)</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round(liveMetrics.sharpness * 100)}%` : '—'}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Belichting</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round(liveMetrics.exposure * 100)}%` : '—'}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Reflectierisico</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round(liveMetrics.reflectionScore * 100)}%` : '—'}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Bewegingsonscherpte</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round(liveMetrics.motionBlur * 100)}%` : '—'}
          </div>
        </div>
      </div>

      {/* Walkaround checklist & optional 3D template */}
      <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Rondgang-richtlijn voor volledige dekking</h3>
          <span className="text-xs font-mono text-[#9198A1]">
            Codec: {capabilities.preferredRecordingMimeType}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs text-[#9198A1]">
          {[
            '1. Voorzijde & kenteken',
            '2. Linkervoorwiel & velg',
            '3. Linkerzijde & spiegel',
            '4. Achterzijde & bumper',
            '5. Rechterzijde & wielen',
            '6. Close-up bij schade',
          ].map((step) => (
            <div key={step} className="rounded-md bg-[#090A0C] border border-white/5 px-2.5 py-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#FF6A00] shrink-0" />
              <span>{step}</span>
            </div>
          ))}
        </div>
      </div>

      {show3DPreview && (
        <Vehicle3DModel bodyType={vehicle.bodyType} parts={blankParts} heightClass="h-[260px]" compact />
      )}
    </div>
  );
}
