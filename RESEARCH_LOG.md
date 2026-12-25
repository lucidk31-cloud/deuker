# DEUKER — Onderzoekslog (RESEARCH_LOG)

## Basislessen overgenomen uit DENTRA (t/m R48)
1. **Banden- en velgenruis**: standaard detectoren zien bandenletters, profiel en ventielen vaak aan voor schade. DEUKER past een expliciet banden-/velgenfilter toe (`isTireOrRimNoiseSuspect`) en ondersteunt hard-negative annotaties.
2. **Zeepbellen & waterdruppels**: close-up beelden van natte banden of lak mogen nooit als volledige rondgang of als lekke band worden gerapporteerd. DEUKER dwingt gedeeltelijke-scandetectie (`isPartialScan`) en RGB-veiligheidsdisclaimers af.
3. **Reflecties op donkere lak**: ruisfiltering wijst alleen zwakke detecties bij hoge reflectie af zonder fijne krassen blind te wissen; onzekere gevallen worden eerlijk als reviewpost getoond.
4. **Duplicaatexplosie**: meerdere frames van dezelfde schade op hetzelfde paneel worden samengevoegd via IoU + centroïde-afstand op paneelniveau (`verifyAndClusterDetections`).
5. **Tijdelijke voorwerpen**: toegevoegde objecten (stickers, armbanden, labels) worden geclassificeerd als `UNEXPECTED_VISUAL_CHANGE` in plaats van direct als schade.
6. **Referentievergelijking**: als een onderdeel in de vervolgscan niet scherp genoeg zichtbaar is, wordt bestaande schade als `INSUFFICIENT_EVIDENCE` gerapporteerd en nooit als `POSSIBLY_REPAIRED`.

## Onderzoekslijn voor eigen ML-modellen (zie `/python-service`)
- **Aanbevolen open-source architectuur**: YOLO11-Seg voor detectie + paneelsegmentatie, ConvNeXt-Tiny voor relatieve ernstklasse, en een Siamese ResNet34-veranderingsdetector voor referentievergelijking.
- **Autonoom vervolgonderzoek**: direct beschikbaar in het DEUKER Testlab via `gemini-helium` + Google Search (of `deep-research-preview-04-2026` zodra een betaalde API-sleutel is gekoppeld).
