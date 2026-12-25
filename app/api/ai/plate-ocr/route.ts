import { NextRequest, NextResponse } from 'next/server';
import { extractDataUrlParts, formatGeminiError, getGeminiClient } from '@/lib/server/gemini';
import { selectConsensusPlate } from '@/lib/engine/quality-coverage';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as { frames?: string[] };
    const frames = Array.isArray(body.frames) ? body.frames.slice(0, 3) : [];
    if (frames.length === 0) {
      return NextResponse.json({ error: 'Geen camerabeelden ontvangen voor kentekenherkenning.' }, { status: 400 });
    }

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [
      {
        type: 'text',
        text:
          'Lees het kenteken op dit voertuig (prioriteit Nederlandse kentekens, anders Europees). ' +
          'Als er geen kenteken leesbaar zichtbaar is, retourneer een lege lijst candidates. Verzin nooit een kenteken.',
      },
    ];

    for (const f of frames) {
      const parsed = extractDataUrlParts(f);
      if (parsed) {
        inputParts.push({
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.data,
        });
      }
    }

    if (inputParts.length <= 1) {
      return NextResponse.json({ error: 'Ongeldig beeldformaat voor OCR.' }, { status: 400 });
    }

    const ai = getGeminiClient();
    const model = 'gemini-helium';
    const interaction = await ai.interactions.create({
      model,
      input: inputParts,
      system_instruction:
        'Je bent een nauwkeurige Europese kenteken-OCR voor Nederlandse en Europese autoverhuurvoertuigen. ' +
        'Corrigeer perspectief mentaal, wees streng bij onzekerheid, en verzin nooit karakters die niet zichtbaar zijn.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            candidates: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  confidence: { type: 'number' },
                  countryHint: { type: 'string' },
                },
                required: ['text', 'confidence'],
              },
            },
            vehicleDetected: { type: 'boolean' },
            notes: { type: 'string' },
          },
          required: ['candidates', 'vehicleDetected'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as {
      candidates?: Array<{ text: string; confidence: number; countryHint?: string }>;
      vehicleDetected?: boolean;
      notes?: string;
    };

    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const consensus = selectConsensusPlate(candidates);

    return NextResponse.json({
      plate: consensus.bestPlate,
      confidence: consensus.confidence,
      needsConfirmation: consensus.needsConfirmation,
      candidates,
      vehicleDetected: Boolean(parsed.vehicleDetected),
      notes: parsed.notes || '',
      modelUsed: model,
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
