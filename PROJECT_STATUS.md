# DEUKER — Projectstatus

Gebruikte statuslabels: `IMPLEMENTED`, `TESTED`, `PARTIALLY_IMPLEMENTED`, `EXPERIMENTAL`, `BLOCKED`, `NOT_STARTED`.

| Onderdeel | Status | Toelichting |
|---|---|---|
| Firebase Auth & Firestore + `firestore.rules` | `TESTED` | Provisioned, `eslint` (0 fouten), rules-tests (2/2 geslaagd) en gedeployed. |
| Gewogen dekkingsformule & harde drempels | `TESTED` | Unit-tested in `lib/engine/quality-coverage.test.ts`. |
| NL Kentekenvalidatie (sidecodes 1–14) & consensus | `TESTED` | Unit-tested + live `/api/rdw` en `/api/ai/plate-ocr` geïmplementeerd. |
| Deduplicatie, ruisfiltering & referentievergelijking | `TESTED` | Unit-tested (voorkomt o.a. onterechte `POSSIBLY_REPAIRED` bij lage dekking). |
| Adaptieve video-keyframeselectie & Canvas CV-meting | `IMPLEMENTED` | Laplacian-scherpte, belichting, reflectie en SAD-beweging op echte pixels. |
| Live Camerascanner (iPhone 16 + herstelchunks) | `IMPLEMENTED` | `getUserMedia`, `MediaRecorder` MIME-fallback, torch-detectie, upload-fallback. |
| 3D-voertuigsjabloon (Three.js) | `IMPLEMENTED` | Multi-part 3D-sjabloon met 5 statuskleuren en klikbare onderdelen. |
| Alle 11 applicatieschermen (NL) | `IMPLEMENTED` | Login, Dashboard, Kenteken, Keuze, Live Scanner, Analyse, Resultaat, Detail, Dossier, Beheer, Testlab. |
| PDF-, JSON-, CSV-, ZIP- & Debug Package-export | `IMPLEMENTED` | 10-delige debug-ZIP inclusief sleutel/token-redactie. |
| Testlab (20 cases + DENTRA JSON-import + Metrics) | `TESTED` | Metrics-engine unit-tested; alle 20 testcases starten op `NOT_RUN`. |
| Gemini Helium multimodale inspectie & OCR | `IMPLEMENTED` | Standaard actief via server-side Interactions API. |
| Gemini 4 Carbon High Thinking & Deep Research Agent | `BLOCKED` | Server-side volledig gebouwd, maar gebruiker sloeg betaalde API-sleutel af. |
| Zelfstandige Python ML-module (`/python-service`) | `PARTIALLY_IMPLEMENTED` | Volledige scripts & FastAPI-service aanwezig; nog geen getrainde productieweights. |
| Banden- en fijne-kras-detectie op RGB | `EXPERIMENTAL` | Voorzien van expliciete veiligheids- en betrouwbaarheidsbeperkingen. |
