# DEUKER — Deployment & Configuratiehandleiding (Vercel Hobby)

DEUKER is geconfigureerd voor **Vercel Hobby** met **Vercel Services** (`vercel.json`):
- **`app`** (hoofdmap `.`, Next.js 15): publieke applicatie op `/`.
- **`python-service`** (`python-service/`, FastAPI, `server:app`): private interne backend, zonder publieke route.
- **Service binding**: `PYTHON_SERVICE_URL` wordt door Vercel automatisch geïnjecteerd in `app`.

## 1. Deployen op Vercel via GitHub
1. Synchroniseer deze repository naar GitHub.
2. Importeer de repository als nieuw project op [Vercel](https://vercel.com) (Hobby plan).
3. Vercel detecteert automatisch `vercel.json` met de twee services (`app` en `python-service`).
4. Controleer dat de volgende **interne API-routes** werken:
   - `GET /api/vision/health` → proxied intern naar `PYTHON_SERVICE_URL/health`
   - `POST /api/vision/analyze-frame` → proxied intern naar `PYTHON_SERVICE_URL/analyze-frame`
   - `GET /api/rdw?plate=...` → openbare RDW Open Data koppeling
   - `POST /api/ai/analyze-inspection`, `POST /api/ai/plate-ocr`, `POST|GET /api/ai/research` → server-side Gemini API-routes

## 2. Omgevingsvariabelen (Vercel Environment Variables)
Zie `.env.example`:
- `GEMINI_API_KEY` *(optioneel, uitsluitend server-side)*: nodig voor Gemini schadeanalyse, kenteken-OCR en onderzoek. **Nooit** met `NEXT_PUBLIC_` prefix. Zonder sleutel blijft de lokale Eigen CV-Engine volledig werken.
- `PYTHON_SERVICE_URL` *(optioneel, **niet** handmatig invullen)*: wordt op Vercel automatisch geïnjecteerd door de service binding in `vercel.json`. Tijdens lokale ontwikkeling en builds mag deze variabele ontbreken.
- `DEUKER_MODEL_WEIGHTS` *(optioneel, **niet** verplicht)*: alleen nodig als je eigen getrainde YOLO11-gewichten in `python-service/` monteert. Ontbreken de gewichten, dan valt DEUKER eerlijk terug op Gemini (indien `GEMINI_API_KEY` aanwezig is) en de lokale Eigen CV-Engine.

## 3. Vercel Hobby-limieten & Python-dependencies
De Python-functielimiet op Vercel is **500 MB** ongecomprimeerd. Daarom zijn de dependencies gesplitst:
- `python-service/requirements.txt`: lichte runtime (`fastapi`, `pydantic`, `numpy`, `Pillow`, `python-multipart`) voor kwaliteitsmetingen (scherpte, belichting, reflectie, randenergie).
- `python-service/requirements-training.txt`: zware GPU-/trainingspakketten (`torch`, `torchvision`, `ultralytics`, `onnx`, `onnxruntime`, `opencv-python-headless`, `scikit-learn`, `imagehash`, `pyyaml`) voor offline training buiten Vercel.

## 4. Firebase Configuratie
- Project-ID: `gen-lang-client-0548753686`
- Firestore Database-ID: `ai-studio-cbaedb37-201f-4f7d-892f-a25f78e54972`
- Configuratiebestand: `/firebase-applet-config.json` (publieke webconfig; geen Admin-secrets).
- Beveiligingsregels: `/firestore.rules`.
- **Belangrijk voor Google Sign-In op Vercel**: voeg je productie- en previewdomein (bijv. `jouw-app.vercel.app`) toe in *Firebase Console → Authentication → Settings → Authorized domains*.

## 5. Lokaal ontwikkelen
- Webapp: `npm install && npm run build && npm run start` (of `vercel dev` om Vercel Services bindings lokaal te emuleren).
- Volledige ML-training (buiten Vercel):
  ```bash
  cd python-service
  python -m venv .venv && source .venv/bin/activate
  pip install -r requirements-training.txt
  ```
