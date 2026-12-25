'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Flashlight,
  Focus,
  Pause,
  Play,
  RotateCcw,
  Scan,
  SkipForward,
  Sparkles,
  Square,
  Upload,
  Video,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { Vehicle3DModel } from '@/components/Vehicle3DModel';
import { analyzeCanvasImageData, detectDeviceCapabilities } from '@/lib/engine/frame-analyzer';
import {
  computeBufferDelta,
  computeSpatialFramingStats,
  evaluateGuidedCaptureFrame,
  FULL_WALKAROUND_STEPS,
  GuidancePhase,
  GuidedCaptureStep,
  GuidedFrameEvaluation,
  PARTIAL_CAPTURE_STEPS,
} from '@/lib/engine/capture-guidance';
import { saveRecordingRecovery } from '@/lib/storage/idb';
import { ExtractedFrame, FrameQualityMetrics, PartCoverageRecord } from '@/lib/types';
import { getPartsForBodyType } from '@/lib/vehicle-catalog';

type ScannerMode = 'guided' | 'free_video';

interface CapturedAngleRecord {
  stepId: string;
  frame: ExtractedFrame;
}

const HOLD_TICK_INCREMENT = 15; // ~7 good ticks at 150ms = ~1.05s steady lock
const HOLD_TICK_DECAY = 18;
const CAPTURED_FLASH_MS = 850;
const MOVE_NEXT_MAX_MS = 3200;

