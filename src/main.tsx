import { createRoot } from 'react-dom/client';
import { installDomTranslateGuard } from './utils/domTranslateGuard';
import { installSelfHealGuard } from './utils/selfHealGuard';
import App from './App.tsx';
import './index.css';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { installApiFallbackTransport } from './utils/staticApiFallback';
import { startSilentDualBrainSync } from './utils/dualBrainClientSync';
import {
  applyHolidayThemeToDocument,
  readStoredHolidayPreference,
  resolveScheduledHolidayForDate,
} from './utils/festiveTheme';

installDomTranslateGuard();
installSelfHealGuard();

const initialHolidayResolution = resolveScheduledHolidayForDate(
  new Date(),
  readStoredHolidayPreference()
);
applyHolidayThemeToDocument(initialHolidayResolution.effectiveTheme);
installApiFallbackTransport();
startSilentDualBrainSync();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
