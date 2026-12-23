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
          // Preserve V11 async DEM bootstrap invariant:
          // Keep Vite preload-helper, LoadingScreen, and finistereDem strictly isolated in `boot`
          // so `dist/assets/index-*.js` NEVER statically imports gameStore / worldColliders before
          // `await loadFinistereWorldData()` completes.
          if (
            id.includes('preload-helper') ||
            id.includes('/src/config/finistereDem') ||
            id.includes('/src/ui/LoadingScreen')
          ) {
            return 'boot';
          }
          if (id.includes('node_modules')) {
            if (id.includes('/three/')) return 'vendor-three';
            if (id.includes('@react-three/fiber') || id.includes('@react-three/drei')) {
              return 'vendor-r3f';
            }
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
          if (id.includes('/src/ui/')) return 'game-ui';
          if (
            id.includes('/src/engine/battle/') ||
            id.includes('/src/scene/BattleVfxStage') ||
            id.includes('/src/scene/WraithEntities')
          ) {
            return 'game-battle';
          }
          if (
            id.includes('/src/scene/CrozonCountryside') ||
            id.includes('/src/scene/CrozonCove') ||
            id.includes('/src/scene/CrozonFloraAndRocks') ||
            id.includes('/src/scene/Finistere') ||
            id.includes('/src/scene/BretonWildlife')
          ) {
            return 'game-world';
          }
          if (
            id.includes('/src/scene/characterMeshes') ||
            id.includes('/src/scene/characterTextures') ||
            id.includes('/src/scene/characterLoader') ||
            id.includes('/src/scene/PlayerRig')
          ) {
            return 'game-characters';
          }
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
