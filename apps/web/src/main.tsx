import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/base.css';
import './styles/layout.css';
import './styles/case.css';
import './styles/graph.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Load both fonts now so no font request reaches the network after the app is ready.
void document.fonts.load('14px "Inter Variable"');
void document.fonts.load('600 12px "JetBrains Mono Variable"');

// Offline support (plan §3.2a, D13). sw.js ships with every build. Register only when no worker controls the
// page yet: the browser re-checks a registered sw.js itself, and an offline re-register would log an error.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !navigator.serviceWorker.controller) {
  void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
