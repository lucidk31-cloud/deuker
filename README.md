# DEUKER — Voertuiginspectie & Schade-intelligentieplatform

**DEUKER** is een Nederlandstalige, op de Europese autoverhuurmarkt gerichte web- en PWA-applicatie voor betrouwbare voertuiginspecties op iPhone 16 en desktop. DEUKER is ontworpen als een eerlijk, verifieerbaar en uitbreidbaar alternatief zonder gefabriceerde detecties, zonder schijnzekerheid en met volledig herleidbaar bewijs.

## Kernprincipes
- **Zero-Fabrication**: geen verzonnen schades, geen willekeurige coördinaten, geen gesimuleerde voortgang en geen verzonnen benchmarkcijfers.
- **Eerlijke dekking**: gewogen kwaliteitsscore per voertuigonderdeel (zichtbaarheid 25%, scherpte 20%, effectieve resolutie 15%, belichting 10%, kijkhoek 10%, occlusie 10%, multi-view 10%) plus harde minimumnormen.
- **Slimme referentievergelijking**: onderscheidt `NEW_DAMAGE`, `KNOWN_DAMAGE`, `POSSIBLY_WORSENED`, `POSSIBLY_REPAIRED`, `UNCERTAIN_CHANGE`, `UNEXPECTED_VISUAL_CHANGE` en `INSUFFICIENT_EVIDENCE` (markeert nooit onterecht als hersteld wanneer een onderdeel niet scherp is vastgelegd).
- **Volledige export & debug**: PDF-rapporten, JSON, CSV, ZIP-bewijspakket en een 10-delige `EXPORT DEBUG PACKAGE`.

## Architectuur in het kort
- **Frontend & Server API**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Three.js (interactief 3D-voertuigsjabloon), IndexedDB (`deuker_storage_v1`) voor lokale video- en frameopslag + herstelchunks.
- **Cloud & Auth**: Firebase Authentication (Google Sign-In) + Cloud Firestore (`ai-studio-cbaedb37-201f-4f7d-892f-a25f78e54972`) met afgedwongen multi-tenant `firestore.rules`.
- **Live Data & AI**: Live RDW Open Data (`/api/rdw`), Gemini Interactions API (`gemini-helium` standaard actief; optionele server-side integratie voor `gemini-4-carbon` en `deep-research-preview-04-2026`).
- **Zelfstandige ML-module**: `/python-service/` met reproduceerbare trainings-, validatie-, deduplicatie-, evaluatie-, ONNX/CoreML-export- en FastAPI-scripts.

## Lokaal ontwikkelen
```bash
npm install
npm run dev
```

## Unit-tests uitvoeren
```bash
npx --yes tsx --test lib/engine/quality-coverage.test.ts
npx --yes tsx --test firestore.rules.test.ts
```
