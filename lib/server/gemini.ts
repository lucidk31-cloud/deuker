import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey.trim() !== '' && apiKey !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new Error(
      'GEMINI_API_KEY ontbreekt op de server. Stel deze in via de omgevingsvariabelen (bijv. Vercel Environment Variables).',
    );
  }
  const apiKey = process.env.GEMINI_API_KEY as string;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function formatGeminiError(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message:
        'Gemini API-toegang geweigerd (403). Controleer GEMINI_API_KEY in de server-omgevingsvariabelen of schakel terug naar het standaardmodel (gemini-helium) als een betaald model is gekozen.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message:
        'API-quotum bereikt (429). Wacht even en probeer opnieuw, of gebruik een sleutel met facturering voor zwaardere modellen in de server-omgevingsvariabelen.',
    };
  }
  if (lower.includes('timeout') || lower.includes('deadline')) {
    return {
      status: 504,
      code: 'API_TIMEOUT',
      message: 'API-timeout tijdens AI-analyse. Probeer het opnieuw met minder frames of een stabielere verbinding.',
    };
  }
  if (lower.includes('gemini_api_key ontbreekt')) {
    return {
      status: 503,
      code: 'KEY_MISSING',
      message: raw,
    };
  }
  return {
    status: 502,
    code: 'AI_ANALYSIS_FAILED',
    message: `AI-analyse mislukt: ${raw.slice(0, 260)}`,
  };
}

export function extractDataUrlParts(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  return {
    mimeType: match[1],
    data: match[2].replace(/\s/g, ''),
  };
}
