# DEUKER — Deployment & Configuratiehandleiding

## 1. Webapplicatie (Next.js 15)
- **Ontwikkelomgeving**: AI Studio / Cloud Run dev-URL (`npm run dev`, poort 3000).
- **Productiebuild**:
  ```bash
  npm install
  npm run build
  npm run start
  ```

## 2. Omgevingsvariabelen
Zie `.env.example`:
- `GEMINI_API_KEY`: server-side Gemini API-sleutel (nooit met `NEXT_PUBLIC_` prefix).
- `APP_URL`: publieke URL van de gehoste applicatie.

## 3. Firebase Configuratie
- Project-ID: `gen-lang-client-0548753686`
- Firestore Database-ID: `ai-studio-cbaedb37-201f-4f7d-892f-a25f78e54972`
- Configuratiebestand: `/firebase-applet-config.json`
- Beveiligingsregels: `/firestore.rules` (gedeployed).
- **Auth-instelling**: Google Sign-In is geactiveerd. Voeg eigen productiedomeinen toe onder *Firebase Console → Authentication → Settings → Authorized domains*.

## 4. Python ML-service (`/python-service`)
```bash
cd python-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000
```
Plaats getrainde gewichten op `weights/deuker_yolo11m_seg.pt` of stel `DEUKER_MODEL_WEIGHTS` in.
