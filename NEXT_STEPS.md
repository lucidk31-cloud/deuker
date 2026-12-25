# DEUKER — Aanbevolen Volgende Stappen (NEXT_STEPS)

1. **Testen op fysieke iPhone 16 (Safari & PWA)**: open de gedeelde HTTPS-URL op een iPhone 16, voeg DEUKER toe aan het beginscherm en doorloop een volledige rondgang (voor/links/achter/rechts + wielen) in daglicht en in een parkeergarage.
2. **Testlab benchmark vullen (TEST-01 t/m TEST-20)**: upload echte verhuurvideo's in het Testlab, leg Ground Truth vast en importeer eventuele DENTRA-export JSON om objectieve Precision-, Recall-, F1- en IoU-cijfers te vergelijken.
3. **Optioneel betaalde Gemini API-sleutel koppelen**: koppel een betaalde sleutel in *Instellingen → Secrets* als u `gemini-4-carbon` (`thinking_level: high`) en de autonome `deep-research-preview-04-2026` agent wilt activeren.
4. **Eigen CV-model trainen**: verzamel via het Beheerpaneel geaccordeerde annotaties en hard negatives (reflecties, waterdruppels, bandenletters), combineer met CarDD/VehiDE en draai de scripts onder `/python-service/` op een GPU-machine.
5. **Firebase Authorized Domains controleren**: voeg uw eigen productiedomein toe in Firebase Console voor Google Sign-In en overweeg een EU Cloud Storage-bucket voor gecentraliseerde video-opslag over meerdere vestigingen.
