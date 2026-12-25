# DEUKER — Roadmap

## Fase 1 — Fundament & Eerlijke Inspectieworkflow (`IMPLEMENTED`)
- 11 Nederlandstalige schermen voor iPhone 16 PWA & Desktop.
- Live camera-opname met pixelkwaliteitsmeting (scherpte, belichting, reflectie, bewegingsonscherpte) + herstelchunks.
- Live RDW Open Data + Gemini Helium OCR en schadeverificatie.
- Interactief 3D-voertuigsjabloon met 5 statuskleuren en harde kwaliteitsdrempels.
- Firebase Auth + Cloud Firestore met geharde `firestore.rules`.
- Testlab met 20 benchmarkcases, DENTRA JSON-import en echte metrics.

## Fase 2 — Eigen Benchmark & Modelkalibratie (`NOT_STARTED`)
- Alle 20 Testlab-cases uitvoeren op echte verhuurvideo's (DEUKER vs DENTRA).
- Active-learning dataset opbouwen vanuit menselijke reviews en hard negatives.
- Kanskalibratie (ECE-reductie) uitvoeren op gevalideerde Nederlandse verhuurdata.

## Fase 3 — Eigen GPU-training & Hybride Edge/Cloud (`PARTIALLY_IMPLEMENTED`)
- YOLO11-Seg en SiameseChangeNet trainen via `/python-service/` op CarDD + eigen annotaties.
- FastAPI inference-service koppelen voor sub-second lokale/EU-cloud inferentie.
- Optionele EU-objectopslag (Google Cloud Storage `europe-west4`) voor gedeelde videobewijzen tussen filialen.
