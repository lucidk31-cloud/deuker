import { NextRequest, NextResponse } from 'next/server';
import { isGeminiConfigured } from '@/lib/server/gemini';
import { isAbortTimeoutError, resolvePythonServiceUrl } from '@/lib/server/python-service';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export async function POST(req: NextRequest) {
  const geminiConfigured = isGeminiConfigured();
  const targetUrl = resolvePythonServiceUrl('analyze-frame');

  if (!targetUrl) {
    const missingCapabilities = [
      'Optionele Python/FastAPI kwaliteitsservice (PYTHON_SERVICE_URL wordt op Vercel automatisch geïnjecteerd via service bindings).',
      'Getrainde YOLO11-modelgewichten (optioneel; DEUKER_MODEL_WEIGHTS is niet ingesteld).',
      ...(geminiConfigured ? [] : ['Gemini AI-schadeanalyse (GEMINI_API_KEY niet ingesteld op de server).']),
    ];
    return NextResponse.json({
      status: 'optional_not_configured',
      detections: [],
      geminiConfigured,
      fallback: geminiConfigured ? 'gemini_available' : 'local_cv_only',
      recommendedEndpoint: geminiConfigured ? '/api/ai/analyze-inspection' : null,
      missingCapabilities,
      message: geminiConfigured
        ? 'Python-service is niet gekoppeld (optioneel). Gebruik Gemini via /api/ai/analyze-inspection voor schadeanalyse of de lokale Eigen CV-Engine.'
        : 'Python-service en Gemini AI zijn niet ingesteld. Gebruik de lokale Eigen CV-Engine in de browser (geen API-sleutels nodig).',
    });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: 'Ongeldige aanvraag. Gebruik multipart/form-data met een afbeeldingsveld "file".' },
      { status: 400 },
    );
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'Geen geldig afbeeldingsbestand ontvangen in veld "file".' },
      { status: 400 },
    );
  }

  if (file.size === 0) {
    return NextResponse.json({ error: 'Leeg afbeeldingsbestand ontvangen.' }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: 'Afbeelding overschrijdt de maximale grootte van 10 MB.' },
      { status: 413 },
    );
  }

  const mimeType = (file.type || '').toLowerCase();
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      { error: 'Niet-ondersteund bestandstype. Upload JPEG, PNG of WebP.' },
      { status: 415 },
    );
  }

  const rawConf = req.nextUrl.searchParams.get('conf') ?? formData.get('conf');
  const parsedConf = rawConf !== null && rawConf !== '' ? Number(rawConf) : 0.42;
  const conf = Number.isFinite(parsedConf) ? Math.min(0.99, Math.max(0.01, parsedConf)) : 0.42;
  targetUrl.searchParams.set('conf', conf.toFixed(2));

  const outbound = new FormData();
  outbound.append('file', file, 'frame.jpg');

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      body: outbound,
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return NextResponse.json(
        {
          error: `Onverwachte respons van vision-service (status ${res.status}).`,
          fallback: geminiConfigured ? 'gemini_available' : 'local_cv_only',
        },
        { status: 502 },
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    if (data.status === 'no_model_weights') {
      return NextResponse.json(
        {
          ...data,
          geminiConfigured,
          fallback: geminiConfigured ? 'gemini_available' : 'local_cv_only',
          recommendedEndpoint: geminiConfigured ? '/api/ai/analyze-inspection' : null,
          missingCapabilities: [
            'Getrainde YOLO11-modelgewichten (DEUKER_MODEL_WEIGHTS is niet aanwezig).',
            ...(geminiConfigured
              ? []
              : ['Gemini AI-schadeanalyse (GEMINI_API_KEY niet ingesteld op de server).']),
          ],
          message: geminiConfigured
            ? 'Geen getrainde modelgewichten aanwezig. Beeldkwaliteit is gemeten via Python/numpy; gebruik Gemini (/api/ai/analyze-inspection) voor schadeanalyse.'
            : 'Geen getrainde modelgewichten en geen Gemini-sleutel aanwezig. Beeldkwaliteit is gemeten via Python/numpy; gebruik de lokale Eigen CV-Engine voor detectie.',
        },
        { status: res.status },
      );
    }

    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    const fallback = geminiConfigured ? 'gemini_available' : 'local_cv_only';
    if (isAbortTimeoutError(err)) {
      return NextResponse.json(
        {
          error: 'Time-out bij beeldanalyse in de interne vision-service.',
          fallback,
          recommendedEndpoint: geminiConfigured ? '/api/ai/analyze-inspection' : null,
        },
        { status: 504 },
      );
    }
    return NextResponse.json(
      {
        error: 'De interne vision-service is momenteel niet bereikbaar.',
        fallback,
        recommendedEndpoint: geminiConfigured ? '/api/ai/analyze-inspection' : null,
      },
      { status: 502 },
    );
  }
}
