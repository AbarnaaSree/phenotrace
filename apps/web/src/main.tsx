import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/base.css';
import './styles/layout.css';
import './styles/case.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Load both fonts now so no font request reaches the network after the app is ready.
void document.fonts.load('14px "Inter Variable"');
void document.fonts.load('600 12px "JetBrains Mono Variable"');

// Offline support: the Engine owner ships sw.js. Register only when it is actually served,
// so a missing file never logs a console error.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const url = './sw.js';
  void fetch(url, { method: 'HEAD' })
    .then((r) => {
      if (r.ok && (r.headers.get('content-type') ?? '').includes('javascript')) {
        return navigator.serviceWorker.register(url);
      }
      return undefined;
    })
    .catch(() => undefined);
}
