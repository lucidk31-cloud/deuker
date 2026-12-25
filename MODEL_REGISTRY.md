# DEUKER — Modelregister (MODEL_REGISTRY)

| Model-ID | Naam | Provider / Engine | Fase | Actief | Betaalde sleutel | Opmerkingen |
|---|---|---|---|---|---|---|
| `deuker-hybrid-helium-v1` | DEUKER Hybride Vision | Client Canvas CV + Gemini Interactions API (`gemini-helium`) | `candidate` | Ja | Nee | Standaard actief. Voert echte pixel-kwaliteitsmeting + multimodale verificatie uit. |
| `deuker-carbon-high-thinking` | DEUKER Diepe Verificatie | Gemini Interactions API (`gemini-4-carbon`, `thinking_level: high`) | `experimental` | Nee | Ja | Volledig aangesloten in `/api/ai/analyze-inspection`; vereist betaalde API-sleutel. |
| `deuker-deep-research-agent` | Gemini Deep Research Agent | Gemini Interactions API (`deep-research-preview-04-2026`) | `research` | Nee | Ja | Aangesloten in `/api/ai/research` (background + polling); vereist betaalde API-sleutel. |
| `deuker-python-yolo11-onnx` | DEUKER Python/ONNX Pipeline | `/python-service` (YOLO11-Seg + SiameseChangeNet) | `research` | Nee | Nee | Reproduceerbare training- en FastAPI-code gereed; nog geen getrainde gewichten. |

## Kalibratiestatus
Geen enkel model rapporteert momenteel een gekalibreerde kans (`calibratedConfidence: null`) zolang er nog geen gevalideerde temperatuur- of isotonic-kalibratie op een eigen Nederlandse verhuurdataset heeft plaatsgevonden.
