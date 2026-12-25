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

    const frames = Array.isArray(body.frames) ? body.frames.slice(0, 10) : [];
    if (frames.length === 0) {
      return NextResponse.json(
        { error: 'Geen videoframes ontvangen voor AI-schadeanalyse.' },
        { status: 400 },
      );
    }

    const useCarbon = Boolean(body.useCarbonHighThinking);
    const model = useCarbon ? 'gemini-4-carbon' : 'gemini-helium';

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [
      {
        type: 'text',
        text:
          `Analyseer ${frames.length} geselecteerde inspectieframes van voertuig ${body.plate || 'onbekend'} (type: ${body.vehicleBodyType || 'hatchback'}).\n` +
          `Geldige partId-waarden: ${VALID_PART_IDS.join(', ')}.\n` +
          `Geldige category-waarden: ${VALID_CATEGORY_IDS.join(', ')}.\n` +
          (body.knownDamagesSummary
            ? `Bekende schades uit eerdere referentie-inspectie:\n${body.knownDamagesSummary}\n`
            : 'Er is nog geen eerdere referentiescan voor dit voertuig.\n') +
          'Inspecteer elk frame op:\n' +
          '1. Is er daadwerkelijk een voertuig (of voertuigonderdeel) zichtbaar? Zijn er meerdere voertuigen in beeld?\n' +
          '2. Welke specifieke onderdelen (partId) zijn per frame duidelijk zichtbaar (geef visibility 0..1 en viewingAngle 0..1)?\n' +
          '3. Mogelijke zichtbare beschadigingen OF onverwachte visuele veranderingen (zoals een toegevoegd tijdelijk voorwerp/sticker -> category "unexpected_visual_change").\n' +
          'STRIKTE REGELS (DENTRA-LESSEN):\n' +
          '- Markeer NOOIT normale bandenletters, fabrikantlogo’s, normaal profiel, ventielen, zeepbellen, waterdruppels, fabrieksnaden, parkeersensoren of reflecties van gebouwen/wolken als schade (zet isTireOrRimNoiseSuspect=true of reflectionRisk>=0.8 als twijfelachtig).\n' +
          '- Doe NOOIT definitieve uitspraken over bandenspanning of verkeersveiligheid op basis van RGB-beelden.\n' +
          '- Geef NOOIT millimeters/centimeters als er geen fysieke schaal zichtbaar is; gebruik uitsluitend sizeClass (klein/middelgroot/groot/onbekend).\n' +
          '- Als een frame geen schade toont, retourneer GEEN verzonnen detecties. Een lege detections-lijst is volledig acceptabel bij een onbeschadigde auto.',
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

    const refFrames = Array.isArray(body.referenceFrames) ? body.referenceFrames.slice(0, 3) : [];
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

    // Note: Do NOT set max_output_tokens when using high thinking on gemini-4-carbon
    const interaction = await ai.interactions.create({
      model,
      input: inputParts,
      system_instruction:
        'Je bent de kern-computer-vision-verificatie-engine van DEUKER, een professioneel voertuiginspectiesysteem voor Europese autoverhuurbedrijven. ' +
        'Je rapporteert uitsluitend in het Nederlands, bent extreem eerlijk over onzekerheid en zichtbaarheid, en fabriceert nooit schades.',
      generation_config: {
        thinking_level: useCarbon ? 'high' : 'medium',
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
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                  confidence: { type: 'number' },
                  description: { type: 'string' },
                  isTireOrRimNoiseSuspect: { type: 'boolean' },
                  reflectionRisk: { type: 'number' },
                  sizeClass: { type: 'string' },
                },
                required: ['frameIndex', 'partId', 'side', 'category', 'x', 'y', 'width', 'height', 'confidence', 'description'],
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
      thinkingLevel: useCarbon ? 'high' : 'medium',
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
