import React from 'react';
import ReactDOM from 'react-dom/client';
import { loadFinistereWorldData } from './config/finistereDem';
import { LoadingScreen } from './ui/LoadingScreen';
import './index.css';

async function bootstrap(): Promise<void> {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;

  const root = ReactDOM.createRoot(rootEl);

  const renderBootScreen = (progress: number, phaseLabel: string, subtitle?: string) => {
    root.render(
      <React.StrictMode>
        <LoadingScreen progress={progress} phaseLabel={phaseLabel} subtitle={subtitle} />
      </React.StrictMode>
    );
  };

  renderBootScreen(
    14,
    'Relèvement des falaises du Finistère…',
    'Lecture du modèle altimétrique et des masques côtiers'
  );

  try {
    await loadFinistereWorldData();
  } catch (err) {
    console.error(
      '[Penn Ar Bed] Failed to load Finistère DEM world data, continuing with core fallback:',
      err
    );
  }

  renderBootScreen(
    45,
    'Éveil du moteur de Crozon…',
    'Préparation de la mer d’Iroise et de la lande de Ker-Ys'
  );

  // Non-negotiable V11 invariant: dynamic import('./App') strictly AFTER loadFinistereWorldData()
  const { default: App } = await import('./App');

  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
