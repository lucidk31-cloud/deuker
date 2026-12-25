import { NextRequest, NextResponse } from 'next/server';
import { extractDataUrlParts, formatGeminiError, getGeminiClient } from '@/lib/server/gemini';
import { ALL_VEHICLE_PARTS, DAMAGE_CATEGORIES } from '@/lib/vehicle-catalog';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VALID_PART_IDS = ALL_VEHICLE_PARTS.map((p) => p.id);
const VALID_CATEGORY_IDS = DAMAGE_CATEGORIES.map((c) => c.id);

export interface VerifyCandidatePayload {
  candidateId: string;
  partId: string;
  category: string;
  description: string;
  initialConfidence: number;
  cropDataUrl: string;
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as {
      candidates?: VerifyCandidatePayload[];
      vehicleBodyType?: string;
      plate?: string;
      useCarbonHighThinking?: boolean;
    };

    const candidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 10) : [];
    if (candidates.length === 0) {
      return NextResponse.json({
        verdicts: [],
        modelUsed: 'none',
        latencyMs: 0,
      });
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
          `VOERTUIGINSPECTIE — FASE 2 (KRITISCHE CLOSE-UP EXPERTVERIFICATIE)\n` +
          `Je ontvangt ${candidates.length} ingezoomde close-up(s) van mogelijke schades op voertuig ${body.plate || 'onbekend'} (${body.vehicleBodyType || 'hatchback'}).\n` +
          `In elke close-up geeft het dunne gestippelde oranje kader de voorgestelde schadeplek aan.\n\n` +
          `JOUW TAAK ALS ONAFHANKELIJK NEDERLANDS AUTOSCHADE-EXPERT:\n` +
          `Beoordeel elke kandidaat keihard en eerlijk op basis van de ingezoomde pixels:\n` +
          `- Zet verified=true ALLEEN als er in of direct op het kader ONMISKENBARE FYSIEKE SCHADE zichtbaar is:\n` +
          `  * Echte vervorming/deuk/knik in metaal of kunststof (waar reflectielijnen abrupt breken of het oppervlak zichtbaar ingedeukt/gescheurd is)\n` +
          `  * Echte lakbeschadiging, schaafplek, diepe/fijne kras door de blanke lak of laklaag, lakoverdracht of steenslag\n` +
          `  * Gebarsten, gescheurd of ontbrekend glas, lamp, spiegel, grille, bumper of sierlijst\n` +
          `  * Duidelijke stoeprandschade/schram op metalen velgrand\n` +
          `- Zet verified=false onmiddellijk als het kader in werkelijkheid een van de volgende valse meldingen omvat:\n` +
          `  * "reflection": spiegeling van lucht, wolken, bomen, gebouwen, hekken, lichtmasten, zonlicht of andere auto's op glanzende lak of glas\n` +
          `  * "shadow_or_lighting": slagschaduw, donkere lichtovergang of normale carrosseriewelving\n` +
          `  * "dirt_or_water": modder, stof, waterdruppels, zeepresten of insecten/vogelpoep\n` +
          `  * "factory_part_or_seam": normale paneelnaad, deurgreep, parkeersensor, embleem, kenteken, bandletters, bandprofiel of koplampdesign\n` +
          `  * "background_or_non_vehicle": asfalt, muur, stoeprand of een ander voertuig op de achtergrond\n` +
          `  * "no_visible_damage": glad, intact oppervlak zonder overtuigend fysiek schadebewijs\n\n` +
          `Als verified=true, corrigeer waar nodig partId, category, sizeClass ("klein"/"middelgroot"/"groot"/"onbekend"), confidence (0..1) en geef een heldere Nederlandse beschrijving (dutchExplanation) zonder mm/cm-claims.\n` +
          `Geldige partId-waarden: ${VALID_PART_IDS.join(', ')}.\n` +
          `Geldige category-waarden: ${VALID_CATEGORY_IDS.join(', ')}.`,
      },
    ];

    const validCandidateIds: string[] = [];
    for (const c of candidates) {
      const parsed = extractDataUrlParts(c.cropDataUrl);
      if (!parsed) continue;
      validCandidateIds.push(c.candidateId);
      inputParts.push({
        type: 'text',
        text: `[KANDIDAAT id=${c.candidateId} | voorgestelde partId=${c.partId} | category=${c.category} | fase1Score=${Math.round(c.initialConfidence * 100)}% | toelichting="${c.description}"]`,
      });
      inputParts.push({
        type: 'image',
        mime_type: parsed.mimeType,
        data: parsed.data,
      });
    }

    if (validCandidateIds.length === 0) {
      return NextResponse.json({
        verdicts: [],
        modelUsed: model,
        latencyMs: Date.now() - startedAt,
      });
    }

    const ai = getGeminiClient();

    const interaction = await ai.interactions.create({
      model,
      input: inputParts,
      system_instruction:
        'Je bent een strenge senior autoschade-expert die valse meldingen (reflecties, schaduwen, vuil, fabrieksnaden) uitfiltert, maar echte zichtbare schade (groot én klein) altijd bevestigt met nauwkeurige Nederlandse vakomschrijving.',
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
            verdicts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  candidateId: { type: 'string' },
                  verified: { type: 'boolean' },
                  rejectReason: { type: 'string' },
                  partId: { type: 'string' },
                  category: { type: 'string' },
                  sizeClass: { type: 'string' },
                  confidence: { type: 'number' },
                  dutchExplanation: { type: 'string' },
                },
                required: ['candidateId', 'verified', 'confidence', 'dutchExplanation'],
              },
            },
          },
          required: ['verdicts'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{"verdicts":[]}';
    const parsed = JSON.parse(raw);

    return NextResponse.json({
      verdicts: Array.isArray(parsed.verdicts) ? parsed.verdicts : [],
      modelUsed: model,
      thinkingLevel,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const mapped = formatGeminiError(err);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code, latencyMs: Date.now() - startedAt },
      { status: mapped.status },
    );
  }
}
