# DEUKER — Testresultaten (TEST_RESULTS)

## 1. Geautomatiseerde Unit- & Beveiligingstests
| Testsuite | Commando | Resultaat | Status |
|---|---|---|---|
| Firestore Security Rules Lint | `npx eslint firestore.rules` | 0 fouten, 0 waarschuwingen | `TESTED` |
| Firestore Security Rules Integratie | `npx --yes tsx --test firestore.rules.test.ts` | 2/2 tests geslaagd | `TESTED` |
| DEUKER Kwaliteit, Dekking, Kenteken, Deduplicatie, Referentie & Testlab Metrics | `npx --yes tsx --test lib/engine/quality-coverage.test.ts` | 7/7 tests geslaagd | `TESTED` |

## 2. Benchmark-testcases (Testlab TEST-01 t/m TEST-20)
Alle 20 benchmark-testcases starten strikt met status **`NOT_RUN`**. Er worden geen fictieve Precision-, Recall-, F1-, mAP50- of IoU-scores ingevuld voordat echte inspectievideo's zijn geüpload en vergeleken in het Testlab.

| Case | Titel | DEUKER Status | Extern / DENTRA Status |
|---|---|---|---|
| TEST-01 t/m TEST-20 | Volledige 20-delige benchmarkset | `NOT_RUN` | `NOT_RUN` |

## 3. Browser- en UI-verificatie
Wordt bijgewerkt na uitvoering van de live Playwright-verificatie op desktop (1440×900) en mobiel (390×844).
