# DEUKER — Datasetregister (DATASET_REGISTRY)

DEUKER bevat geen ingebouwde trainingsgewichten van derden en fabriceert geen trainingsresultaten. Onderstaande datasets zijn geselecteerd als primaire bronnen voor training via `/python-service/`:

| Dataset | Focus | Aanbevolen inzet in DEUKER | Licentie / Toegang | Status |
|---|---|---|---|---|
| **CarDD** | Carrosserieschade (krassen, deuken, glas, lampen, banden; 4.000+ hoge-res beelden) | Basismodel detectie & segmentatie (`train_segmentation.py`) | Academisch / aanvraag vereist | `NOT_STARTED` (externe download vereist) |
| **VehiDE** | Voertuigschadedetectie & segmentatie | Aanvullende trainings- en validatieset | Publiek / onderzoek | `NOT_STARTED` |
| **TyreNet / Wheel-Rim datasets** | Bandenwang, profiel & velgschade | Specialistisch wielmodel (`train_wheels.py`) | Publiek / gemengd | `NOT_STARTED` |
| **DEUKER Eigen Annotaties** | Echte Nederlandse verhuurinspecties + hard negatives (reflecties, water, bandenletters) | Export via Beheerpaneel → Annotatie (JSON / YOLO) bij expliciete toestemming | Intern eigendom | `IMPLEMENTED` (export gereed) |

## Kwaliteitsregels voor datavoorbereiding
- Split altijd op **voertuig-ID** (`prepare_data.py`), nooit willekeurig per frame.
- Verwijder bijna-identieke walkaround-frames met `deduplicate_data.py` (pHash).
- Controleer op lekkage en ongeldige bounding boxes met `validate_dataset.py`.
