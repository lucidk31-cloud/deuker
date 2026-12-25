# DEUKER — Systeemarchitectuur

## 1. Overzicht
DEUKER gebruikt een gelaagde, hybride client/server-architectuur zodat live camera-opname en pixelkwaliteitsmeting direct op de iPhone 16 draaien zonder API-vertraging, terwijl multimodale schadeverificatie, kenteken-OCR, RDW-opvraging en onderzoeksopdrachten veilig server-side plaatsvinden.

```
[iPhone 16 / Desktop Browser (Next.js PWA)]
  ├── Live Scanner (getUserMedia + MediaRecorder + Canvas Laplacian/Exposure/Reflection/MotionBlur)
  ├── Adaptieve Keyframeselectie (volledige tijdlijn, scherpte + perspectiefdelta)
  ├── IndexedDB (deuker_storage_v1: werkruimte, originele videoblobs, crash-herstelchunks)
  ├── Interactief 3D-voertuigsjabloon (Three.js, on-demand render, raycasted onderdelen)
  └── Export-engine (jsPDF, JSZip, CSV, JSON, 10-delige Debug Package)
        │
        ├──> Next.js API Routes (/app/api/*)
        │      ├── /api/rdw                   -> Live opendata.rdw.nl (voertuig + brandstof)
        │      ├── /api/ai/plate-ocr          -> Gemini Interactions API (gemini-helium) + sidecode consensus
        │      ├── /api/ai/analyze-inspection -> Gemini Interactions API (gemini-helium / optioneel gemini-4-carbon)
        │      └── /api/ai/research           -> gemini-helium + google_search / deep-research-preview-04-2026
        │
        ├──> Firebase (Auth + Cloud Firestore)
        │      └── Multi-tenant beveiligde metadata-opslag (firestore.rules + firebase-blueprint.json)
        │
        └──> Optionele Python ML/FastAPI-module (/python-service)
               └── YOLO11 / YOLO11-Seg / ConvNeXt / SiameseChangeNet / ONNX / CoreML
```

## 2. Scheiding van verantwoordelijkheden
- **Pure domeinlogica (`/lib/engine/quality-coverage.ts`)**: volledig losgekoppeld van React en netwerk, gedekt door unit-tests.
- **Client CV (`/lib/engine/frame-analyzer.ts`)**: échte pixelmetingen op HTML5 Canvas ImageData.
- **Server-side geheimen (`/lib/server/gemini.ts`)**: `GEMINI_API_KEY` blijft strikt server-side.
- **Dataopslag**: grote videobestanden en hoge-resolutie frames staan in IndexedDB om de 1 MB-limiet van Firestore-documenten te respecteren en directe timestamp-weergave mogelijk te maken.
