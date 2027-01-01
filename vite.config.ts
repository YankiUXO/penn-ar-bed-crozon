import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep Vite preload-helper and LoadingScreen isolated in `boot`
          // so the initial entry bundle paints instantly before App loads.
          if (
            id.includes('preload-helper') ||
            id.includes('/src/ui/LoadingScreen')
          ) {
            return 'boot';
          }
          if (id.includes('node_modules')) {
            if (id.includes('/three/')) return 'vendor-three';
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/zustand/') ||
              id.includes('/lucide-react/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          }
          if (
            id.includes('/src/engine/render/') ||
            id.includes('/src/engine/world/')
          ) {
            return 'game-render';
          }
          if (id.includes('/src/engine/battle/')) return 'game-battle';
          if (id.includes('/src/ui/')) return 'game-ui';
          if (
            id.includes('/src/engine/audio/') ||
            id.includes('/src/ai/') ||
            id.includes('/src/config/') ||
            id.includes('/src/state/')
          ) {
            return 'game-core';
          }
          return undefined;
        },
      },
    },
  },
});
