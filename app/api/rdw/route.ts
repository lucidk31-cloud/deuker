import { NextRequest, NextResponse } from 'next/server';
import { normalizeDutchPlate } from '@/lib/engine/quality-coverage';
import type { VehicleBodyType } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

function inferBodyType(inrichting: string, brandstof: string): VehicleBodyType {
  const low = (inrichting || '').toLowerCase();
  const fuel = (brandstof || '').toLowerCase();
  if (fuel.includes('elektriciteit') && !fuel.includes('benzine') && !fuel.includes('diesel')) {
    return 'ev';
  }
  if (low.includes('cabriolet')) return 'cabriolet';
  if (low.includes('coup')) return 'coupe';
  if (low.includes('stationwagen') || low.includes('combi')) return 'stationwagen';
  if (low.includes('mpv') || low.includes('suv') || low.includes('terrein')) return 'suv';
  if (low.includes('gesloten') || low.includes('bestel')) return 'bestelbus';
  if (low.includes('bus') || low.includes('kampeer')) return 'personenbus';
  if (low.includes('sedan')) return 'sedan';
  return 'hatchback';
}

export async function GET(req: NextRequest) {
  const rawPlate = req.nextUrl.searchParams.get('plate') ?? '';
  const norm = normalizeDutchPlate(rawPlate);

  if (!norm.rawClean || !/^[A-Z0-9]{4,8}$/.test(norm.rawClean)) {
    return NextResponse.json(
      { found: false, error: 'Ongeldig kentekenformaat voor RDW-opvraging.' },
      { status: 400 },
    );
  }

  try {
    const baseUrl = `https://opendata.rdw.nl/resource/m9d7-ebf2.json?kenteken=${encodeURIComponent(norm.rawClean)}`;
    const fuelUrl = `https://opendata.rdw.nl/resource/8ys7-d773.json?kenteken=${encodeURIComponent(norm.rawClean)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    const [vehicleRes, fuelRes] = await Promise.all([
      fetch(baseUrl, { signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store' }),
      fetch(fuelUrl, { signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store' }).catch(
        () => null,
      ),
    ]);
    clearTimeout(timer);

    if (!vehicleRes.ok) {
      return NextResponse.json(
        {
          found: false,
          source: 'opendata.rdw.nl',
          error: `RDW Open Data reageerde met status ${vehicleRes.status}. Vul de voertuiggegevens handmatig in.`,
        },
        { status: 502 },
      );
    }

    const rows = (await vehicleRes.json()) as Array<Record<string, string>>;
    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({
        found: false,
        plate: norm.formatted,
        source: 'opendata.rdw.nl',
        message: 'Geen openbaar RDW-record gevonden voor dit kenteken.',
      });
    }

    const r = rows[0];
    let fuelType = '';
    if (fuelRes && fuelRes.ok) {
      const fRows = (await fuelRes.json()) as Array<Record<string, string>>;
      if (Array.isArray(fRows) && fRows.length > 0) {
        fuelType = Array.from(new Set(fRows.map((f) => f.brandstof_omschrijving).filter(Boolean))).join(' / ');
      }
    }

    const rawDate = r.datum_eerste_toelating || '';
    const formattedDate =
      rawDate.length === 8
        ? `${rawDate.slice(6, 8)}-${rawDate.slice(4, 6)}-${rawDate.slice(0, 4)}`
        : rawDate || undefined;

    const massKg = r.massa_rijklaar ? Number(r.massa_rijklaar) : undefined;

    return NextResponse.json({
      found: true,
      source: 'opendata.rdw.nl',
      plate: norm.formatted,
      make: r.merk || '',
      model: r.handelsbenaming || '',
      color: r.eerste_kleur || '',
      vehicleKind: r.voertuigsoort || '',
      inrichting: r.inrichting || '',
      firstRegistration: formattedDate,
      fuelType: fuelType || undefined,
      massKg: Number.isFinite(massKg) ? massKg : undefined,
      bodyType: inferBodyType(r.inrichting || '', fuelType),
    });
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? 'RDW-verbinding time-out. U kunt de voertuiggegevens handmatig invoeren.'
      : 'Kan RDW Open Data momenteel niet bereiken. Voer het voertuig handmatig in.';
    return NextResponse.json({ found: false, source: 'opendata.rdw.nl', error: msg }, { status: 502 });
  }
}
