'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  Car,
  History,
  Plus,
  Search,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useDeuker } from '@/components/DeukerProvider';
import { Vehicle3DModel } from '@/components/Vehicle3DModel';
import { getPartsForBodyType } from '@/lib/vehicle-catalog';
import { PartCoverageRecord } from '@/lib/types';

export function VehicleDossierScreen() {
  const {
    workspace,
    selectedVehicleId,
    setSelectedVehicleId,
    setSelectedInspectionId,
    navigate,
    addRepairLog,
  } = useDeuker();

  const [queryStr, setQueryStr] = useState('');
  const [repairPart, setRepairPart] = useState('');
  const [repairDesc, setRepairDesc] = useState('');

  const filtered = workspace.vehicles.filter((v) => {
    const q = queryStr.trim().toLowerCase();
    if (!q) return true;
    return (
      v.plate.toLowerCase().includes(q) ||
      v.make.toLowerCase().includes(q) ||
      v.model.toLowerCase().includes(q)
    );
  });

  const activeVehicle =
    workspace.vehicles.find((v) => v.id === selectedVehicleId) ?? filtered[0] ?? null;

  const vehicleInspections = activeVehicle
    ? workspace.inspections.filter((i) => i.vehicleId === activeVehicle.id)
    : [];
  const vehicleRefs = activeVehicle
    ? workspace.referenceScans.filter((r) => r.vehicleId === activeVehicle.id)
    : [];
  const activeRef = vehicleRefs.find((r) => r.active);
  const vehicleRepairs = activeVehicle
    ? workspace.repairLogs.filter((r) => r.vehicleId === activeVehicle.id)
    : [];
  const latestInspection = vehicleInspections[0];

  const displayParts: PartCoverageRecord[] = latestInspection
    ? latestInspection.coverage.parts
    : activeVehicle
      ? getPartsForBodyType(activeVehicle.bodyType).map((p) => ({
          partId: p.id,
          label: p.label,
          side: p.side,
          mandatory: p.mandatoryInFullScan,
          visibility: 0,
          sharpness: 0,
          effectiveResolution: 0,
          exposure: 0,
          viewingAngle: 0,
          occlusion: 0,
          multiViewEvidence: 0,
          usableAngles: 0,
          evidenceFrameIds: [],
          weightedScore: 0,
          meetsHardMinimums: false,
          state: 'uninspected',
        }))
      : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-display text-white">Voertuigdossiers</h1>
          <p className="text-xs text-[#9198A1]">
            Volledige inspectiehistorie, actieve referentiescans, bekende schades en herstelregistratie.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('plate-scanner')}
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
        >
          <Plus className="w-4 h-4" />
          Nieuw voertuig registreren
        </button>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left Vehicle List */}
        <aside className="lg:col-span-4 rounded-xl border border-white/10 bg-[#141619] overflow-hidden flex flex-col">
          <div className="p-3 border-b border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-[#9198A1] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryStr}
                onChange={(e) => setQueryStr(e.target.value)}
                placeholder="Zoek kenteken, merk of model..."
                className="w-full rounded-lg border border-white/10 bg-[#090A0C] pl-9 pr-3 py-2 text-xs text-white focus:border-[#FF6A00] focus:outline-none"
              />
            </div>
          </div>

          <div className="divide-y divide-white/10 max-h-[560px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#9198A1]">
                Geen voertuigen gevonden. Registreer een kenteken om een dossier te starten.
              </div>
            ) : (
              filtered.map((v) => {
                const selected = activeVehicle?.id === v.id;
                const count = workspace.inspections.filter((i) => i.vehicleId === v.id).length;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVehicleId(v.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-center justify-between gap-2 ${
                      selected ? 'bg-[#FF6A00]/15 border-l-2 border-[#FF6A00]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-sm text-white">{v.plate}</div>
                      <div className="text-xs text-[#9198A1] truncate">
                        {v.make} {v.model} · {v.color}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-mono text-white">{count} scans</div>
                      <div className="text-[10px] text-[#9198A1]">
                        {v.activeReferenceVersion ? `Ref v${v.activeReferenceVersion}` : 'Geen ref'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Active Vehicle Dossier */}
        <section className="lg:col-span-8 space-y-5">
          {!activeVehicle ? (
            <div className="rounded-xl border border-white/10 bg-[#141619] p-10 text-center space-y-3">
              <Car className="w-8 h-8 text-[#9198A1] mx-auto" />
              <div className="text-sm font-semibold text-white">Geen voertuig geselecteerd</div>
              <p className="text-xs text-[#9198A1]">
                Scan of voer een kenteken in om een voertuigdossier aan te maken.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <h2 className="text-2xl font-mono font-bold text-white">{activeVehicle.plate}</h2>
                      <span className="text-xs font-mono text-[#9198A1]">ID: {activeVehicle.id}</span>
                    </div>
                    <p className="text-sm text-[#E2E8F0] mt-0.5">
                      {activeVehicle.make} {activeVehicle.model} · {activeVehicle.color} ·{' '}
                      {activeVehicle.bodyType}
                    </p>
                    <div className="flex flex-wrap gap-4 text-xs text-[#9198A1] mt-2">
                      <span>RDW: {activeVehicle.rdwVerified ? 'Geverifieerd' : 'Handmatig'}</span>
                      {activeVehicle.fuelType && <span>Brandstof: {activeVehicle.fuelType}</span>}
                      {activeVehicle.massKg && <span>Massa: {activeVehicle.massKg} kg</span>}
                      {activeVehicle.firstRegistration && (
                        <span>1e toelating: {activeVehicle.firstRegistration}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVehicleId(activeVehicle.id);
                      navigate('inspection-select');
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
                  >
                    Vervolginspectie starten
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Active Reference Card */}
                <div className="rounded-lg border border-white/10 bg-[#090A0C] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck
                      className={`w-4 h-4 ${activeRef ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}
                    />
                    {activeRef ? (
                      <div>
                        <span className="font-semibold text-white">
                          Actieve referentiescan v{activeRef.version}
                        </span>
                        <span className="text-[#9198A1] ml-2">
                          Bevestigd op {new Date(activeRef.confirmedAt).toLocaleDateString('nl-NL')} door{' '}
                          {activeRef.confirmedBy} · {activeRef.knownDamages.length} bekende schade(s)
                        </span>
                      </div>
                    ) : (
                      <span className="text-[#9198A1]">
                        Nog geen bevestigde referentiescan voor dit voertuig.
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[#9198A1]">
                    {vehicleRefs.length} versie(s) in archief
                  </span>
                </div>
              </div>

              <Vehicle3DModel
                bodyType={activeVehicle.bodyType}
                parts={displayParts}
                heightClass="h-[280px]"
                compact
              />

              {/* Timeline of inspections */}
              <div className="rounded-xl border border-white/10 bg-[#141619] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-2">
                  <History className="w-4 h-4 text-[#FF6A00]" />
                  <h3 className="text-sm font-semibold text-white">
                    Inspectiehistorie ({vehicleInspections.length})
                  </h3>
                </div>
                {vehicleInspections.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#9198A1]">
                    Nog geen inspecties opgeslagen voor dit voertuig.
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {vehicleInspections.map((insp) => (
                      <button
                        key={insp.id}
                        type="button"
                        onClick={() => {
                          setSelectedInspectionId(insp.id);
                          navigate('results');
                        }}
                        className="w-full text-left px-5 py-3 hover:bg-white/[0.03] flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-white">
                            {insp.inspectionType} · {new Date(insp.createdAt).toLocaleString('nl-NL')}
                          </div>
                          <div className="text-[#9198A1]">
                            Inspecteur: {insp.inspectorName} · Dekking {insp.coverage.overallPercent}%
                          </div>
                        </div>
                        <div className="font-mono text-white">
                          {insp.damages.length} schades →
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Repair Log */}
              <div className="rounded-xl border border-white/10 bg-[#141619] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#FF6A00]" />
                  <h3 className="text-sm font-semibold text-white">
                    Herstelregistratie ({vehicleRepairs.length})
                  </h3>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!repairPart.trim() || !repairDesc.trim()) return;
                    addRepairLog({
                      vehicleId: activeVehicle.id,
                      partLabel: repairPart.trim(),
                      description: repairDesc.trim(),
                      repairedAt: new Date().toISOString(),
                    });
                    setRepairPart('');
                    setRepairDesc('');
                  }}
                  className="grid sm:grid-cols-3 gap-2.5 text-xs"
                >
                  <input
                    type="text"
                    value={repairPart}
                    onChange={(e) => setRepairPart(e.target.value)}
                    placeholder="Onderdeel (bijv. Voorbumper)"
                    className="rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white"
                  />
                  <input
                    type="text"
                    value={repairDesc}
                    onChange={(e) => setRepairDesc(e.target.value)}
                    placeholder="Herstelomschrijving (spuitwerk / vervangen)"
                    className="rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2 text-white"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-white text-[#090A0C] hover:bg-white/90 font-semibold px-3 py-2"
                  >
                    Herstel loggen
                  </button>
                </form>

                {vehicleRepairs.length > 0 && (
                  <div className="space-y-2">
                    {vehicleRepairs.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-lg border border-white/5 bg-[#090A0C] px-3.5 py-2.5 text-xs flex justify-between gap-2"
                      >
                        <div>
                          <strong className="text-white">{r.partLabel}</strong> — {r.description}
                        </div>
                        <span className="text-[#9198A1] shrink-0">
                          {new Date(r.repairedAt).toLocaleDateString('nl-NL')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
