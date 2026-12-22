import React from 'react';
import ReactDOM from 'react-dom/client';
import { loadFinistereWorldData } from './config/finistereDem';
import './index.css';

async function bootstrap(): Promise<void> {
  try {
    await loadFinistereWorldData();
  } catch (err) {
    console.error('[Penn Ar Bed] Failed to load Finistère DEM world data, continuing with core fallback:', err);
  }

  const { default: App } = await import('./App');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
