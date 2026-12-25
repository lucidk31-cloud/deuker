import { NextRequest, NextResponse } from 'next/server';
import { extractDataUrlParts, formatGeminiError, getGeminiClient } from '@/lib/server/gemini';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES } from '@/lib/vehicle-catalog';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VALID_PART_IDS = ALL_VEHICLE_PARTS.map((p) => p.id);
const VALID_CATEGORY_IDS = DAMAGE_CATEGORIES.map((c) => c.id);

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as {
      frames?: Array<{ id: string; timestampSec: number; dataUrl: string }>;
      referenceFrames?: Array<{ partId: string; dataUrl: string }>;
      vehicleBodyType?: string;
      plate?: string;
      knownDamagesSummary?: string;
      useCarbonHighThinking?: boolean;
    };

    const frames = Array.isArray(body.frames) ? body.frames.slice(0, 6) : [];
    if (frames.length === 0) {
      return NextResponse.json(
        { error: 'Geen videoframes ontvangen voor AI-schadeanalyse.' },
        { status: 400 },
      );
    }

    const useCarbon = Boolean(body.useCarbonHighThinking);
    const model = useCarbon ? 'gemini-4-carbon' : 'gemini-helium';
    const thinkingLevel = useCarbon ? 'high' : 'medium';

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [
      {
        type: 'text',
        text:
          `VOERTUIGINSPECTIE — FASE 1 (PRECISIE-DETECTIE & ONDERDEELHERKENNING)\n` +
          `Analyseer deze ${frames.length} inspectieframe(s) van voertuig ${body.plate || 'onbekend'} (carrosserie: ${body.vehicleBodyType || 'hatchback'}).\n\n` +
          `Geldige partId-waarden: ${VALID_PART_IDS.join(', ')}.\n` +
          `Geldige category-waarden: ${VALID_CATEGORY_IDS.join(', ')}.\n` +
          (body.knownDamagesSummary
            ? `Bekende schades uit eerdere referentiescan:\n${body.knownDamagesSummary}\n\n`
            : 'Er is nog geen eerdere referentiescan voor dit voertuig.\n\n') +
          `VERPLICHTE INSPECTIEVOLGORDE PER FRAME:\n` +
          `STAP 1 — GROTE & DUIDELIJKE SCHADE EERST (MAG NOOIT GEMIST WORDEN):\n` +
          `- Controleer elk zichtbaar paneel (bumpers, motorkap, spatborden, portieren, dorpels, achterklep, dak, spiegels, ruiten, lampen, velgen) op duidelijke fysieke schade:\n` +
          `  * Ingedrukte, geknikte of vervormde bumpers, portieren, spatborden of motorkappen (large_dent / dent / bumper_damage)\n` +
          `  * Gescheurd, gebroken, gekraakt of loshangend kunststof/plaatwerk (crack / missing_or_loose_part)\n` +
          `  * Gebarsten of kapotte koplampen, achterlichten, spiegels of autoruiten (lamp_damage / windshield_crack / mirror_damage)\n` +
          `  * Duidelijke schaafschade, lakverlies tot op grondlak/kunststof, lakoverdracht of diepe krassen (scuff / deep_scratch / scratch / paint_transfer / paint_chip)\n` +
          `  * Stoeprandschade of schrammen op metalen velgranden (rim_damage)\n` +
          `- Zet box_2d als [ymin, xmin, ymax, xmax] met gehele getallen van 0 tot 1000 strak om de volledige schadeplek (bij een grote deuk of kapotte bumper om het hele vervormde gebied!).\n\n` +
          `STAP 2 — STRENGE UITSLUITING VAN VALSE MELDINGEN (ANTI-REFLECTIE):\n` +
          `- Markeer NOOIT als schade:\n` +
          `  * Reflecties op glanzende lak of glas (lucht, wolken, bomen, gebouwen, lantaarnpalen, zonlicht, strepen van ramen/hekken, andere geparkeerde auto's of de fotograaf).\n` +
          `  * Zachte schaduwen, licht-donker overgangen op ronde carrosserievormen of verlichtingsbanen.\n` +
          `  * Waterdruppels, regen, stof, vuil, zand, vogelpoep of insectenresten.\n` +
          `  * Normale voertuigonderdelen: fabrieksnaden, kieren tussen panelen, deurgrepen, parkeersensoren, emblemen, kentekenplaten, ventilatieroosters, normale bandletters/profiel/ventielen of remschijven.\n` +
          `  * Objecten buiten het voertuig (asfalt, stoeprand, muren, struiken, achtergrondauto's).\n` +
          `- Bij elke detectie MOET je in "physicalEvidence" concreet beschrijven welk fysiek bewijs in de pixels zichtbaar is (bijv. "ingedrukte knik in de voorbumper met onderbroken laklijn", "diepe witte kras door de laklaag", "gebarsten koplampglas"). Als je geen concreet fysiek bewijs ziet, rapporteer het dan NIET.\n` +
          `- Als het voertuig op dit frame schadevrij is, geef dan een lege detections-lijst terug. Verzin NOOIT schade.\n` +
          `- Noem NOOIT millimeters of centimeters zonder fysieke schaal; gebruik sizeClass: "klein", "middelgroot", "groot" of "onbekend".\n` +
          `- Geef per frame ook alle duidelijk zichtbare onderdelen in frameObservations (met visibility 0..1 en viewingAngle 0..1).`,
      },
    ];

    frames.forEach((f, idx) => {
      const parsed = extractDataUrlParts(f.dataUrl);
      if (parsed) {
        inputParts.push({
          type: 'text',
          text: `[FRAME ${idx} | id=${f.id} | t=${f.timestampSec.toFixed(2)}s]`,
        });
        inputParts.push({
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.data,
        });
      }
    });

    const refFrames = Array.isArray(body.referenceFrames) ? body.referenceFrames.slice(0, 2) : [];
    if (refFrames.length > 0) {
      inputParts.push({
        type: 'text',
        text: 'REFERENTIEBEELDEN VAN EERDERE INSPECTIE (vergelijk zichtbare wijzigingen op overeenkomstige onderdelen):',
      });
      for (const rf of refFrames) {
        const parsed = extractDataUrlParts(rf.dataUrl);
        if (parsed) {
          inputParts.push({ type: 'text', text: `[REFERENTIE partId=${rf.partId}]` });
          inputParts.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
        }
      }
    }

    const ai = getGeminiClient();

    const interaction = await ai.interactions.create({
      model,
      input: inputParts,
      system_instruction:
        'Je bent de kern-schadedetectie-engine van DEUKER voor professionele Nederlandse autoverhuurinspecties. ' +
        'Jouw twee hoogste prioriteiten zijn gelijkwaardig: (1) mis NOOIT echte, zichtbare carrosserie-, bumper-, lak-, glas-, lamp- of velgschade (vooral grote of duidelijke schade niet!), en (2) rapporteer NOOIT reflecties, schaduwen, vuil, fabrieksnaden of achtergronden als schade. ' +
        'Gebruik exacte box_2d coördinaten [ymin, xmin, ymax, xmax] op schaal 0..1000 en rapporteer uitsluitend in het Nederlands.',
      generation_config: {
        thinking_level: thinkingLevel,
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            vehicleVisible: { type: 'boolean' },
            multipleVehiclesDetected: { type: 'boolean' },
            sceneWarning: { type: 'string' },
            frameObservations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  frameIndex: { type: 'integer' },
                  primarySide: { type: 'string' },
                  parts: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        partId: { type: 'string' },
                        visibility: { type: 'number' },
                        viewingAngle: { type: 'number' },
                      },
                      required: ['partId', 'visibility', 'viewingAngle'],
                    },
                  },
                },
                required: ['frameIndex', 'primarySide', 'parts'],
              },
            },
            detections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  frameIndex: { type: 'integer' },
                  partId: { type: 'string' },
                  side: { type: 'string' },
                  category: { type: 'string' },
                  box_2d: {
                    type: 'array',
                    items: { type: 'integer' },
                  },
                  confidence: { type: 'number' },
                  description: { type: 'string' },
                  physicalEvidence: { type: 'string' },
                  isTireOrRimNoiseSuspect: { type: 'boolean' },
                  reflectionRisk: { type: 'number' },
                  sizeClass: { type: 'string' },
                },
                required: [
                  'frameIndex',
                  'partId',
                  'side',
                  'category',
                  'box_2d',
                  'confidence',
                  'description',
                  'physicalEvidence',
                ],
              },
            },
            referenceNotes: { type: 'string' },
          },
          required: ['vehicleVisible', 'multipleVehiclesDetected', 'frameObservations', 'detections'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw);

    return NextResponse.json({
      ...parsed,
      modelUsed: model,
      thinkingLevel,
      latencyMs: Date.now() - startedAt,
      analyzedFrameCount: frames.length,
    });
  } catch (err) {
    const mapped = formatGeminiError(err);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code, latencyMs: Date.now() - startedAt },
      { status: mapped.status },
    );
  }
}
