import { ErrorBoundary } from '@/components/ErrorBoundary';
import { DeukerProvider } from '@/components/DeukerProvider';
import { DeukerApp } from '@/components/DeukerApp';

export default function HomePage() {
  return (
    <ErrorBoundary>
      <DeukerProvider>
        <DeukerApp />
      </DeukerProvider>
    </ErrorBoundary>
  );
}
