'use client';

import React, { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Cloud, HardDrive, ShieldCheck } from 'lucide-react';
import { DeukerLogo } from '@/components/DeukerLogo';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { useDeuker } from '@/components/DeukerProvider';
import type { UserRole } from '@/lib/types';

export function LoginScreen() {
  const { loginWithGoogle, enterLocalWorkspace, authError, firestoreStatus } = useDeuker();
  const [localName, setLocalName] = useState('Inspecteur NL');
  const [localRole, setLocalRole] = useState<UserRole>('admin');
  const [signingIn, setSigningIn] = useState(false);

  const handleGoogle = async () => {
    setSigningIn(true);
    try {
      await loginWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090A0C] text-white flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between border-b border-white/10">
        <DeukerLogo showWordmark />
        <div className="flex items-center gap-3">
          <PWAInstallButton />
        </div>
      </header>

      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 grid lg:grid-cols-12 gap-10 items-center">
        {/* Left editorial pitch */}
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-mono uppercase tracking-[0.18em] text-[#FF6A00]">
            Voertuiginspectie & Schade-intelligentie · NL / EU
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold font-display tracking-tight text-white leading-[1.1]">
            Controleer elk voertuig op zichtbaar bewijs — zonder ruis of schijnzekerheid.
          </h1>
          <p className="text-base text-[#9198A1] max-w-xl leading-relaxed">
            DEUKER combineert live iPhone-videokwaliteitsmeting, RDW-kentekengegevens, adaptieve
            keyframeselectie en multimodale schadeverificatie voor Europese autoverhuurders.
          </p>

          <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-white/10">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                Eerlijke dekking
              </div>
              <p className="text-xs text-[#9198A1]">
                Gewogen kwaliteitsnorm per onderdeel met harde drempels voor scherpte en zichtbaarheid.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#FF6A00] shrink-0" />
                Slimme referentie
              </div>
              <p className="text-xs text-[#9198A1]">
                Bestaande schade blijft bekend en wordt nooit onterecht als nieuw of hersteld gemarkeerd.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#9198A1] shrink-0" />
                Volledig bewijs
              </div>
              <p className="text-xs text-[#9198A1]">
                Directe PDF-, JSON-, CSV-, ZIP- en Debug-pakketten met videotijdstempels.
              </p>
            </div>
          </div>
        </div>

        {/* Right authentication card */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-[#141619] p-6 sm:p-7 space-y-6">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold font-display text-white">Inloggen bij DEUKER</h2>
              <p className="text-xs text-[#9198A1]">
                Kies cloud-synchronisatie via Firebase Auth of werk direct lokaal op dit apparaat.
              </p>
            </div>

            {authError && (
              <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5] flex gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                <span>{authError}</span>
              </div>
            )}

            {/* Primary Google / Firebase Auth */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogle}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] disabled:opacity-60 text-white font-semibold text-sm px-4 py-3 min-h-[46px] transition-colors"
              >
                <Cloud className="w-4 h-4" />
                {signingIn ? 'Verbinding maken...' : 'Inloggen met Google (Firebase Cloud)'}
              </button>
              <div className="text-[11px] text-[#9198A1] flex items-center justify-between px-0.5">
                <span>Firestore database:</span>
                <span className="font-mono text-white">
                  {firestoreStatus === 'connected'
                    ? 'Bereikbaar'
                    : firestoreStatus === 'checking'
                      ? 'Controleren...'
                      : 'Offline / lokaal'}
                </span>
              </div>
            </div>

            <div className="relative flex items-center">
              <div className="flex-grow border-t border-white/10" />
              <span className="mx-3 text-[11px] uppercase tracking-wider text-[#9198A1]">of lokaal starten</span>
              <div className="flex-grow border-t border-white/10" />
            </div>

            {/* Direct local workspace entry (for field offline use / iOS preview) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                enterLocalWorkspace(localName, localRole);
              }}
              className="space-y-3"
            >
              <div>
                <label htmlFor="local-name" className="block text-xs text-[#9198A1] mb-1">
                  Naam inspecteur
                </label>
                <input
                  id="local-name"
                  type="text"
                  value={localName}
                  onChange={(e) => setLocalName(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white placeholder-[#9198A1]/50 focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
                  placeholder="Bijv. J. van den Berg"
                />
              </div>

              <div>
                <label htmlFor="local-role" className="block text-xs text-[#9198A1] mb-1">
                  Werkruimte-rol
                </label>
                <select
                  id="local-role"
                  value={localRole}
                  onChange={(e) => setLocalRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-white/10 bg-[#090A0C] px-3 py-2.5 text-sm text-white focus:border-[#FF6A00] focus:outline-none min-h-[44px]"
                >
                  <option value="admin">Beheerder (volledige toegang + Testlab)</option>
                  <option value="manager">Vlootmanager (review & dossiers)</option>
                  <option value="inspector">Inspecteur (scannen & beoordelen)</option>
                  <option value="viewer">Lezer (alleen inzien & rapporten)</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#090A0C] hover:bg-white/5 text-white font-medium text-sm px-4 py-3 min-h-[46px] transition-colors"
              >
                Open lokale werkruimte
                <ArrowRight className="w-4 h-4 text-[#FF6A00]" />
              </button>
            </form>

            <p className="text-[11px] text-[#9198A1] leading-relaxed">
              In de lokale werkruimte worden dossiers, frames en video’s opgeslagen in de lokale
              browser-IndexedDB. Log in met Google voor Firestore cloud-synchronisatie van metadata.
            </p>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9198A1]">
        <span>DEUKER · EU Privacy-by-Design Voertuiginspectie</span>
        <span>Alleen echte metingen · Geen gefabriceerde detecties</span>
      </footer>
    </div>
  );
}
