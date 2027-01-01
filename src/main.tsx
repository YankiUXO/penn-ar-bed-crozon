import React from 'react';
import ReactDOM from 'react-dom/client';
import { LoadingScreen } from './ui/LoadingScreen';
import './index.css';

async function bootstrap(): Promise<void> {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;

  const root = ReactDOM.createRoot(rootEl);

  root.render(
    <React.StrictMode>
      <LoadingScreen
        progress={18}
        phaseLabel="Éveil du Havre de Ker-Ys…"
        subtitle="Penn-ar-Bed V2 · HD-2D · La Veille de Crozon"
      />
    </React.StrictMode>
  );

  const { default: App } = await import('./App');

  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
