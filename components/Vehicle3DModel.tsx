'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import type { PartCoverageRecord, PartCoverageState, VehicleBodyType } from '@/lib/types';

interface Vehicle3DModelProps {
  bodyType: VehicleBodyType;
  parts: PartCoverageRecord[];
  selectedPartId?: string | null;
  onSelectPart?: (partId: string) => void;
  heightClass?: string;
  compact?: boolean;
}

// Section 06 exact color coding:
// Grijs = nog niet geïnspecteerd, Oranje = gedeeltelijk zichtbaar, Groen = voldoende, Rood = mogelijke schade, Blauw = bekende schade
const STATE_COLORS: Record<PartCoverageState, number> = {
  uninspected: 0x3b424d,
  partial: 0xf59e0b,
  sufficient: 0x22c55e,
  possible_damage: 0xef4444,
  known_damage: 0x3b82f6,
};

const STATE_PRIORITY: Record<PartCoverageState, number> = {
  possible_damage: 5,
  known_damage: 4,
  sufficient: 3,
  partial: 2,
  uninspected: 1,
};

type CameraPreset = 'iso' | 'front' | 'left' | 'right' | 'rear' | 'top';

const CAMERA_PRESETS: Record<CameraPreset, { label: string; pos: [number, number, number] }> = {
  iso: { label: '360°', pos: [4.2, 2.5, 4.6] },
  front: { label: 'Voor', pos: [0, 1.5, 5.6] },
  left: { label: 'Links', pos: [-5.6, 1.6, 0.2] },
  right: { label: 'Rechts', pos: [5.6, 1.6, 0.2] },
  rear: { label: 'Achter', pos: [0, 1.6, -5.6] },
  top: { label: 'Dak', pos: [0.1, 6.2, 1.2] },
};

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.30)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Vehicle3DModel({
  bodyType,
  parts,
  selectedPartId,
  onSelectPart,
  heightClass = 'h-[320px] sm:h-[380px]',
  compact = false,
}: Vehicle3DModelProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');
  const [dockCollapsed, setDockCollapsed] = useState(compact);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  const onSelectPartRef = useRef(onSelectPart);
  useEffect(() => {
    onSelectPartRef.current = onSelectPart;
  }, [onSelectPart]);

  const meshByKeyRef = useRef<Map<string, THREE.Mesh[]>>(new Map());
  const requestRenderRef = useRef<(() => void) | null>(null);
  const setPresetRef = useRef<((preset: CameraPreset) => void) | null>(null);

  // Build scene once per bodyType
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(240, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d11);
    scene.fog = new THREE.Fog(0x0b0d11, 12, 26);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(4.2, 2.5, 4.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Balanced warm/cool studio lighting rig
    const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x1b1e24, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff3e0, 1.9);
    keyLight.position.set(5, 8, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 22;
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7aa7ff, 0.8);
    rimLight.position.set(-5, 4, -5);
    scene.add(rimLight);

    // Subtle studio floor grid & soft contact shadow disc
    const floorGrid = new THREE.GridHelper(16, 24, 0x2a303b, 0x181c23);
    floorGrid.position.y = 0;
    scene.add(floorGrid);

    const shadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 5.4),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.015;
    scene.add(shadowPlane);

    // Composite procedural vehicle assembly adapted to bodyType
    const isTall = bodyType === 'suv' || bodyType === 'bestelbus' || bodyType === 'personenbus';
    const isLong = bodyType === 'stationwagen' || bodyType === 'bestelbus' || bodyType === 'personenbus';
    const isSedan = bodyType === 'sedan' || bodyType === 'coupe';
    const cabinH = isTall ? 0.78 : 0.56;
    const cabinLen = isLong ? 2.45 : isSedan ? 1.75 : 2.05;
    const bodyLen = isLong ? 4.45 : 4.15;
    const rideH = isTall ? 0.44 : 0.34;

    const vehicleGroup = new THREE.Group();
    const meshMap = new Map<string, THREE.Mesh[]>();
    const interactables: THREE.Mesh[] = [];
    const geometriesToDispose: THREE.BufferGeometry[] = [];
    const materialsToDispose: THREE.Material[] = [];

    const registerPart = (
      meshKey: string,
      label: string,
      geo: THREE.BufferGeometry,
      pos: [number, number, number],
      opts?: { roughness?: number; metalness?: number; rot?: [number, number, number]; glass?: boolean },
    ) => {
      geometriesToDispose.push(geo);
      const mat = opts?.glass
        ? new THREE.MeshPhysicalMaterial({
            color: STATE_COLORS.uninspected,
            roughness: 0.14,
            metalness: 0.1,
            clearcoat: 1.0,
            transparent: true,
            opacity: 0.72,
          })
        : new THREE.MeshPhysicalMaterial({
            color: STATE_COLORS.uninspected,
            roughness: opts?.roughness ?? 0.34,
            metalness: opts?.metalness ?? 0.48,
            clearcoat: 0.75,
            clearcoatRoughness: 0.16,
          });
      materialsToDispose.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      if (opts?.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = !isSoftwareGl;
      mesh.userData = { meshKey, label };
      vehicleGroup.add(mesh);
      interactables.push(mesh);
      const arr = meshMap.get(meshKey) ?? [];
      arr.push(mesh);
      meshMap.set(meshKey, arr);
      return mesh;
    };

    // Dark chassis underframe (structural base)
    const chassisGeo = new THREE.BoxGeometry(1.66, 0.24, bodyLen - 0.35);
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.85, metalness: 0.15 });
    geometriesToDispose.push(chassisGeo);
    materialsToDispose.push(chassisMat);
    const chassis = new THREE.Mesh(chassisGeo, chassisMat);
    chassis.position.set(0, rideH + 0.08, 0);
    vehicleGroup.add(chassis);

    // Front assemblies (+Z = front)
    registerPart('front_bumper', 'Voorbumper', new THREE.BoxGeometry(1.78, 0.34, 0.36), [0, rideH + 0.18, bodyLen / 2 - 0.14], { roughness: 0.38 });
    registerPart('grille', 'Grille', new THREE.BoxGeometry(0.92, 0.2, 0.08), [0, rideH + 0.25, bodyLen / 2 + 0.04], { roughness: 0.6, metalness: 0.7 });
    registerPart('left_headlight', 'Linkerkoplamp', new THREE.BoxGeometry(0.36, 0.14, 0.12), [0.64, rideH + 0.34, bodyLen / 2 - 0.02], { roughness: 0.12, glass: true });
    registerPart('right_headlight', 'Rechterkoplamp', new THREE.BoxGeometry(0.36, 0.14, 0.12), [-0.64, rideH + 0.34, bodyLen / 2 - 0.02], { roughness: 0.12, glass: true });
    registerPart('hood', 'Motorkap', new THREE.BoxGeometry(1.52, 0.14, 1.15), [0, rideH + 0.56, bodyLen / 2 - 0.78], { rot: [0.06, 0, 0] });
    registerPart('front_left_fender', 'Linkervoorscherm', new THREE.BoxGeometry(0.18, 0.44, 0.96), [0.85, rideH + 0.36, bodyLen / 2 - 0.78]);
    registerPart('front_right_fender', 'Rechtervoorscherm', new THREE.BoxGeometry(0.18, 0.44, 0.96), [-0.85, rideH + 0.36, bodyLen / 2 - 0.78]);

    // Windshield & Roof
    registerPart('windshield', 'Voorruit', new THREE.BoxGeometry(1.48, 0.58, 0.08), [0, rideH + 0.84, cabinLen / 2 - 0.12], { rot: [-0.62, 0, 0], glass: true });
    registerPart('roof', 'Dak', new THREE.BoxGeometry(1.46, 0.1, cabinLen - 0.45), [0, rideH + 0.56 + cabinH, -0.25]);

    // Left Side (+X in viewer's vehicle frame represents driver/left side when facing +Z)
    registerPart('left_front_door', 'Linkervoorportier', new THREE.BoxGeometry(0.14, 0.64, 0.96), [0.86, rideH + 0.44, 0.32]);
    registerPart('left_rear_door', 'Linkerachterportier', new THREE.BoxGeometry(0.14, 0.64, 0.92), [0.86, rideH + 0.44, -0.64]);
    registerPart('left_sill', 'Linkerdorpel', new THREE.BoxGeometry(0.16, 0.14, 1.92), [0.87, rideH + 0.06, -0.15], { roughness: 0.72, metalness: 0.15 });
    registerPart('left_mirror', 'Linkerbuitenspiegel', new THREE.BoxGeometry(0.22, 0.12, 0.16), [1.02, rideH + 0.74, 0.62]);
    registerPart('rear_left_quarter', 'Linkerachterscherm', new THREE.BoxGeometry(0.18, 0.5, 0.95), [0.85, rideH + 0.4, -bodyLen / 2 + 0.62]);

    // Right Side (-X)
    registerPart('right_front_door', 'Rechtervoorportier', new THREE.BoxGeometry(0.14, 0.64, 0.96), [-0.86, rideH + 0.44, 0.32]);
    registerPart('right_rear_door', 'Rechterachterportier', new THREE.BoxGeometry(0.14, 0.64, 0.92), [-0.86, rideH + 0.44, -0.64]);
    registerPart('right_sill', 'Rechterdorpel', new THREE.BoxGeometry(0.16, 0.14, 1.92), [-0.87, rideH + 0.06, -0.15], { roughness: 0.72, metalness: 0.15 });
    registerPart('right_mirror', 'Rechterbuitenspiegel', new THREE.BoxGeometry(0.22, 0.12, 0.16), [-1.02, rideH + 0.74, 0.62]);
    registerPart('rear_right_quarter', 'Rechterachterscherm', new THREE.BoxGeometry(0.18, 0.5, 0.95), [-0.85, rideH + 0.4, -bodyLen / 2 + 0.62]);

    // Cabin interior core block (opaque dark glass volume)
    const cabinCoreGeo = new THREE.BoxGeometry(1.42, cabinH - 0.08, cabinLen - 0.4);
    const cabinCoreMat = new THREE.MeshStandardMaterial({ color: 0x171b22, roughness: 0.25, metalness: 0.2 });
    geometriesToDispose.push(cabinCoreGeo);
    materialsToDispose.push(cabinCoreMat);
    const cabinCore = new THREE.Mesh(cabinCoreGeo, cabinCoreMat);
    cabinCore.position.set(0, rideH + 0.54 + cabinH / 2, -0.25);
    vehicleGroup.add(cabinCore);

    // Rear assemblies (-Z = rear)
    registerPart('rear_window', 'Achterruit', new THREE.BoxGeometry(1.42, 0.48, 0.08), [0, rideH + 0.84, -cabinLen / 2 - 0.26], { rot: [0.5, 0, 0], glass: true });
    registerPart('tailgate', 'Achterklep', new THREE.BoxGeometry(1.56, 0.46, 0.16), [0, rideH + 0.48, -bodyLen / 2 + 0.08]);
    registerPart('rear_bumper', 'Achterbumper', new THREE.BoxGeometry(1.78, 0.34, 0.36), [0, rideH + 0.18, -bodyLen / 2 + 0.14], { roughness: 0.38 });
    registerPart('left_taillight', 'Linkerachterlicht', new THREE.BoxGeometry(0.38, 0.14, 0.1), [0.64, rideH + 0.46, -bodyLen / 2 + 0.01], { glass: true });
    registerPart('right_taillight', 'Rechterachterlicht', new THREE.BoxGeometry(0.38, 0.14, 0.1), [-0.64, rideH + 0.46, -bodyLen / 2 + 0.01], { glass: true });

    // 4 Composite Wheel Assemblies (Matte rubber tire + metallic alloy rim clickable)
    const wheelConfigs: Array<{ key: string; label: string; x: number; z: number }> = [
      { key: 'wheel_fl', label: 'Linkervoorwiel & velg', x: 0.86, z: bodyLen / 2 - 0.78 },
      { key: 'wheel_fr', label: 'Rechtervoorwiel & velg', x: -0.86, z: bodyLen / 2 - 0.78 },
      { key: 'wheel_rl', label: 'Linkerachterwiel & velg', x: 0.86, z: -bodyLen / 2 + 0.76 },
      { key: 'wheel_rr', label: 'Rechterachterwiel & velg', x: -0.86, z: -bodyLen / 2 + 0.76 },
    ];

    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.88, metalness: 0.05 });
    materialsToDispose.push(tireMat);
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 24);
    tireGeo.rotateZ(Math.PI / 2);
    geometriesToDispose.push(tireGeo);

    for (const w of wheelConfigs) {
      const tireMesh = new THREE.Mesh(tireGeo, tireMat);
      tireMesh.position.set(w.x, 0.34, w.z);
      tireMesh.castShadow = !isSoftwareGl;
      vehicleGroup.add(tireMesh);

      const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.26, 18);
      rimGeo.rotateZ(Math.PI / 2);
      registerPart(w.key, w.label, rimGeo, [w.x, 0.34, w.z], { roughness: 0.22, metalness: 0.85 });
    }

    scene.add(vehicleGroup);
    meshByKeyRef.current = meshMap;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.7, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 2.8;
    controls.maxDistance = 9.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.update();

    // On-demand render scheduler with software-WebGL afterDraw() pacing
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    const targetCamPos = new THREE.Vector3();
    let transitioning = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        if (transitioning) {
          if (isSoftwareGl) {
            camera.position.copy(targetCamPos);
            transitioning = false;
          } else {
            camera.position.lerp(targetCamPos, 0.16);
            if (camera.position.distanceTo(targetCamPos) < 0.03) {
              camera.position.copy(targetCamPos);
              transitioning = false;
            } else {
              renderDirty = true;
            }
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    setPresetRef.current = (preset: CameraPreset) => {
      const p = CAMERA_PRESETS[preset].pos;
      targetCamPos.set(p[0], p[1], p[2]);
      transitioning = true;
      requestRender();
    };

    controls.addEventListener('start', () => {
      transitioning = false;
    });
    controls.addEventListener('change', requestRender);

    // Raycasting on dedicated interactables array (throttled pointermove)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastMove = 0;

    const getHit = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      return hits[0]?.object ?? null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMove < 60) return;
      lastMove = now;
      const hit = getHit(e.clientX, e.clientY);
      if (hit?.userData?.label) {
        renderer.domElement.style.cursor = 'pointer';
        setHoveredLabel(String(hit.userData.label));
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredLabel(null);
      }
    };

    let downPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;
      const hit = getHit(e.clientX, e.clientY);
      if (hit?.userData?.meshKey) {
        onSelectPartRef.current?.(String(hit.userData.meshKey));
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(200, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, [bodyType]);

  // Synchronize measured part states onto 3D meshes without recreating WebGLRenderer
  useEffect(() => {
    const meshMap = meshByKeyRef.current;
    if (!meshMap.size) return;

    // Aggregate highest-priority state per meshKey (e.g. tire + rim share wheel_fl mesh)
    const stateByKey = new Map<string, PartCoverageState>();
    for (const part of parts) {
      const key =
        part.partId.startsWith('wheel_fl') || part.partId === 'tire_fl'
          ? 'wheel_fl'
          : part.partId.startsWith('wheel_fr') || part.partId === 'tire_fr'
            ? 'wheel_fr'
            : part.partId.startsWith('wheel_rl') || part.partId === 'tire_rl'
              ? 'wheel_rl'
              : part.partId.startsWith('wheel_rr') || part.partId === 'tire_rr'
                ? 'wheel_rr'
                : part.partId;

      const curr = stateByKey.get(key);
      if (!curr || STATE_PRIORITY[part.state] > STATE_PRIORITY[curr]) {
        stateByKey.set(key, part.state);
      }
    }

    for (const [key, meshes] of meshMap.entries()) {
      const st = stateByKey.get(key) ?? 'uninspected';
      const isSelected = Boolean(selectedPartId && (selectedPartId === key || selectedPartId.startsWith(key)));
      for (const m of meshes) {
        const mat = m.material as THREE.MeshPhysicalMaterial;
        mat.color.setHex(STATE_COLORS[st]);
        mat.emissive.setHex(isSelected ? 0xff6a00 : 0x000000);
        mat.emissiveIntensity = isSelected ? 0.35 : 0;
      }
    }
    requestRenderRef.current?.();
  }, [parts, selectedPartId]);

  const handlePreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    setPresetRef.current?.(preset);
  };

  return (
    <div
      data-testid="vehicle-3d-viewport"
      className={`relative w-full ${heightClass} rounded-xl border border-white/10 bg-[#0B0D11] overflow-hidden select-none`}
    >
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Minimal top-left honest label (solid rgba, NO backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-md bg-[#090A0C]/90 border border-white/10 px-2.5 py-1.5">
        <div className="text-[11px] font-medium text-white">
          3D-voertuigsjabloon · {bodyType}
        </div>
        <div className="text-[10px] text-[#9198A1]">
          {hoveredLabel ? `Onderdeel: ${hoveredLabel}` : 'Gemeten dekking (geen 3D-reconstructie)'}
        </div>
      </div>

      {/* Collapsible bottom camera dock (zero side-panel occlusion) */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-white/10 bg-[#141619] px-2.5 py-1 text-[11px] text-[#9198A1] hover:text-white"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {dockCollapsed ? 'Camera & legenda' : 'Verberg'}
        </button>

        {!dockCollapsed && (
          <div className="rounded-lg border border-white/10 bg-[#141619]/95 px-2.5 py-2 flex flex-col gap-2">
            <div className="flex items-center gap-1 flex-wrap justify-center">
              {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePreset(key)}
                  className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                    activePreset === key
                      ? 'bg-[#FF6A00] text-white'
                      : 'text-[#9198A1] hover:text-white hover:bg-white/5'
                  }`}
                >
                  {CAMERA_PRESETS[key].label}
                </button>
              ))}
              <button
                type="button"
                aria-label="Reset 3D camera"
                onClick={() => handlePreset('iso')}
                className="p-1.5 rounded text-[#9198A1] hover:text-white hover:bg-white/5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center justify-center gap-3 text-[11px] text-[#9198A1] flex-wrap border-t border-white/10 pt-1.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#3B424D]" /> Niet gescand
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Deels
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#22C55E]" /> Voldoende
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#EF4444]" /> Mogelijke schade
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#3B82F6]" /> Bekende schade
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
