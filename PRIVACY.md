# DEUKER — Privacy & AVG/GDPR-ontwerp (PRIVACY)

DEUKER is ontworpen volgens Europese AVG/GDPR-principes (*Privacy by Design & Default*):

1. **Geen API-sleutels in de browser**: `GEMINI_API_KEY` blijft strikt server-side in Next.js API Routes.
2. **Multi-tenant data-isolatie**: `firestore.rules` dwingt strikte organisatie-isolatie (`organizationId`) en PII-scheiding (`/users/{userId}/private/{docId}`) af.
3. **Geen ongevraagde training op klantdata**: trainings- en annotatie-exports zijn standaard uitgeschakeld (`trainingConsentEnabled: false`) en exporteren uitsluitend records met expliciete toestemming.
4. **Automatische export-anonimisatie**: PDF- en ZIP-exports passen standaard een privacy-blurzone en watermerk toe (`blurFacesAndPlatesOnExport: true`).
5. **Debug-redactie**: `EXPORT DEBUG PACKAGE` verwijdert automatisch eventuele API-sleutels, Bearer-tokens en wachtwoordpatronen uit alle geëxporteerde JSON- en logbestanden.
6. **Bewaartermijn & verwijdering**: via *Beheerpaneel → Privacy & Opslag* kan de bewaartermijn in dagen worden ingesteld en kunnen verlopen inspecties inclusief lokale IndexedDB-videoblobs met één klik worden opgeschoond.
7. **Externe AI uitschakelbaar**: organisaties kunnen externe AI-verwerking uitschakelen (`allowExternalAi: false`), waardoor uitsluitend lokale beeldkwaliteitsmetingen op het apparaat draaien.
