import React, { useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { getDayPhase } from '../../config/atmosphere';
import { ZONES, getPlateAmbience, type PlateId, type ZoneId } from '../../config/worldContract';
import { runtimeState, useGameStore, type GraphicsQuality } from '../../state/gameStore';
import { soundEngine } from '../audio/soundEngine';
import { assetCache } from '../world/assetCache';
import { Hd2dController } from '../world/hd2dController';
import { loadTiledMap, type ParsedMapData } from '../world/tiledLoader';
import { BdPostPass } from './bdPostPass';
import { Hd2dWorldScene } from './Hd2dWorldScene';
import { Plate25dScene, type ActiveHotspotHover } from './Plate25dScene';

// ============================================================================
// PENN-AR-BED V2 — UNIFIED WEBGL2 VIEWPORT HOST
// One <canvas>, one WebGL2 renderer, one BdPostPass hosting both:
//   - Hd2dWorldScene (oblique HD-2D exploration on foot & at sea)
//   - Plate25dScene  (full-bleed 2.5D BD interiors, vistas, ritual & combat)
// Handles DPR clamping (<= 2), resize, WebGL context-lost recovery,
// 250ms ink-wash scene transitions, zero-alloc rAF, and strict GPU disposal.
// ============================================================================

export interface GameViewportProps {
  onBootProgress?: (pct: number, label: string) => void;
  className?: string;
}

interface PabDebugState {
  ready: boolean;
  mode: string;
  zoneId: string;
  activePlateId: PlateId | null;
  playerX: number;
  playerY: number;
  playerZ: number;
  boatX: number;
  boatZ: number;
  boatHull: number;
  boatBilge: number;
  swellCombo: number;
  veilPressure: number;
  lanternOil: number;
  fps: number;
  vramBytes: number;
  vramCount: number;
  renderedScene: 'world' | 'plate';
  worldTimeHours: number;
  dayPhase: string;
  weatherId: string;
  heroAnimRow: number;
  heroAnimCol: number;
  boatAnimRow: number;
}

declare global {
  interface Window {
    __PAB_DEBUG_READY?: boolean;
    __PAB_DEBUG_STATE?: PabDebugState;
  }
}

const TRANSITION_DURATION_SEC = 0.25;

function getClampedDpr(quality: GraphicsQuality): number {
  const native = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (quality === 'low') return Math.min(1.0, native);
  if (quality === 'medium') return Math.min(1.4, native);
  return Math.min(2.0, native);
}

export const GameViewport: React.FC<GameViewportProps> = ({
  onBootProgress,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef(onBootProgress);
  progressRef.current = onBootProgress;

  const [hoveredHotspot, setHoveredHotspot] = useState<ActiveHotspotHover | null>(null);
  const [hoveredWorldLabel, setHoveredWorldLabel] = useState<{
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let rafId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let worldScene: Hd2dWorldScene | null = null;
    let plateScene: Plate25dScene | null = null;
    let postPass: BdPostPass | null = null;
    let controller: Hd2dController | null = null;

    // Scene & zone transition state (250ms ink-wash wipe)
    let activeView: 'world' | 'plate' = 'world';
    let loadedPlateId: PlateId | null = null;
    const storeZoneAtMount = useGameStore.getState().zoneId;
    let loadedZoneId: ZoneId = ZONES[storeZoneAtMount]?.playable ? storeZoneAtMount : 'crozon_rade';
    let transitionTimer = 0;
    let transitionSwapped = false;
    let pendingTargetView: 'world' | 'plate' = 'world';
    let pendingPlateId: PlateId | null = null;
    let pendingZoneId: ZoneId | null = null;
    let zoneSwapInProgress = false;
    let zoneSwapFailedId: ZoneId | null = null;
    let zoneSwapReady: {
      zoneId: ZoneId;
      map: ParsedMapData;
      worldScene: Hd2dWorldScene;
    } | null = null;

    // Zero-alloc loop state
    let lastTimeMs = performance.now();
    let elapsedSec = 0;
    let fpsAccum = 0;
    let fpsFrames = 0;
    let currentFps = 60;
    let debugSyncAcc = 0;
    let lastHoverId: string | null = null;
    let lastWorldHoverId: string | null = null;
    let contextIsLost = false;
    let currentQuality: GraphicsQuality = useGameStore.getState().graphicsQuality;

    const getCanvasSize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      const w = Math.max(2, Math.floor(rect?.width || window.innerWidth));
      const h = Math.max(2, Math.floor(rect?.height || window.innerHeight));
      return { w, h };
    };

    const handleResize = () => {
      if (!renderer || !worldScene || !plateScene || !postPass) return;
      const { w, h } = getCanvasSize();
      const dpr = getClampedDpr(currentQuality);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      postPass.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
      const aspect = w / h;
      worldScene.camera.aspect = aspect;
      worldScene.camera.updateProjectionMatrix();
      plateScene.setAspect(aspect);
    };

    const pointerToNdc = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const y = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      return { x, y, localX: clientX - rect.left, localY: clientY - rect.top };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!controller || !plateScene || zoneSwapInProgress) return;
      const { x, y, localX, localY } = pointerToNdc(e.clientX, e.clientY);
      if (activeView === 'plate') {
        const hov = plateScene.handlePointerMove(x, y);
        canvas.style.cursor = hov ? 'pointer' : 'default';
        const hid = hov?.id ?? null;
        if (hid !== lastHoverId) {
          lastHoverId = hid;
          setHoveredHotspot(hov ? { ...hov } : null);
        }
        if (lastWorldHoverId !== null) {
          lastWorldHoverId = null;
          setHoveredWorldLabel(null);
        }
      } else {
        const hit = controller.handlePointerMove(x, y);
        canvas.style.cursor = hit ? 'pointer' : 'default';
        const wid = hit?.id ?? null;
        if (wid !== lastWorldHoverId) {
          lastWorldHoverId = wid;
          setHoveredWorldLabel(hit ? { label: hit.label, x: localX, y: localY } : null);
        } else if (hit) {
          setHoveredWorldLabel({ label: hit.label, x: localX, y: localY });
        }
        if (lastHoverId !== null) {
          lastHoverId = null;
          setHoveredHotspot(null);
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !controller || !plateScene || zoneSwapInProgress) return;
      const { x, y } = pointerToNdc(e.clientX, e.clientY);
      if (activeView === 'plate') {
        plateScene.handlePointerClick(x, y);
      } else {
        controller.handlePointerClick(x, y);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextIsLost = true;
      setContextLost(true);
    };

    const onContextRestored = () => {
      contextIsLost = false;
      setContextLost(false);
      handleResize();
    };

    const unsubStore = useGameStore.subscribe((state, prev) => {
      if (state.graphicsQuality !== prev.graphicsQuality) {
        currentQuality = state.graphicsQuality;
        worldScene?.setGraphicsQuality(currentQuality);
        handleResize();
      }
    });

    const startZoneSwap = (
      nextZoneId: ZoneId,
      targetView: 'world' | 'plate',
      targetPlateId: PlateId | null
    ) => {
      const zoneDef = ZONES[nextZoneId];
      if (!zoneDef) return;
      zoneSwapInProgress = true;
      pendingZoneId = nextZoneId;
      pendingTargetView = targetView;
      pendingPlateId = targetPlateId;
      transitionTimer = TRANSITION_DURATION_SEC;
      transitionSwapped = false;
      setHoveredWorldLabel(null);
      lastWorldHoverId = null;
      setHoveredHotspot(null);
      lastHoverId = null;
      canvas.style.cursor = 'default';

      assetCache.cancelPrefetch();
      if (targetPlateId && plateScene) {
        void plateScene.loadPlate(targetPlateId);
      }

      void (async () => {
        try {
          const nextMap = await loadTiledMap(
            nextZoneId,
            zoneDef.mapFile,
            'biomes/crozon_coast/tiles_meta.json'
          );
          if (cancelled) {
            nextMap.dispose();
            return;
          }
          const nextWorld = await Hd2dWorldScene.create(nextMap, currentQuality);
          if (cancelled) {
            nextWorld.dispose();
            return;
          }
          const { w: cw, h: ch } = getCanvasSize();
          nextWorld.camera.aspect = cw / ch;
          nextWorld.camera.updateProjectionMatrix();
          zoneSwapReady = { zoneId: nextZoneId, map: nextMap, worldScene: nextWorld };
        } catch (err) {
          console.error(`[GameViewport] Failed to switch to zone ${nextZoneId}:`, err);
          zoneSwapFailedId = nextZoneId;
          zoneSwapInProgress = false;
          pendingZoneId = null;
          transitionSwapped = true;
        }
      })();
    };

    const boot = async () => {
      try {
        progressRef.current?.(12, 'Initialisation du moteur WebGL2…');
        assetCache.resetForRemount();

        const THREE_MOD = await import('three');
        if (cancelled) return;

        const { w, h } = getCanvasSize();
        const dpr = getClampedDpr(currentQuality);

        renderer = new THREE_MOD.WebGLRenderer({
          canvas,
          antialias: false,
          powerPreference: 'high-performance',
          alpha: false,
          stencil: false,
        });
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        renderer.autoClear = true;
        // Linear output & NoToneMapping: BdPostPass runs ACES + sRGB exactly once
        renderer.toneMapping = THREE_MOD.NoToneMapping;
        renderer.outputColorSpace = THREE_MOD.LinearSRGBColorSpace;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE_MOD.PCFSoftShadowMap;

        canvas.addEventListener('pointermove', onPointerMove, { passive: true });
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('webglcontextlost', onContextLost, false);
        canvas.addEventListener('webglcontextrestored', onContextRestored, false);
        window.addEventListener('resize', handleResize);

        const initialZoneDef = ZONES[loadedZoneId] ?? ZONES.crozon_rade;
        progressRef.current?.(28, `Lecture de la carte de ${initialZoneDef.title}…`);
        const map = await loadTiledMap(
          loadedZoneId,
          initialZoneDef.mapFile,
          'biomes/crozon_coast/tiles_meta.json'
        );
        if (cancelled) {
          map.dispose();
          return;
        }

        progressRef.current?.(58, 'Assemblage des falaises et grèves…');
        worldScene = await Hd2dWorldScene.create(map, currentQuality);
        if (cancelled) {
          worldScene.dispose();
          return;
        }
        worldScene.camera.aspect = w / h;
        worldScene.camera.updateProjectionMatrix();

        progressRef.current?.(82, 'Préparation des planches 2.5D…');
        plateScene = new Plate25dScene();
        plateScene.setAspect(w / h);
        postPass = new BdPostPass(renderer, Math.floor(w * dpr), Math.floor(h * dpr));
        controller = new Hd2dController(map, worldScene);

        // Kick off strictly zone-aware idle prefetch
        assetCache.prefetchZoneAssets(loadedZoneId);

        // Read-only QA telemetry handle (zero debug buttons!)
        window.__PAB_DEBUG_READY = true;
        window.__PAB_DEBUG_STATE = {
          ready: true,
          mode: useGameStore.getState().mode,
          zoneId: loadedZoneId,
          activePlateId: useGameStore.getState().activePlateId,
          playerX: runtimeState.player.x,
          playerY: runtimeState.player.y,
          playerZ: runtimeState.player.z,
          boatX: runtimeState.boat.x,
          boatZ: runtimeState.boat.z,
          boatHull: useGameStore.getState().boatHull,
          boatBilge: useGameStore.getState().boatBilge,
          swellCombo: useGameStore.getState().swellCombo,
          veilPressure: useGameStore.getState().veilPressure,
          lanternOil: useGameStore.getState().lanternOil,
          fps: 60,
          vramBytes: assetCache.getStats().bytes,
          vramCount: assetCache.getStats().count,
          renderedScene: 'world',
          worldTimeHours: runtimeState.atmosphere.worldTimeHours,
          dayPhase: getDayPhase(runtimeState.atmosphere.worldTimeHours),
          weatherId: runtimeState.atmosphere.weatherId,
          heroAnimRow: 1,
          heroAnimCol: 0,
          boatAnimRow: 0,
        };

        progressRef.current?.(100, 'Prêt.');
        lastTimeMs = performance.now();

        const tick = (nowMs: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(tick);
          if (contextIsLost || !renderer || !worldScene || !plateScene || !postPass || !controller) {
            return;
          }

          const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
          lastTimeMs = nowMs;
          elapsedSec += dt;

          fpsAccum += dt;
          fpsFrames += 1;
          if (fpsAccum >= 0.5) {
            currentFps = Math.round(fpsFrames / fpsAccum);
            fpsAccum = 0;
            fpsFrames = 0;
          }

          const store = useGameStore.getState();
          const wantZoneId: ZoneId = ZONES[store.zoneId]?.playable ? store.zoneId : 'crozon_rade';
          if (wantZoneId === loadedZoneId) {
            zoneSwapFailedId = null;
          }

          const wantPlate = store.mode === 'SCENE_25D' || store.mode === 'BATTLE_25D';
          const wantView: 'world' | 'plate' = wantPlate ? 'plate' : 'world';
          const wantPlateId: PlateId | null = wantPlate
            ? store.mode === 'BATTLE_25D'
              ? store.battle.plateId
              : store.activePlateId ?? 'yann_tavern'
            : null;

          // Initiate 250ms ink-wash transition for zone swap first, then view/plate swaps
          if (
            !zoneSwapInProgress &&
            wantZoneId !== loadedZoneId &&
            zoneSwapFailedId !== wantZoneId
          ) {
            startZoneSwap(wantZoneId, wantView, wantPlateId);
          } else if (
            !zoneSwapInProgress &&
            transitionTimer <= 0 &&
            (wantView !== activeView || (wantView === 'plate' && wantPlateId !== loadedPlateId))
          ) {
            pendingTargetView = wantView;
            pendingPlateId = wantPlateId;
            transitionTimer = TRANSITION_DURATION_SEC;
            transitionSwapped = false;
            if (wantPlateId) {
              void plateScene.loadPlate(wantPlateId);
            }
          }

          let transitionMask = 0;
          if (transitionTimer > 0) {
            transitionTimer = Math.max(0, transitionTimer - dt);
            let prog = 1.0 - transitionTimer / TRANSITION_DURATION_SEC; // 0 -> 1

            // At peak wipe during a zone swap, hold opaque until the new map & scene are built
            if (pendingZoneId !== null && !transitionSwapped && prog >= 0.5) {
              if (zoneSwapReady && zoneSwapReady.zoneId === pendingZoneId) {
                transitionSwapped = true;
                const ready = zoneSwapReady;
                zoneSwapReady = null;

                // Cleanly dispose previous controller, scene, and map (worldScene.dispose disposes its map)
                controller.dispose();
                worldScene.dispose();

                worldScene = ready.worldScene;
                controller = new Hd2dController(ready.map, worldScene);
                loadedZoneId = ready.zoneId;
                pendingZoneId = null;
                zoneSwapInProgress = false;

                activeView = pendingTargetView;
                if (activeView === 'plate' && pendingPlateId) {
                  loadedPlateId = pendingPlateId;
                  void plateScene.loadPlate(pendingPlateId);
                  soundEngine.setAmbienceMix(getPlateAmbience(pendingPlateId));
                } else {
                  loadedPlateId = null;
                }

                setHoveredWorldLabel(null);
                lastWorldHoverId = null;
                setHoveredHotspot(null);
                lastHoverId = null;
                canvas.style.cursor = 'default';

                // Kick off zone-aware prefetch for the newly mounted zone
                assetCache.prefetchZoneAssets(loadedZoneId);
              } else {
                // Hold peak wipe cleanly until async map + scene finish
                transitionTimer = TRANSITION_DURATION_SEC * 0.5;
                prog = 0.5;
              }
            } else if (pendingZoneId === null && !transitionSwapped && prog >= 0.5) {
              transitionSwapped = true;
              activeView = pendingTargetView;
              if (activeView === 'plate' && pendingPlateId) {
                loadedPlateId = pendingPlateId;
                void plateScene.loadPlate(pendingPlateId);
                soundEngine.setAmbienceMix(getPlateAmbience(pendingPlateId));
                setHoveredWorldLabel(null);
                lastWorldHoverId = null;
              } else {
                loadedPlateId = null;
                setHoveredHotspot(null);
                lastHoverId = null;
              }
            }

            // Triangle peak 0 -> 1 -> 0 across 250ms
            transitionMask = prog < 0.5 ? prog * 2.0 : (1.0 - prog) * 2.0;
          }

          // Freeze old world controller while waiting at peak wipe for new zone swap
          const freezeOldWorld = pendingZoneId !== null && !transitionSwapped;
          if (!freezeOldWorld) {
            if (activeView === 'world') {
              controller.update(dt, elapsedSec);
              worldScene.update(dt, elapsedSec, controller.getActivePromptTargetId());
            } else {
              plateScene.update(dt, elapsedSec);
            }
          }

          const bloomStrength =
            currentQuality === 'low' ? 0.0 : currentQuality === 'medium' ? 0.24 : 0.34;
          const dofStrength =
            activeView === 'world' && (currentQuality === 'medium' || currentQuality === 'high')
              ? 0.11
              : 0;
          const impactFlash =
            activeView === 'plate' && runtimeState.battle.impactFrameTimer > 0
              ? Math.min(1, runtimeState.battle.impactFrameTimer / 0.09)
              : 0;
          if (activeView === 'world') {
            worldScene.syncEnvironment(renderer, elapsedSec);
          }
          const atmo = worldScene.getLastAtmosphereSample();
          const dayTint: [number, number, number] =
            activeView === 'world' ? atmo.plateTintRgb : [1.0, 1.0, 1.0];

          postPass.render(
            renderer,
            activeView === 'plate' ? plateScene.scene : worldScene.scene,
            activeView === 'plate' ? plateScene.camera : worldScene.camera,
            {
              veilPressure: store.veilPressure,
              plateTransition: transitionMask,
              impactFlash,
              bloomStrength,
              dofStrength,
              exposure: activeView === 'world' ? atmo.exposure : 1.08,
              dayTint,
              timeSec: elapsedSec,
            }
          );

          debugSyncAcc += dt;
          if (debugSyncAcc >= 0.2 && window.__PAB_DEBUG_STATE) {
            debugSyncAcc = 0;
            const stats = assetCache.getStats();
            const telem = worldScene.getTelemetry();
            const rtAtmo = runtimeState.atmosphere;
            const d = window.__PAB_DEBUG_STATE;
            d.mode = store.mode;
            d.zoneId = loadedZoneId;
            d.activePlateId = store.activePlateId;
            d.playerX = Math.round(runtimeState.player.x * 100) / 100;
            d.playerY = Math.round(runtimeState.player.y * 100) / 100;
            d.playerZ = Math.round(runtimeState.player.z * 100) / 100;
            d.boatX = Math.round(runtimeState.boat.x * 100) / 100;
            d.boatZ = Math.round(runtimeState.boat.z * 100) / 100;
            d.boatHull = store.boatHull;
            d.boatBilge = Math.round(store.boatBilge);
            d.swellCombo = store.swellCombo;
            d.veilPressure = Math.round(store.veilPressure);
            d.lanternOil = Math.round(store.lanternOil);
            d.fps = currentFps;
            d.vramBytes = stats.bytes;
            d.vramCount = stats.count;
            d.renderedScene = activeView;
            d.worldTimeHours = Math.round(rtAtmo.worldTimeHours * 100) / 100;
            d.dayPhase = getDayPhase(rtAtmo.worldTimeHours);
            d.weatherId =
              rtAtmo.weatherOverride !== 'auto'
                ? rtAtmo.weatherOverride
                : rtAtmo.weatherBlend >= 0.5
                  ? rtAtmo.targetWeatherId
                  : rtAtmo.weatherId;
            d.heroAnimRow = telem.heroAnimRow;
            d.heroAnimCol = telem.heroAnimCol;
            d.boatAnimRow = telem.boatAnimRow;
          }
        };

        rafId = requestAnimationFrame(tick);
      } catch (err) {
        console.error('[GameViewport] Boot error:', err);
        progressRef.current?.(100, 'Erreur graphique');
      }
    };

    void boot();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      unsubStore();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', handleResize);
      assetCache.cancelPrefetch();
      if (zoneSwapReady) {
        zoneSwapReady.worldScene.dispose();
        zoneSwapReady = null;
      }
      controller?.dispose();
      worldScene?.dispose();
      plateScene?.dispose();
      postPass?.dispose();
      renderer?.dispose();
      if (window.__PAB_DEBUG_READY !== undefined) {
        window.__PAB_DEBUG_READY = false;
      }
    };
  }, []);

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden bg-[#0c1216] select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none outline-none"
        tabIndex={0}
      />

      {hoveredHotspot && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded border border-amber-400/75 bg-[#0e151a]/90 px-3 py-1 text-xs font-medium tracking-wide text-amber-100 shadow-lg"
          style={{
            left: `${hoveredHotspot.normX * 100}%`,
            top: `${Math.max(8, hoveredHotspot.normY * 100 - 4)}%`,
          }}
        >
          {hoveredHotspot.label}
        </div>
      )}

      {hoveredWorldLabel && !hoveredHotspot && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded border border-teal-300/75 bg-[#0e151a]/90 px-2.5 py-1 text-xs font-medium tracking-wide text-teal-100 shadow-lg"
          style={{
            left: hoveredWorldLabel.x,
            top: Math.max(24, hoveredWorldLabel.y - 16),
          }}
        >
          {hoveredWorldLabel.label}
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0c1216]/90 text-sm text-slate-200">
          Contexte WebGL interrompu — restauration en cours…
        </div>
      )}
    </div>
  );
};

export default GameViewport;
