# DEUKER — API-documentatie

Alle AI- en externe data-aanroepen lopen via server-side Next.js App Router API-routes:

## 1. `GET /api/rdw?plate={KENTEKEN}`
Haalt live publieke voertuig- en brandstofgegevens op bij `opendata.rdw.nl` (`m9d7-ebf2` en `8ys7-d773`).
- **Validatie**: normaliseert het kenteken en weigert ongeldige tekens met HTTP `400`.
- **Response**: `{ found, plate, make, model, color, bodyType, fuelType, massKg, firstRegistration, vehicleKind, source }`.

## 2. `POST /api/ai/plate-ocr`
Leest kentekens uit 1 tot 3 base64-data-URL-frames via Gemini Interactions API (`gemini-helium`) en past Nederlandse sidecode-consensus toe (`selectConsensusPlate`).
- **Body**: `{ frames: string[] }`
- **Response**: `{ plate, confidence, needsConfirmation, candidates, vehicleDetected, notes, modelUsed, latencyMs }`.

## 3. `POST /api/ai/analyze-inspection`
Voert multimodale onderdeelzichtbaarheids- en schadeverificatie uit op maximaal 10 geselecteerde inspectieframes (+ optioneel 3 referentieframes).
- **Body**: `{ frames, referenceFrames?, vehicleBodyType, plate, knownDamagesSummary?, useCarbonHighThinking? }`
- **Modelkeuze**: standaard `gemini-helium`; bij `useCarbonHighThinking: true` wordt `gemini-4-carbon` (`thinking_level: "high"`) gebruikt (vereist betaalde API-sleutel).
- **Response**: gestructureerde JSON met `vehicleVisible`, `multipleVehiclesDetected`, `frameObservations[]`, `detections[]`, `modelUsed`, `latencyMs`.

## 4. `POST /api/ai/research` & `GET /api/ai/research?id={interactionId}`
- `mode: "helium-search"`: synchroon onderbouwd webonderzoek via `gemini-helium` + `google_search`.
- `mode: "deep-research"`: start een achtergrondtaak op `deep-research-preview-04-2026` (betaalde sleutel vereist); `GET` pollt live onderzoeksstappen, zoekopdrachten en eindrapport.