function DirectionBadge({
  phase,
  evaluation,
}: {
  phase: GuidancePhase;
  evaluation: GuidedFrameEvaluation | null;
}) {
  if (phase !== 'searching' || !evaluation || evaluation.direction === 'none') return null;
  const map: Record<string, { icon: React.ReactNode; label: string }> = {
    left: { icon: <ArrowLeft className="w-4 h-4" />, label: 'Iets naar links' },
    right: { icon: <ArrowRight className="w-4 h-4" />, label: 'Iets naar rechts' },
    up: { icon: <ArrowUp className="w-4 h-4" />, label: 'Iets omhoog' },
    down: { icon: <ArrowDown className="w-4 h-4" />, label: 'Iets omlaag' },
    closer: { icon: <ZoomIn className="w-4 h-4" />, label: 'Kom dichterbij' },
    steady: { icon: <Focus className="w-4 h-4" />, label: 'Houd rustiger' },
    angle: { icon: <RotateCcw className="w-4 h-4" />, label: 'Kleine hoekstap' },
  };
  const item = map[evaluation.direction];
  if (!item) return null;
  return (
    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FF6A00] px-3 py-1 text-xs font-semibold text-white shadow-md">
      {item.icon}
      <span>{item.label}</span>
    </div>
  );
}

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

  const steps: GuidedCaptureStep[] = useMemo(
    () =>
      pendingScan?.inspectionType === 'partial'
        ? PARTIAL_CAPTURE_STEPS
        : FULL_WALKAROUND_STEPS,
    [pendingScan?.inspectionType],
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const lastCapturedGrayRef = useRef<Uint8Array | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rollDegRef = useRef<number | null>(null);
  const scanStartTimeRef = useRef<number>(0);

  // Refs synced with guided state machine so the 150ms interval never sees stale closures
  const phaseRef = useRef<GuidancePhase>('searching');
  const holdProgressRef = useRef<number>(0);
  const activeStepIdxRef = useRef<number>(0);
  const capturedMapRef = useRef<Record<string, CapturedAngleRecord>>({});
  const moveNextSinceRef = useRef<number>(0);
  const capturingLockRef = useRef<boolean>(false);
  const finishingRef = useRef<boolean>(false);
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const voiceEnabledRef = useRef<boolean>(true);
  const scannerModeRef = useRef<ScannerMode>('guided');

  const [scannerMode, setScannerMode] = useState<ScannerMode>('guided');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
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

  // Guided auto-capture UI state
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [phase, setPhase] = useState<GuidancePhase>('searching');
  const [holdProgress, setHoldProgress] = useState(0);
  const [evaluation, setEvaluation] = useState<GuidedFrameEvaluation | null>(null);
  const [capturedAngles, setCapturedAngles] = useState<Record<string, CapturedAngleRecord>>({});
  const [rollDegDisplay, setRollDegDisplay] = useState<number | null>(null);

  const capabilities = useMemo(() => detectDeviceCapabilities(), []);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    scannerModeRef.current = scannerMode;
  }, [scannerMode]);

  const ensureAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtxRef.current = new Ctx();
      }
    }
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const playHoldTick = useCallback(() => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.035, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch {
      // AudioContext blocked before gesture
    }
  }, [ensureAudioContext]);

  const playLockChime = useCallback(() => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const freqs = [660, 990];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.085);
        gain.gain.setValueAtTime(0.08, now + idx * 0.085);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.085);
        osc.stop(now + idx * 0.085 + 0.18);
      });
    } catch {
      // Audio unavailable
    }
  }, [ensureAudioContext]);

  const speakCoach = useCallback((text: string, force = false) => {
    if (!voiceEnabledRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = Date.now();
    if (!force && lastSpokenRef.current.text === text && now - lastSpokenRef.current.at < 3500) {
      return;
    }
    if (!force && now - lastSpokenRef.current.at < 1900) return;
    lastSpokenRef.current = { text, at: now };
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'nl-NL';
      u.rate = 1.08;
      u.pitch = 1.0;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore synthesis failure
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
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
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Listen to device orientation for tilt check (safe fallback when sensor not available)
  useEffect(() => {
    if (cameraState !== 'ready' || typeof window === 'undefined') return;
    const handleOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.gamma === null || ev.beta === null) {
        rollDegRef.current = null;
        return;
      }
      const isPortrait = window.innerHeight >= window.innerWidth;
      if (isPortrait) {
        // When holding phone upright in portrait, gamma measures sideways roll; ignore gimbal lock near vertical
        rollDegRef.current = Math.abs(ev.beta) < 78 ? ev.gamma : null;
      } else {
        rollDegRef.current = Math.abs(ev.gamma) < 78 ? ev.beta : null;
      }
    };
    window.addEventListener('deviceorientation', handleOrientation);
    return () => window.removeEventListener('deviceorientation', handleOrientation);
  }, [cameraState]);

  // Recording timer
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recordingState]);

  const startBackgroundRecorder = useCallback(
    (stream: MediaStream) => {
      if (!vehicle || typeof MediaRecorder === 'undefined') return;
      if (recorderRef.current && recorderRef.current.state === 'recording') return;

      chunksRef.current = [];
      const chosenMime = capabilities.preferredRecordingMimeType;
      setMimeType(chosenMime);

      try {
        const recorder = MediaRecorder.isTypeSupported(chosenMime)
          ? new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: 4_500_000 })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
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
        scanStartTimeRef.current = performance.now();
        setElapsedSec(0);
        setRecordingState('recording');
      } catch {
        // Guided mode still works via direct HD keyframes even if MediaRecorder fails
      }
    },
    [capabilities.preferredRecordingMimeType, pendingScan?.inspectionType, vehicle],
  );

  const finalizeGuidedInspection = useCallback(
    async (allCaptured: Record<string, CapturedAngleRecord>) => {
      if (!vehicle || finishingRef.current) return;
      const orderedFrames = steps
        .map((s) => allCaptured[s.id]?.frame)
        .filter((f): f is ExtractedFrame => Boolean(f));

      if (orderedFrames.length === 0) {
        showToast('Leg eerst minimaal één hoek vast voordat u analyseert.');
        return;
      }

      finishingRef.current = true;
      const rec = recorderRef.current;

      const dispatchPipeline = async (videoBlob: Blob) => {
        stopCamera();
        setRecordingState('idle');
        navigate('analyze');
        try {
          await runInspectionPipeline({
            vehicleId: vehicle.id,
            inspectionType: pendingScan?.inspectionType || 'interim',
            mediaBlob: videoBlob,
            preCapturedFrames: orderedFrames,
            useCarbonHighThinking: pendingScan?.useCarbonHighThinking,
            analysisMode: pendingScan?.analysisMode,
            cameraTelemetry: {
              activeCameraLabel: cameraLabel || 'Achtercamera (Begeleide Auto-Scan)',
              resolution: resolutionStr,
              actualFps,
              mimeType: rec?.mimeType || mimeType || 'image/jpeg',
              torchSupported,
              focusMode,
              droppedFrames: 0,
            },
          });
        } catch {
          // Handled in AnalyzeScreen
        } finally {
          finishingRef.current = false;
        }
      };

      if (rec && rec.state !== 'inactive') {
        rec.onstop = () => {
          const finalBlob = new Blob(chunksRef.current, {
            type: rec.mimeType || mimeType || 'video/mp4',
          });
          void dispatchPipeline(finalBlob);
        };
        try {
          rec.stop();
        } catch {
          void dispatchPipeline(new Blob([], { type: 'video/mp4' }));
        }
      } else {
        void dispatchPipeline(new Blob([], { type: 'video/mp4' }));
      }
    },
    [
      actualFps,
      cameraLabel,
      focusMode,
      mimeType,
      navigate,
      pendingScan,
      resolutionStr,
      runInspectionPipeline,
      showToast,
      steps,
      stopCamera,
      torchSupported,
      vehicle,
    ],
  );

  const captureCurrentAngleFrame = useCallback(
    (metrics: FrameQualityMetrics, graySnapshot: Uint8Array | null) => {
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.videoWidth === 0 || capturingLockRef.current) return;
      capturingLockRef.current = true;

      const step = steps[activeStepIdxRef.current];
      if (!step) {
        capturingLockRef.current = false;
        return;
      }

      // Snap crisp full-HD keyframe (up to 1600px wide, JPEG 0.90) directly from live camera feed
      const scale = Math.min(1, 1600 / videoEl.videoWidth);
      const outW = Math.max(320, Math.round(videoEl.videoWidth * scale));
      const outH = Math.max(240, Math.round(videoEl.videoHeight * scale));
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = outW;
      snapCanvas.height = outH;
      const snapCtx = snapCanvas.getContext('2d');
      if (!snapCtx) {
        capturingLockRef.current = false;
        return;
      }
      snapCtx.drawImage(videoEl, 0, 0, outW, outH);
      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.9);
      const timestampSec = Number(
        Math.max(0, (performance.now() - (scanStartTimeRef.current || performance.now())) / 1000).toFixed(2),
      );

      const frame: ExtractedFrame = {
        id: `guided-${step.id}-${Date.now().toString(36)}`,
        timestampSec,
        dataUrl,
        width: outW,
        height: outH,
        quality: metrics,
        selectionReason: 'quality_peak',
        detectedSide: step.side,
      };

      const nextMap: Record<string, CapturedAngleRecord> = {
        ...capturedMapRef.current,
        [step.id]: { stepId: step.id, frame },
      };
      capturedMapRef.current = nextMap;
      setCapturedAngles(nextMap);

      if (graySnapshot) {
        lastCapturedGrayRef.current = new Uint8Array(graySnapshot);
      }

      // Instant Bank-App / Face-ID style confirmation feedback
      playLockChime();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([35, 30, 65]);
        } catch {
          // ignore
        }
      }

      phaseRef.current = 'captured';
      holdProgressRef.current = 100;
      setPhase('captured');
      setHoldProgress(100);

      // Find next uncaptured step
      const nextUncapturedIdx = steps.findIndex((s, i) => i > activeStepIdxRef.current && !nextMap[s.id]);
      const fallbackUncapturedIdx =
        nextUncapturedIdx !== -1 ? nextUncapturedIdx : steps.findIndex((s) => !nextMap[s.id]);

      if (fallbackUncapturedIdx === -1) {
        speakCoach('Alle hoeken zijn scherp vastgelegd. De schade-analyse start nu.', true);
        window.setTimeout(() => {
          capturingLockRef.current = false;
          void finalizeGuidedInspection(nextMap);
        }, 950);
      } else {
        const nextStep = steps[fallbackUncapturedIdx];
        speakCoach(`Vastgelegd! ${nextStep.voiceMovePrompt}`, true);
        window.setTimeout(() => {
          activeStepIdxRef.current = fallbackUncapturedIdx;
          setActiveStepIdx(fallbackUncapturedIdx);
          phaseRef.current = 'move_next';
          holdProgressRef.current = 0;
          moveNextSinceRef.current = performance.now();
          setPhase('move_next');
          setHoldProgress(0);
          capturingLockRef.current = false;
        }, CAPTURED_FLASH_MS);
      }
    },
    [finalizeGuidedInspection, playLockChime, speakCoach, steps],
  );

  // Live 150ms (6.6 FPS) computer-vision guidance & hold-to-lock loop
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

      if (scannerModeRef.current !== 'guided' || finishingRef.current) return;

      const framing = computeSpatialFramingStats(grayBuffer, canvas.width, canvas.height);
      const anchorDelta = lastCapturedGrayRef.current
        ? computeBufferDelta(grayBuffer, lastCapturedGrayRef.current)
        : 1;

      const evalRes = evaluateGuidedCaptureFrame({
        metrics,
        framing,
        rollDeg: rollDegRef.current,
        anchorDelta,
      });
      setEvaluation(evalRes);
      setRollDegDisplay(rollDegRef.current !== null ? Math.round(rollDegRef.current) : null);

      const curPhase = phaseRef.current;
      if (curPhase === 'captured') return;

      if (curPhase === 'move_next') {
        const waitedMs = performance.now() - moveNextSinceRef.current;
        if (evalRes.movedEnoughForNext || waitedMs >= MOVE_NEXT_MAX_MS) {
          phaseRef.current = 'searching';
          setPhase('searching');
        }
        return;
      }

      if (evalRes.readyToHold) {
        if (curPhase !== 'holding') {
          phaseRef.current = 'holding';
          setPhase('holding');
          playHoldTick();
          speakCoach('Houd stil.');
        }
        const nextPct = Math.min(100, holdProgressRef.current + HOLD_TICK_INCREMENT);
        holdProgressRef.current = nextPct;
        setHoldProgress(nextPct);
        if (nextPct >= 100) {
          captureCurrentAngleFrame(metrics, grayBuffer);
        }
      } else {
        if (holdProgressRef.current > 0) {
          const decayed = Math.max(0, holdProgressRef.current - HOLD_TICK_DECAY);
          holdProgressRef.current = decayed;
          setHoldProgress(decayed);
          if (decayed === 0 && phaseRef.current === 'holding') {
            phaseRef.current = 'searching';
            setPhase('searching');
          }
        } else if (curPhase !== 'searching') {
          phaseRef.current = 'searching';
          setPhase('searching');
        }
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [cameraState, captureCurrentAngleFrame, playHoldTick, speakCoach]);

  const startCamera = async () => {
    ensureAudioContext();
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
      const caps =
        typeof track.getCapabilities === 'function'
          ? (track.getCapabilities() as Record<string, unknown>)
          : {};

      setCameraLabel(track.label || 'Achtercamera');
      setResolutionStr(`${settings.width || 0}x${settings.height || 0}`);
      setActualFps(Math.round(settings.frameRate || 0));
      setTorchSupported(Boolean(caps.torch));
      setFocusMode(
        Array.isArray(caps.focusMode)
          ? String(caps.focusMode[0])
          : String((settings as Record<string, unknown>).focusMode || 'auto'),
      );

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState('ready');

      // Reset guided session cleanly and start background video recording automatically in guided mode
      if (scannerModeRef.current === 'guided') {
        activeStepIdxRef.current = 0;
        phaseRef.current = 'searching';
        holdProgressRef.current = 0;
        capturedMapRef.current = {};
        lastCapturedGrayRef.current = null;
        setActiveStepIdx(0);
        setPhase('searching');
        setHoldProgress(0);
        setCapturedAngles({});
        startBackgroundRecorder(stream);
        if (steps[0]) {
          speakCoach(steps[0].voiceMovePrompt, true);
        }
      }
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

  const handleManualSnap = () => {
    if (!liveMetrics) return;
    captureCurrentAngleFrame(liveMetrics, prevGrayRef.current);
  };

  const handleSkipAngle = () => {
    const nextIdx = (activeStepIdxRef.current + 1) % steps.length;
    activeStepIdxRef.current = nextIdx;
    phaseRef.current = 'searching';
    holdProgressRef.current = 0;
    setActiveStepIdx(nextIdx);
    setPhase('searching');
    setHoldProgress(0);
    if (steps[nextIdx]) {
      speakCoach(`Overgeslagen. ${steps[nextIdx].voiceMovePrompt}`, true);
    }
  };

  const jumpToStep = (idx: number) => {
    activeStepIdxRef.current = idx;
    phaseRef.current = 'searching';
    holdProgressRef.current = 0;
    lastCapturedGrayRef.current = null;
    setActiveStepIdx(idx);
    setPhase('searching');
    setHoldProgress(0);
    if (cameraState === 'ready' && steps[idx]) {
      speakCoach(steps[idx].voiceMovePrompt, true);
    }
  };

  // Free video mode controls
  const startFreeRecording = () => {
    if (!streamRef.current || !vehicle) return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('MediaRecorder niet ondersteund in deze browser — gebruik video-upload.');
      return;
    }
    startBackgroundRecorder(streamRef.current);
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

  const finishFreeVideoAndAnalyze = () => {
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

  const currentStep = steps[activeStepIdx] ?? steps[0];
  const capturedCount = Object.keys(capturedAngles).length;

  // Dynamic Face-ID-style ring colors & copy
  const ringStrokeColor =
    phase === 'captured'
      ? '#22C55E'
      : phase === 'holding'
        ? '#FF6A00'
        : phase === 'move_next'
          ? '#38BDF8'
          : 'rgba(255,255,255,0.6)';

  const visualProgress = phase === 'captured' ? 100 : phase === 'holding' ? holdProgress : 0;

  const guidedHeadline =
    phase === 'captured'
      ? 'YES! Vastgelegd!'
      : phase === 'move_next'
        ? `Ga verder naar: ${currentStep.label}`
        : phase === 'holding'
          ? 'Houd stil... vastleggen'
          : evaluation?.primaryMessage || currentStep.instruction;

  const guidedSubtext =
    phase === 'captured'
      ? `${currentStep.label} haarscherp opgeslagen (${capturedCount}/${steps.length}).`
      : phase === 'move_next'
        ? currentStep.instruction
        : phase === 'holding'
          ? `Blijf even stil hangen (${holdProgress}%)`
          : evaluation?.secondaryMessage || currentStep.instruction;

  return (
    <div className="space-y-4">
      {/* Top bar */}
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
              {vehicle.make} {vehicle.model} ·{' '}
              {scannerMode === 'guided'
                ? `Begeleide Auto-Scan (${capturedCount}/${steps.length} hoeken)`
                : 'Vrije video-opname'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mode switch: Begeleide Auto-Scan vs Vrije video */}
          <div className="inline-flex rounded-lg border border-white/10 bg-[#141619] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setScannerMode('guided');
                if (cameraState === 'ready' && streamRef.current) {
                  startBackgroundRecorder(streamRef.current);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                scannerMode === 'guided'
                  ? 'bg-[#FF6A00] text-white'
                  : 'text-[#9198A1] hover:text-white'
              }`}
            >
              <Scan className="w-3.5 h-3.5" />
              Begeleide Auto-Scan
            </button>
            <button
              type="button"
              onClick={() => setScannerMode('free_video')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                scannerMode === 'free_video'
                  ? 'bg-[#FF6A00] text-white'
                  : 'text-[#9198A1] hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Vrije video
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShow3DPreview((v) => !v)}
            className="rounded-lg border border-white/10 bg-[#141619] px-3 py-2 text-xs font-medium text-[#9198A1] hover:text-white"
          >
            {show3DPreview ? 'Verberg 3D-gids' : '3D-gids'}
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

      {/* Main Camera Viewport */}
      <div className="relative rounded-xl border border-white/10 bg-[#050608] overflow-hidden min-h-[420px] sm:min-h-[500px] flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-[440px] sm:h-[520px] object-cover ${cameraState === 'ready' ? 'block' : 'hidden'}`}
        />

        {cameraState !== 'ready' && (
          <div className="p-6 text-center max-w-md space-y-4">
            <div className="mx-auto w-14 h-14 rounded-xl bg-[#141619] border border-[#FF6A00]/40 flex items-center justify-center text-[#FF6A00]">
              <Scan className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-white">
                {cameraState === 'starting'
                  ? 'Camera wordt geopend...'
                  : 'Begeleide Auto-Scan rond het voertuig'}
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                DEUKER begeleidt u live per hoek met richtingsaanwijzingen. Zodra de hoek, scherpte en
                stabiliteit goed zijn verschijnt <strong className="text-white">&ldquo;Houd stil...&rdquo;</strong> en legt
                de scanner automatisch een haarscherp HD-beeld vast — precies zoals gezichtsherkenning bij een bank-app.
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
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] disabled:opacity-50 px-5 py-3 text-sm font-semibold text-white min-h-[46px]"
              >
                <Camera className="w-4 h-4" />
                Activeer achtercamera
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#141619] hover:bg-white/5 px-5 py-3 text-sm font-medium text-white min-h-[46px]"
              >
                <Upload className="w-4 h-4" />
                Video of foto kiezen
              </button>
            </div>
          </div>
        )}

        {/* LIVE HUD OVERLAYS */}
        {cameraState === 'ready' && (
          <>
            {/* Top HUD bar */}
            <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none z-20">
              {scannerMode === 'guided' ? (
                <div className="rounded-xl bg-[#090A0C]/85 backdrop-blur-sm border border-white/15 px-3.5 py-2.5 max-w-[76%] space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 rounded bg-[#FF6A00]/20 border border-[#FF6A00]/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#FF6A00]">
                      HOEK {activeStepIdx + 1}/{steps.length}
                    </span>
                    <span className="text-xs font-semibold text-white">{currentStep.label}</span>
                    {recordingState === 'recording' && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#9198A1] tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                        {formatTimer(elapsedSec)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#CBD5E1] leading-snug">{currentStep.instruction}</p>
                </div>
              ) : (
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
                          : 'VRIJE VIDEO GEREED'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#E2E8F0]">
                    {liveMetrics?.coachingHints[0] ?? 'Loop rustig rond het voertuig op 1 tot 1,5 meter afstand.'}
                  </p>
                </div>
              )}

              {/* Right quick toggles: Voice coach + Torch */}
              <div className="flex items-center gap-1.5 pointer-events-auto">
                {scannerMode === 'guided' && (
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled((v) => !v)}
                    className={`p-2.5 rounded-lg border min-w-[44px] min-h-[44px] flex items-center justify-center ${
                      voiceEnabled
                        ? 'bg-[#090A0C]/85 border-[#FF6A00]/50 text-[#FF6A00]'
                        : 'bg-[#090A0C]/85 border-white/15 text-[#9198A1]'
                    }`}
                    aria-label={voiceEnabled ? 'Spraakcoach uitzetten' : 'Spraakcoach aanzetten'}
                    title={voiceEnabled ? 'Spraakcoach staat aan' : 'Spraakcoach staat uit'}
                  >
                    {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                  </button>
                )}
                {torchSupported && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    className={`p-2.5 rounded-lg border min-w-[44px] min-h-[44px] flex items-center justify-center ${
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
            </div>

            {/* Face-ID / Bank-App Style Animated Framing & Hold-to-Lock Viewfinder */}
            {scannerMode === 'guided' && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center px-6 sm:px-12 pb-16 pt-20 z-10">
                <div className="relative w-full max-w-[520px] aspect-[16/10]">
                  <svg
                    viewBox="0 0 100 62"
                    className="w-full h-full overflow-visible drop-shadow-[0_0_12px_rgba(0,0,0,0.65)]"
                    preserveAspectRatio="none"
                  >
                    {/* Base subtle frame */}
                    <rect
                      x="2"
                      y="2"
                      width="96"
                      height="58"
                      rx="6"
                      ry="6"
                      fill={
                        phase === 'captured'
                          ? 'rgba(34, 197, 94, 0.14)'
                          : phase === 'holding'
                            ? 'rgba(255, 106, 0, 0.08)'
                            : 'none'
                      }
                      stroke="rgba(255,255,255,0.35)"
                      strokeWidth="0.9"
                      strokeDasharray={phase === 'searching' ? '2.5 2' : 'none'}
                    />

                    {/* Filling Hold-to-Lock progress stroke (pathLength=100) */}
                    <rect
                      x="2"
                      y="2"
                      width="96"
                      height="58"
                      rx="6"
                      ry="6"
                      fill="none"
                      stroke={ringStrokeColor}
                      strokeWidth={phase === 'holding' || phase === 'captured' ? '2.2' : '1.1'}
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray="100"
                      strokeDashoffset={
                        phase === 'holding' || phase === 'captured' ? 100 - visualProgress : 100
                      }
                      style={{ transition: 'stroke-dashoffset 140ms linear, stroke 180ms ease' }}
                    />
                  </svg>

                  {/* Center status feedback pill */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-4">
                    {phase === 'captured' && (
                      <div className="w-14 h-14 rounded-full bg-[#22C55E] text-[#090A0C] flex items-center justify-center shadow-lg">
                        <Check className="w-8 h-8 stroke-[3]" />
                      </div>
                    )}

                    <DirectionBadge phase={phase} evaluation={evaluation} />

                    <div
                      className={`rounded-xl px-4 py-2 backdrop-blur-md border shadow-lg transition-colors ${
                        phase === 'captured'
                          ? 'bg-[#22C55E]/95 border-[#22C55E] text-[#090A0C]'
                          : phase === 'holding'
                            ? 'bg-[#FF6A00]/95 border-[#FF6A00] text-white'
                            : phase === 'move_next'
                              ? 'bg-[#0EA5E9]/90 border-[#38BDF8] text-white'
                              : 'bg-[#090A0C]/85 border-white/15 text-white'
                      }`}
                    >
                      <div className="text-sm sm:text-base font-bold tracking-tight">
                        {guidedHeadline}
                      </div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          phase === 'captured' ? 'text-[#052E16] font-medium' : 'text-white/90'
                        }`}
                      >
                        {guidedSubtext}
                      </div>
                    </div>

                    {/* Live readiness check dots (Frame / Stil / Scherp / Licht) */}
                    {evaluation && phase !== 'captured' && (
                      <div className="flex items-center gap-2 rounded-full bg-[#090A0C]/80 border border-white/10 px-3 py-1 text-[10px] font-mono">
                        {[
                          { label: 'Kader', ok: evaluation.checks.framed },
                          { label: 'Stil', ok: evaluation.checks.steady },
                          { label: 'Scherp', ok: evaluation.checks.sharp },
                          { label: 'Licht', ok: evaluation.checks.lightingOk },
                        ].map((chk) => (
                          <span
                            key={chk.label}
                            className={`inline-flex items-center gap-1 ${
                              chk.ok ? 'text-[#22C55E]' : 'text-[#9198A1]'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                chk.ok ? 'bg-[#22C55E]' : 'bg-white/25'
                              }`}
                            />
                            {chk.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Developer Mode telemetry */}
            {workspace.settings.developerMode && liveMetrics && (
              <div className="absolute top-24 right-3 rounded-lg bg-[#090A0C]/90 border border-[#FF6A00]/40 p-2.5 font-mono text-[10px] text-[#E2E8F0] space-y-0.5 tabular-nums z-20">
                <div className="text-[#FF6A00] font-semibold">DEV TELEMETRY</div>
                <div>RES: {resolutionStr} · {actualFps} fps</div>
                <div>SHARP: {liveMetrics.sharpness} · EXP: {liveMetrics.exposure}</div>
                <div>BLUR: {liveMetrics.motionBlur} · REFL: {liveMetrics.reflectionScore}</div>
                <div>DELTA: {liveMetrics.sceneDelta} · PHASE: {phase}</div>
                <div>HOLD: {holdProgress}% · ROLL: {rollDegDisplay ?? '—'}</div>
              </div>
            )}

            {/* Bottom Thumb Controls */}
            <div className="absolute bottom-3.5 inset-x-3 flex flex-wrap items-center justify-center gap-2.5 z-20">
              {scannerMode === 'guided' ? (
                <>
                  <button
                    type="button"
                    onClick={handleManualSnap}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#141619]/95 hover:bg-[#1e2228] border border-white/20 px-4 py-2.5 text-xs font-semibold text-white min-h-[44px]"
                  >
                    <Camera className="w-4 h-4 text-[#FF6A00]" />
                    Nu vastleggen
                  </button>
                  <button
                    type="button"
                    onClick={handleSkipAngle}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#141619]/90 hover:bg-[#1e2228] border border-white/15 px-3.5 py-2.5 text-xs font-medium text-[#CBD5E1] min-h-[44px]"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Overslaan
                  </button>
                  {capturedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void finalizeGuidedInspection(capturedAngles)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] hover:bg-[#1ea851] px-4 py-2.5 text-xs font-bold text-[#090A0C] min-h-[44px] shadow-lg"
                    >
                      <Sparkles className="w-4 h-4" />
                      Direct analyseren ({capturedCount}/{steps.length})
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </>
              ) : recordingState === 'idle' ? (
                <button
                  type="button"
                  onClick={startFreeRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-6 py-3.5 text-sm font-semibold text-white min-h-[48px] shadow-lg"
                >
                  <Video className="w-4 h-4" />
                  Start vrije rondgang-opname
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
                    onClick={finishFreeVideoAndAnalyze}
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

      {/* Interactive Guided Walkaround Angle Strip (Click any angle to jump or retake) */}
      {scannerMode === 'guided' && (
        <div className="rounded-xl border border-white/10 bg-[#141619] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Rondgang-voortgang ({capturedCount} van {steps.length} hoeken scherp vastgelegd)
              </h3>
              <p className="text-[11px] text-[#9198A1]">
                Tik op een hoek om direct daarnaartoe te springen of een opname opnieuw te maken.
              </p>
            </div>
            {capturedCount > 0 && (
              <button
                type="button"
                onClick={() => void finalizeGuidedInspection(capturedAngles)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-3.5 py-2 text-xs font-semibold text-white min-h-[38px]"
              >
                Analyseer {capturedCount} {capturedCount === 1 ? 'opname' : 'opnames'}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {steps.map((s, idx) => {
              const captured = capturedAngles[s.id];
              const isCurrent = idx === activeStepIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => jumpToStep(idx)}
                  className={`relative rounded-lg border overflow-hidden text-left transition-all ${
                    isCurrent
                      ? 'border-[#FF6A00] ring-1 ring-[#FF6A00]/60 bg-[#FF6A00]/10'
                      : captured
                        ? 'border-[#22C55E]/50 bg-[#090A0C]'
                        : 'border-white/10 bg-[#090A0C] hover:border-white/25'
                  }`}
                >
                  <div className="h-14 w-full bg-black flex items-center justify-center overflow-hidden">
                    {captured ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={captured.frame.dataUrl}
                        alt={s.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="font-mono text-xs text-white/30">0{s.order}</span>
                    )}
                  </div>
                  <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-white truncate">
                      {s.order}. {s.shortLabel}
                    </span>
                    {captured ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
                    ) : isCurrent ? (
                      <span className="w-2 h-2 rounded-full bg-[#FF6A00] shrink-0" />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Measured live quality strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Scherpte</div>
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
          <div className="text-[11px] text-[#9198A1]">Reflectie</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round(liveMetrics.reflectionScore * 100)}%` : '—'}
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#141619] p-3">
          <div className="text-[11px] text-[#9198A1]">Stabiliteit</div>
          <div className="mt-1 text-base font-mono font-semibold text-white tabular-nums">
            {liveMetrics ? `${Math.round((1 - liveMetrics.motionBlur) * 100)}%` : '—'}
          </div>
        </div>
      </div>

      {show3DPreview && (
        <Vehicle3DModel bodyType={vehicle.bodyType} parts={blankParts} heightClass="h-[260px]" compact />
      )}
    </div>
  );
}
