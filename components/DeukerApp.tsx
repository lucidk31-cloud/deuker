'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Car,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  ScanLine,
  Settings,
  WifiOff,
} from 'lucide-react';
import { DeukerLogo } from '@/components/DeukerLogo';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { ScreenId, useDeuker } from '@/components/DeukerProvider';
import { LoginScreen } from '@/components/screens/LoginScreen';
import { DashboardScreen } from '@/components/screens/DashboardScreen';
import { PlateScannerScreen } from '@/components/screens/PlateScannerScreen';
import { InspectionSelectScreen } from '@/components/screens/InspectionSelectScreen';
import { LiveScannerScreen } from '@/components/screens/LiveScannerScreen';
import { AnalyzeScreen } from '@/components/screens/AnalyzeScreen';
import { ResultsScreen } from '@/components/screens/ResultsScreen';
import { DamageDetailScreen } from '@/components/screens/DamageDetailScreen';
import { VehicleDossierScreen } from '@/components/screens/VehicleDossierScreen';
import { AdminScreen } from '@/components/screens/AdminScreen';
import { TestLabScreen } from '@/components/screens/TestLabScreen';

const NAV_ITEMS: Array<{ id: ScreenId; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'plate-scanner', label: 'Nieuwe scan', shortLabel: 'Scan', icon: ScanLine },
  { id: 'vehicles', label: 'Voertuigdossiers', shortLabel: 'Vloot', icon: Car },
  { id: 'results', label: 'Resultaten', shortLabel: 'Rapport', icon: ClipboardList },
  { id: 'testlab', label: 'Testlab', shortLabel: 'Testlab', icon: FlaskConical },
  { id: 'admin', label: 'Beheer & Debug', shortLabel: 'Beheer', icon: Settings },
];

export function DeukerApp() {
  const { screen, navigate, session, authReady, logout, toastMessage } = useDeuker();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090A0C] text-white flex items-center justify-center">
        <DeukerLogo showWordmark />
      </div>
    );
  }

  if (!session || screen === 'login') {
    return <LoginScreen />;
  }

  const renderScreen = () => {
    switch (screen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'plate-scanner':
        return <PlateScannerScreen />;
      case 'inspection-select':
        return <InspectionSelectScreen />;
      case 'live-scanner':
        return <LiveScannerScreen />;
      case 'analyze':
        return <AnalyzeScreen />;
      case 'results':
        return <ResultsScreen />;
      case 'damage-detail':
        return <DamageDetailScreen />;
      case 'vehicles':
        return <VehicleDossierScreen />;
      case 'admin':
        return <AdminScreen />;
      case 'testlab':
        return <TestLabScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  // Bottom 5 tabs for iPhone 16 ergonomics (<= 56px height)
  const mobileTabs = NAV_ITEMS.slice(0, 5);

  return (
    <div className="min-h-screen bg-[#090A0C] text-white flex">
      {/* Desktop Left Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/10 bg-[#0E1013]">
        <div className="h-16 px-5 flex items-center border-b border-white/10">
          <DeukerLogo showWordmark />
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active =
              screen === item.id ||
              (item.id === 'plate-scanner' &&
                (screen === 'inspection-select' || screen === 'live-scanner' || screen === 'analyze')) ||
              (item.id === 'results' && screen === 'damage-detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#FF6A00] text-white'
                    : 'text-[#9198A1] hover:text-white hover:bg-white/5'
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{session.displayName}</div>
            <div className="text-[11px] text-[#9198A1] truncate">
              {session.role} · {session.mode === 'firebase' ? 'Cloud Sync' : 'Lokaal'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#141619] hover:bg-white/5 px-3 py-2 text-xs text-[#9198A1] hover:text-white"
          >
            <LogOut className="w-3.5 h-3.5" />
            Uitloggen
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Top Header (<= 52px on mobile) */}
        <header className="sticky top-0 z-30 h-13 sm:h-16 border-b border-white/10 bg-[#090A0C]/95 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 lg:hidden">
            <DeukerLogo showWordmark={false} />
            <span className="font-display font-bold tracking-tight text-sm text-white">DEUKER</span>
          </div>

          <div className="hidden lg:block text-xs font-mono text-[#9198A1]">
            DEUKER Inspectieplatform · {session.organizationId}
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="lg:hidden p-2 rounded-lg border border-white/10 text-[#9198A1] hover:text-white min-w-[40px] min-h-[40px] flex items-center justify-center"
              aria-label="Beheer en instellingen"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {isOffline && (
          <div className="bg-[#F59E0B]/15 border-b border-[#F59E0B]/40 px-4 py-2 text-xs text-[#FDE68A] flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            Offline modus actief — opnames en dossiers worden lokaal in IndexedDB opgeslagen.
          </div>
        )}

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-24 lg:pb-10">
          <AnimatePresence mode="wait">
            <motion.div
              key={screen}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              {renderScreen()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile iPhone 16 Bottom Tab Navigation (5 tabs, >=44px targets, <=56px bar height) */}
      <nav
        aria-label="Mobiele navigatie"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t border-white/10 bg-[#0E1013] grid grid-cols-5 px-1"
      >
        {mobileTabs.map((item) => {
          const active =
            screen === item.id ||
            (item.id === 'plate-scanner' &&
              (screen === 'inspection-select' || screen === 'live-scanner' || screen === 'analyze')) ||
            (item.id === 'results' && screen === 'damage-detail');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-h-[44px] ${
                active ? 'text-[#FF6A00]' : 'text-[#9198A1]'
              }`}
            >
              <item.icon className="w-4 h-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Non-blocking Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-5 right-4 z-50 max-w-sm rounded-lg border border-[#FF6A00]/50 bg-[#141619] px-4 py-3 text-xs text-white shadow-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
