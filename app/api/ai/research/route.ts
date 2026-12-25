import { NextRequest, NextResponse } from 'next/server';
import { formatGeminiError, getGeminiClient } from '@/lib/server/gemini';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface InteractionStepLike {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
  summary?: Array<{ type?: string; text?: string }>;
  arguments?: unknown;
}

function extractStepsSummary(steps: InteractionStepLike[] = []) {
  const thoughts: string[] = [];
  const searchQueries: string[] = [];
  let fullOutput = '';

  for (const step of steps) {
    if (step.type === 'thought' && Array.isArray(step.summary)) {
      const text = step.summary
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      if (text.trim()) thoughts.push(text.trim());
    } else if (step.type === 'google_search_call') {
      const args = step.arguments as { queries?: string[]; query?: string } | undefined;
      if (Array.isArray(args?.queries)) searchQueries.push(...args.queries);
      else if (typeof args?.query === 'string') searchQueries.push(args.query);
    } else if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item.type === 'text' && typeof item.text === 'string') {
          fullOutput += item.text;
        }
      }
    }
  }

  return { thoughts, searchQueries, fullOutput };
}

// POST: Start autonomous Deep Research (deep-research-preview-04-2026) or fast grounded web research (gemini-helium + google_search)
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as {
      topic?: string;
      mode?: 'deep-research' | 'helium-search';
    };
    const topic = (body.topic || '').trim();
    if (topic.length < 6 || topic.length > 2000) {
      return NextResponse.json(
        { error: 'Geef een duidelijke onderzoeksvraag op (minimaal 6 tekens).' },
        { status: 400 },
      );
    }

    const ai = getGeminiClient();
    const mode = body.mode || 'helium-search';

    if (mode === 'deep-research') {
      const interaction = await ai.interactions.create({
        agent: 'deep-research-preview-04-2026',
        input:
          `Voer grondig technisch AI-onderzoek uit voor DEUKER (voertuiginspectie- en schadedetectieplatform voor Europese autoverhuurbedrijven). ` +
          `Antwoord in gestructureerd Nederlands met bronvermelding, vergelijkende tabellen, licenties, en eerlijke beperkingen.\n\nOnderzoeksvraag: ${topic}`,
        agent_config: {
          type: 'deep-research',
          thinking_summaries: 'auto',
        },
        background: true,
      });

      return NextResponse.json({
        mode: 'deep-research',
        interactionId: interaction.id,
        status: interaction.status || 'in_progress',
        modelUsed: 'deep-research-preview-04-2026',
        latencyMs: Date.now() - startedAt,
      });
    }

    // Standard-key grounded research via gemini-helium + Google Search
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input:
        `Voer technisch onderzoek uit voor het DEUKER voertuiginspectieplatform (computer vision, datasets, modellen, verhuurmarkt). ` +
        `Geef een eerlijk, onderbouwd Nederlands rapport met bronvermelding en een vergelijkingstabel.\n\nOnderzoeksvraag: ${topic}`,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'high' },
      store: false,
    });

    const extracted = extractStepsSummary(interaction.steps as InteractionStepLike[]);

    return NextResponse.json({
      mode: 'helium-search',
      interactionId: interaction.id,
      status: 'completed',
      modelUsed: 'gemini-helium (Google Search)',
      thoughts: extracted.thoughts,
      searchQueries: extracted.searchQueries,
      report: extracted.fullOutput || interaction.output_text || '',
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

// GET: Poll background Deep Research interaction status & live steps
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || '';
  if (!id || !/^[a-zA-Z0-9_\-\/]+$/.test(id)) {
    return NextResponse.json({ error: 'Ongeldig interaction ID.' }, { status: 400 });
  }

  try {
    const ai = getGeminiClient();
    const result = await ai.interactions.get(id);
    const extracted = extractStepsSummary(result.steps as InteractionStepLike[]);

    return NextResponse.json({
      interactionId: result.id,
      status: result.status,
      thoughts: extracted.thoughts,
      searchQueries: extracted.searchQueries,
      report: extracted.fullOutput || result.output_text || '',
      error: (result as unknown as { error?: string }).error,
    });
  } catch (err) {
    const mapped = formatGeminiError(err);
    return NextResponse.json({ error: mapped.message, code: mapped.code }, { status: mapped.status });
  }
}
