import { NextResponse } from 'next/server';
import { isGeminiConfigured } from '@/lib/server/gemini';
import { isAbortTimeoutError, resolvePythonServiceUrl } from '@/lib/server/python-service';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

function buildMissingCapabilities(opts: {
  pythonServiceActive: boolean;
  weightsPresent: boolean;
  geminiConfigured: boolean;
}): string[] {
  const missing: string[] = [];
  if (!opts.pythonServiceActive) {
    missing.push(
      'Optionele Python/FastAPI kwaliteitsservice (PYTHON_SERVICE_URL wordt op Vercel automatisch geïnjecteerd via service bindings).',
    );
  }
  if (!opts.weightsPresent) {
    missing.push(
      'Getrainde YOLO11-modelgewichten (optioneel; DEUKER_MODEL_WEIGHTS is niet geconfigureerd of niet aanwezig).',
    );
  }
  if (!opts.geminiConfigured) {
    missing.push(
      'Gemini AI-schadeanalyse, kenteken-OCR en onderzoek (GEMINI_API_KEY niet ingesteld op de server).',
    );
  }
  return missing;
}

export async function GET() {
  const geminiConfigured = isGeminiConfigured();
  const targetUrl = resolvePythonServiceUrl('health');

  if (!targetUrl) {
    const activeDamageEngines = geminiConfigured
      ? ['eigen_cv_local', 'gemini_server']
      : ['eigen_cv_local'];
    return NextResponse.json({
      status: 'optional_not_configured',
      pythonServiceConfigured: false,
      weightsPresent: false,
      geminiConfigured,
      fallback: geminiConfigured ? 'gemini_available' : 'local_cv_only',
      activeDamageEngines,
      missingCapabilities: buildMissingCapabilities({
        pythonServiceActive: false,
        weightsPresent: false,
        geminiConfigured,
      }),
      message: geminiConfigured
        ? 'Python-service is optioneel en lokaal niet gekoppeld. Schadeanalyse werkt via Gemini (/api/ai/analyze-inspection) en de lokale Eigen CV-Engine.'
        : 'Python-service en Gemini AI zijn niet actief. De lokale Eigen CV-Engine blijft 100% beschikbaar zonder API-sleutels.',
    });
  }

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return NextResponse.json(
        {
          status: 'error',
          pythonServiceConfigured: true,
          geminiConfigured,
          fallback: geminiConfigured ? 'gemini_available' : 'local_cv_only',
          error: `Onverwachte respons van vision-service (status ${res.status}).`,
        },
        { status: 502 },
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    const weightsPresent = Boolean(data.weights_present);
    const activeDamageEngines = [
      'eigen_cv_local',
      ...(weightsPresent ? ['python_yolo_weights'] : []),
      ...(geminiConfigured ? ['gemini_server'] : []),
    ];

    return NextResponse.json(
      {
        ...data,
        pythonServiceConfigured: true,
        geminiConfigured,
        fallback: weightsPresent
          ? 'none'
          : geminiConfigured
            ? 'gemini_available'
            : 'local_cv_only',
        activeDamageEngines,
        missingCapabilities: buildMissingCapabilities({
          pythonServiceActive: res.ok,
          weightsPresent,
          geminiConfigured,
        }),
      },
      { status: res.status },
    );
  } catch (err) {
    const fallback = geminiConfigured ? 'gemini_available' : 'local_cv_only';
    if (isAbortTimeoutError(err)) {
      return NextResponse.json(
        {
          status: 'timeout',
          pythonServiceConfigured: true,
          geminiConfigured,
          fallback,
          missingCapabilities: buildMissingCapabilities({
            pythonServiceActive: false,
            weightsPresent: false,
            geminiConfigured,
          }),
          error: 'Time-out bij verbinden met de interne vision-service. Gemini/Eigen CV blijft beschikbaar.',
        },
        { status: 504 },
      );
    }
    return NextResponse.json(
      {
        status: 'unreachable',
        pythonServiceConfigured: true,
        geminiConfigured,
        fallback,
        missingCapabilities: buildMissingCapabilities({
          pythonServiceActive: false,
          weightsPresent: false,
          geminiConfigured,
        }),
        error: 'De interne vision-service is momenteel niet bereikbaar. Gemini/Eigen CV blijft beschikbaar.',
      },
      { status: 502 },
    );
  }
}
