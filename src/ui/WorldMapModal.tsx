import React, { useEffect, useRef, useState } from 'react';
import {
  Anchor,
  Award,
  Bell,
  Check,
  Compass,
  Gem,
  Lock,
  MapPin,
  Mountain,
  Pin,
  ScrollText,
  Signpost,
  Sparkles,
  Swords,
  Waves,
  X,
} from 'lucide-react';
import { BOUNTY_LIST, countFinistereSeals } from '../config/bounties';
import {
  FAST_TRAVEL_POINTS,
  FastTravelPoint,
  getTerrainHeight,
  getWorldRegion,
  LORE_STELES,
  WAYSIDE_SITES,
  WaysideSiteDef,
  WORLD_LANDMARKS,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WORLD_REGIONS,
  WORLD_SIZE_X,
  WORLD_SIZE_Z,
  WorldRegionId,
} from '../config/crozonWorld';
import { RELIC_LIST } from '../config/relics';
import {
  HIDDEN_COVES,
  SEA_GUARDIAN_BUOY,
  SEA_SALVAGE_NODES,
  type HiddenCoveDef,
  type SeaSalvageNodeDef,
} from '../config/seaEvents';
import { WORLD_SECRETS } from '../config/worldSecrets';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { runtimeState, useGameStore } from '../state/gameStore';

const FOG_CANVAS_SIZE = 512;

interface RegionChartMeta {
  anchorX: number;
  anchorZ: number;
  labelX: number;
  labelZ: number;
  fogRadius: number;
  shortLabel: string;
  showLeader?: boolean;
}

const REGION_CHART_META: Record<WorldRegionId, RegionChartMeta> = {
  open_sea: {
    anchorX: WORLD_LANDMARKS.openSeaGate.x,
    anchorZ: -58,
    labelX: -12,
    labelZ: -218,
    fogRadius: 195,
    shortLabel: 'Passe du Large',
    showLeader: true,
  },
  cove: {
    anchorX: 0,
    anchorZ: 6,
    labelX: 112,
    labelZ: -96,
    fogRadius: 145,
    shortLabel: 'Crique de Crozon',
    showLeader: true,
  },
  barrow: {
    anchorX: WORLD_LANDMARKS.barrowTumulus.x,
    anchorZ: WORLD_LANDMARKS.barrowTumulus.z,
    labelX: -126,
    labelZ: 24,
    fogRadius: 115,
    shortLabel: 'Tumulus des Landes',
    showLeader: true,
  },
  creek: {
    anchorX: WORLD_LANDMARKS.creekBridge.x,
    anchorZ: WORLD_LANDMARKS.creekBridge.z,
    labelX: 112,
    labelZ: 56,
    fogRadius: 110,
    shortLabel: 'Ruisseau de Ker-Ys',
    showLeader: true,
  },
  hamlet: {
    anchorX: WORLD_LANDMARKS.playerSpawn.x,
    anchorZ: WORLD_LANDMARKS.playerSpawn.z,
    labelX: -62,
    labelZ: 186,
    fogRadius: 130,
    shortLabel: 'Hameau de Ker-Ys',
    showLeader: true,
  },
  pen_hir: {
    anchorX: WORLD_LANDMARKS.penHirOverlook.x,
    anchorZ: WORLD_LANDMARKS.penHirOverlook.z,
    labelX: -348,
    labelZ: 146,
    fogRadius: 215,
    shortLabel: 'Pen-Hir',
  },
  brasparts: {
    anchorX: WORLD_LANDMARKS.braspartsChapel.x,
    anchorZ: WORLD_LANDMARKS.braspartsChapel.z,
    labelX: 256,
    labelZ: 188,
    fogRadius: 195,
    shortLabel: 'Mont Saint-Michel de Brasparts',
  },
  yeun_elez: {
    anchorX: WORLD_LANDMARKS.yeunIslet.x,
    anchorZ: WORLD_LANDMARKS.yeunIslet.z,
    labelX: 268,
    labelZ: 620,
    fogRadius: 235,
    shortLabel: 'Yeun Elez',
  },
  roch_ruz: {
    anchorX: WORLD_LANDMARKS.rochRuzSummit.x,
    anchorZ: WORLD_LANDMARKS.rochRuzSummit.z,
    labelX: 545,
    labelZ: 590,
    fogRadius: 205,
    shortLabel: "Roc'h Ruz",
  },
};

const REGION_IDS = Object.keys(WORLD_REGIONS) as WorldRegionId[];

const DISCOVERY_HINTS: Record<FastTravelPoint['kind'], string> = {
  calvaire: 'Approchez-vous du calvaire pour ranimer sa lanterne',
  pier: 'Accostez au ponton en barque ou approchez-vous à pied',
  overlook: 'Atteignez le belvédère au nord du Tumulus des Landes',
  signpost: 'Visitez le carrefour du hameau pour activer ce repère',
};

function worldToNorm(wx: number, wz: number): [number, number] {
  return [(wx - WORLD_MIN_X) / WORLD_SIZE_X, (wz - WORLD_MIN_Z) / WORLD_SIZE_Z];
}

function worldToFogPx(wx: number, wz: number): [number, number] {
  const [nx, nz] = worldToNorm(wx, wz);
  return [nx * FOG_CANVAS_SIZE, nz * FOG_CANVAS_SIZE];
}

function punchFogHole(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wz: number,
  radiusMeters: number
): void {
  const [cx, cy] = worldToFogPx(wx, wz);
  const outerR = (radiusMeters / WORLD_SIZE_X) * FOG_CANVAS_SIZE;
  const innerR = outerR * 0.42;
  const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
  grad.addColorStop(0.62, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fill();
}

function FastTravelIcon({
  kind,
  discovered,
}: {
  kind: FastTravelPoint['kind'];
  discovered: boolean;
}) {
  if (kind === 'calvaire') {
    return (
      <span
        className={`block w-3 h-3 rotate-45 border-[1.5px] transition-transform ${
          discovered
            ? 'bg-[#c89b4b] border-[#f0d8a0] shadow-[0_0_8px_rgba(200,155,75,0.8)]'
            : 'bg-[#2a3134] border-[#667074]'
        }`}
      />
    );
  }

  if (kind === 'pier') {
    return (
      <span
        className={`w-[18px] h-[18px] rounded-full border-[1.5px] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
          discovered
            ? 'bg-[#17140f] border-[#c89b4b] text-[#e6c47c]'
            : 'bg-[#101417] border-[#525b5f] text-[#7a8488]'
        }`}
      >
        <Anchor className="w-2.5 h-2.5" />
      </span>
    );
  }

  return (
    <span
      className={`w-[17px] h-[17px] rounded-[2px] border-[1.5px] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
        discovered
          ? 'bg-[#1f1710] border-[#b88642] text-[#e0b876]'
          : 'bg-[#101417] border-[#525b5f] text-[#7a8488]'
      }`}
    >
      {kind === 'overlook' ? (
        <Mountain className="w-2.5 h-2.5" />
      ) : (
        <Signpost className="w-2.5 h-2.5" />
      )}
    </span>
  );
}

export const WorldMapModal: React.FC = () => {
  const worldMapOpen = useGameStore((s) => s.worldMapOpen);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const discoveredRegions = useGameStore((s) => s.discoveredRegions);
  const discoveredFastTravel = useGameStore((s) => s.discoveredFastTravel);
  const fastTravelTo = useGameStore((s) => s.fastTravelTo);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const barrowCleared = useGameStore((s) => s.barrowCleared);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const acceptedBounties = useGameStore((s) => s.acceptedBounties);
  const hermitMet = useGameStore((s) => s.hermitMet);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const rank = useGameStore((s) => s.rank);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const claimedSeaSalvageIds = useGameStore((s) => s.claimedSeaSalvageIds);
  const discoveredCoveIds = useGameStore((s) => s.discoveredCoveIds);
  const seaGuardianCleared = useGameStore((s) => s.seaGuardianCleared);
  const unlockedSecretIds = useGameStore((s) => s.unlockedSecretIds);

  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerMarkerRef = useRef<HTMLDivElement | null>(null);
  const boatMarkerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredPoint, setHoveredPoint] = useState<FastTravelPoint | null>(null);
  const [hoveredWayside, setHoveredWayside] = useState<WaysideSiteDef | null>(null);
  const [hoveredSalvage, setHoveredSalvage] = useState<SeaSalvageNodeDef | null>(null);
  const [hoveredCove, setHoveredCove] = useState<HiddenCoveDef | null>(null);
  const [hoveredGuardian, setHoveredGuardian] = useState(false);
  const [mapLoadError, setMapLoadError] = useState(false);
  const { glyph } = useInputPrompts();

  // Clear stale hover card when closing the modal
  useEffect(() => {
    if (!worldMapOpen) {
      setHoveredPoint(null);
      setHoveredWayside(null);
      setHoveredSalvage(null);
      setHoveredCove(null);
      setHoveredGuardian(false);
    }
  }, [worldMapOpen]);

  // Live discovery fog canvas + player/boat marker tracking (~8 Hz, zero React re-renders)
  useEffect(() => {
    if (!worldMapOpen) return;

    const updateLiveLayer = () => {
      const state = useGameStore.getState();
      const actorX = state.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const actorZ = state.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
      const actorYaw = state.mode === 'BOAT' ? runtimeState.boat.yaw : runtimeState.player.yaw;

      // Update live player chevron DOM transform directly
      const playerEl = playerMarkerRef.current;
      if (playerEl) {
        const [px, pz] = worldToNorm(actorX, actorZ);
        playerEl.style.left = `${px * 100}%`;
        playerEl.style.top = `${pz * 100}%`;
        // Forward vector in world is (-sin(yaw), -cos(yaw)); CSS rotate(-yaw) maps upward arrow to forward
        playerEl.style.transform = `translate(-50%, -50%) rotate(${-actorYaw}rad)`;
      }

      // Update live moored boat marker when on foot
      const boatEl = boatMarkerRef.current;
      if (boatEl) {
        if (state.mode === 'BOAT') {
          boatEl.style.display = 'none';
        } else {
          const [bx, bz] = worldToNorm(runtimeState.boat.x, runtimeState.boat.z);
          boatEl.style.display = 'flex';
          boatEl.style.left = `${bx * 100}%`;
          boatEl.style.top = `${bz * 100}%`;
          boatEl.style.transform = `translate(-50%, -50%) rotate(${-runtimeState.boat.yaw}rad)`;
        }
      }

      // Repaint soft aged-vellum / charcoal discovery fog canvas
      const canvas = fogCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, FOG_CANVAS_SIZE, FOG_CANVAS_SIZE);

      // Soft charcoal-parchment shroud leaving faint bathymetry & uncharted mystery
      ctx.fillStyle = 'rgba(13, 15, 16, 0.72)';
      ctx.fillRect(0, 0, FOG_CANVAS_SIZE, FOG_CANVAS_SIZE);

      // Subtle warm aged-vellum mist wash so unexplored reaches feel cartographic, not flat black
      const mistGrad = ctx.createRadialGradient(
        FOG_CANVAS_SIZE * 0.48,
        FOG_CANVAS_SIZE * 0.42,
        FOG_CANVAS_SIZE * 0.08,
        FOG_CANVAS_SIZE * 0.5,
        FOG_CANVAS_SIZE * 0.5,
        FOG_CANVAS_SIZE * 0.68
      );
      mistGrad.addColorStop(0, 'rgba(66, 58, 44, 0.10)');
      mistGrad.addColorStop(1, 'rgba(20, 18, 15, 0.24)');
      ctx.fillStyle = mistGrad;
      ctx.fillRect(0, 0, FOG_CANVAS_SIZE, FOG_CANVAS_SIZE);

      // Punch soft radial holes for discovered regions, fast-travel points, coves, player, and boat
      ctx.globalCompositeOperation = 'destination-out';

      for (let i = 0; i < state.discoveredRegions.length; i++) {
        const meta = REGION_CHART_META[state.discoveredRegions[i]];
        if (!meta) continue;
        punchFogHole(ctx, meta.anchorX, meta.anchorZ, meta.fogRadius);
      }

      for (let i = 0; i < FAST_TRAVEL_POINTS.length; i++) {
        const pt = FAST_TRAVEL_POINTS[i];
        if (!state.discoveredFastTravel.includes(pt.id)) continue;
        punchFogHole(ctx, pt.x, pt.z, 118);
      }

      for (let i = 0; i < HIDDEN_COVES.length; i++) {
        const cove = HIDDEN_COVES[i];
        if (!state.discoveredCoveIds.includes(cove.id)) continue;
        punchFogHole(ctx, cove.x, cove.z, 96);
      }

      for (let i = 0; i < SEA_SALVAGE_NODES.length; i++) {
        const node = SEA_SALVAGE_NODES[i];
        if (!state.claimedSeaSalvageIds.includes(node.id)) continue;
        punchFogHole(ctx, node.x, node.z, 68);
      }

      if (state.seaGuardianCleared) {
        punchFogHole(ctx, SEA_GUARDIAN_BUOY.x, SEA_GUARDIAN_BUOY.z, 115);
      }

      punchFogHole(ctx, actorX, actorZ, 138);
      punchFogHole(ctx, runtimeState.boat.x, runtimeState.boat.z, 112);

      ctx.globalCompositeOperation = 'source-over';
    };

    updateLiveLayer();
    const timer = window.setInterval(updateLiveLayer, 125);
    return () => window.clearInterval(timer);
  }, [worldMapOpen]);

  if (!worldMapOpen) return null;

  const handleClose = () => {
    soundEngine.playUiClick();
    toggleWorldMap(false);
  };

  const handleFastTravel = (pt: FastTravelPoint) => {
    if (!discoveredFastTravel.includes(pt.id)) return;
    soundEngine.playUiClick();
    fastTravelTo(pt.id);
  };

  const encounterMarkers = [
    {
      id: 'menhir',
      title: 'Menhir Runique de Crozon',
      regionId: 'cove' as WorldRegionId,
      x: WORLD_LANDMARKS.menhir.x,
      z: WORLD_LANDMARKS.menhir.z,
      cleared: menhirActivated,
    },
    {
      id: 'barrow',
      title: 'Tumulus des Landes',
      regionId: 'barrow' as WorldRegionId,
      x: WORLD_LANDMARKS.barrowTumulus.x,
      z: WORLD_LANDMARKS.barrowTumulus.z,
      cleared: barrowCleared,
    },
    {
      id: 'pen_hir_enc',
      title: 'Sanctuaire de Pen-Hir',
      regionId: 'pen_hir' as WorldRegionId,
      x: WORLD_LANDMARKS.penHirEncounter.x,
      z: WORLD_LANDMARKS.penHirEncounter.z,
      cleared: penHirCleared,
    },
    {
      id: 'yeun_enc',
      title: 'Gouffre du Youdig',
      regionId: 'yeun_elez' as WorldRegionId,
      x: WORLD_LANDMARKS.yeunEncounter.x,
      z: WORLD_LANDMARKS.yeunEncounter.z,
      cleared: yeunElezCleared,
    },
    {
      id: 'roch_ruz_enc',
      title: "Vigie de Roc'h Ruz",
      regionId: 'roch_ruz' as WorldRegionId,
      x: WORLD_LANDMARKS.rochRuzEncounter.x,
      z: WORLD_LANDMARKS.rochRuzEncounter.z,
      cleared: rochRuzCleared,
    },
  ];

  // Current actor snapshot for distance readout in hover card
  const actorState = useGameStore.getState();
  const actorX = actorState.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
  const actorZ = actorState.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/85 backdrop-blur-[3px] p-2.5 sm:p-4">
      {/* Backdrop click closes map */}
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-[920px] max-h-[96vh] flex flex-col border-[#c89b4b]/55 overflow-hidden">
        {/* Header & Summary Bar */}
        <header className="px-4 py-3 border-b border-[#3a4144] bg-[#090c0e]/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 border border-[#c89b4b]/60 bg-[#18140f] flex items-center justify-center shadow-[inset_0_0_8px_rgba(200,155,75,0.2)]">
              <Compass className="w-4 h-4 text-[#c89b4b]" />
            </div>
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold tracking-wide text-[#e6dcc8] leading-tight">
                Carte du Finistère
              </h2>
              <p className="text-[11px] font-body italic text-[#cfc6b4]/70">
                Presqu&apos;île de Crozon · Yeun Elez · Monts d&apos;Arrée
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="px-2 py-1 bg-[#1f170c] border border-[#c89b4b]/55 text-[10.5px] font-sans flex items-center gap-1.5 text-[#f0d388]">
              <Award className="w-3 h-3 text-[#c89b4b]" />
              <strong className="tabular-nums">Rang {rank}</strong>
            </div>

            <div className="px-2 py-1 bg-[#12101a] border border-[#9c6ae8]/55 text-[10.5px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
              <Sparkles className="w-3 h-3 text-[#a78bfa]" />
              <span className="uppercase tracking-wider text-[#cfc6b4]/70 hidden sm:inline">
                Pierres
              </span>
              <strong className="tabular-nums text-[#c4b5fd]">
                {purifiedWaysides.length}/{WAYSIDE_SITES.length}
              </strong>
            </div>

            <div className="px-2 py-1 bg-[#0e1214] border border-[#323a3d] text-[10.5px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
              <MapPin className="w-3 h-3 text-[#c89b4b]" />
              <span className="uppercase tracking-wider text-[#cfc6b4]/70 hidden sm:inline">
                Régions
              </span>
              <strong className="tabular-nums text-[#e6c47c]">
                {discoveredRegions.length}/{REGION_IDS.length}
              </strong>
            </div>

            <div className="px-2 py-1 bg-[#0e1214] border border-[#323a3d] text-[10.5px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
              <Gem className="w-3 h-3 text-[#c89b4b]" />
              <span className="uppercase tracking-wider text-[#cfc6b4]/70 hidden sm:inline">
                Reliques
              </span>
              <strong className="tabular-nums text-[#e6c47c]">
                {relics.length}/{RELIC_LIST.length}
              </strong>
            </div>

            <div className="px-2 py-1 bg-[#0e1214] border border-[#323a3d] text-[10.5px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
              <ScrollText className="w-3 h-3 text-[#5ccbc2]" />
              <span className="uppercase tracking-wider text-[#cfc6b4]/70 hidden sm:inline">
                Stèles
              </span>
              <strong className="tabular-nums text-[#7de0d8]">
                {readSteles.length}/{LORE_STELES.length}
              </strong>
            </div>

            <div className="px-2 py-1 bg-[#0e1214] border border-[#323a3d] text-[10.5px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
              <Anchor className="w-3 h-3 text-[#c89b4b]" />
              <span className="uppercase tracking-wider text-[#cfc6b4]/70 hidden sm:inline">
                Amers
              </span>
              <strong className="tabular-nums text-[#e6c47c]">
                {discoveredFastTravel.length}/{FAST_TRAVEL_POINTS.length}
              </strong>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="bd-button px-2.5 py-1 bg-[#14191d] hover:bg-[#1f262c] text-[10.5px] font-sans uppercase tracking-wider text-[#e6dcc8] flex items-center gap-1.5 ml-1"
              aria-label="Fermer la carte"
            >
              <span className="hidden md:inline text-[#c89b4b] font-semibold">
                [{glyph('map')}] / [{glyph('cancel')}]
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Centered 1:1 Aspect Square Map Viewport */}
        <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-3 bg-[#080a0c]/85 overflow-hidden">
          <div className="relative aspect-square w-full max-w-[min(calc(96vh-168px),640px)] border-2 border-[#3f4648] ring-2 ring-[#050607] shadow-[0_12px_36px_rgba(0,0,0,0.92),inset_0_0_24px_rgba(0,0,0,0.5)] bg-[#141c1f] overflow-hidden select-none">
            {/* Base Baked Breton Parchment Topographic Chart */}
            {!mapLoadError ? (
              <img
                src={`${import.meta.env.BASE_URL}world/finistere_parchment_map.png`}
                alt="Carte topographique du Finistère"
                draggable={false}
                onError={() => setMapLoadError(true)}
                className="block w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-sm italic text-[#cfc6b4]/60 bg-[#141c1f]">
                Carte parchemin indisponible
              </div>
            )}

            {/* Soft Aged-Vellum / Charcoal Discovery Fog Overlay */}
            <canvas
              ref={fogCanvasRef}
              width={FOG_CANVAS_SIZE}
              height={FOG_CANVAS_SIZE}
              className="pointer-events-none absolute inset-0 w-full h-full"
            />

            {/* Subtle leader lines for clustered V10 core region labels */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              {REGION_IDS.map((rid) => {
                const meta = REGION_CHART_META[rid];
                if (!meta.showLeader || !discoveredRegions.includes(rid)) return null;
                const [ax, az] = worldToNorm(meta.anchorX, meta.anchorZ);
                const [lx, lz] = worldToNorm(meta.labelX, meta.labelZ);
                return (
                  <g key={rid}>
                    <line
                      x1={ax * 100}
                      y1={az * 100}
                      x2={lx * 100}
                      y2={lz * 100}
                      stroke="rgba(230, 196, 124, 0.42)"
                      strokeWidth="0.22"
                      strokeDasharray="0.9 0.7"
                    />
                    <circle
                      cx={ax * 100}
                      cy={az * 100}
                      r="0.4"
                      fill="rgba(230, 196, 124, 0.65)"
                    />
                  </g>
                );
              })}
            </svg>

            {/* Discovered Region Serif Cartographic Labels & Unvisited '?' Markers */}
            {REGION_IDS.map((rid) => {
              const meta = REGION_CHART_META[rid];
              const region = WORLD_REGIONS[rid];
              const discovered = discoveredRegions.includes(rid);
              const [lx, lz] = worldToNorm(meta.labelX, meta.labelZ);
              return (
                <div
                  key={rid}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-[6]"
                  style={{ left: `${lx * 100}%`, top: `${lz * 100}%` }}
                >
                  {discovered ? (
                    <div
                      className="font-serif text-[10px] sm:text-[11px] font-bold tracking-[0.06em] text-[#efe5d0] whitespace-nowrap px-1.5 py-[1px] bg-[#0b0e10]/55 border border-[#c89b4b]/25 rounded-[1px]"
                      style={{
                        textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.85)',
                      }}
                      title={`${region.title} — ${region.subtitle}`}
                    >
                      {meta.shortLabel}
                    </div>
                  ) : (
                    <div
                      className="w-5 h-5 rounded-full bg-[#0d1012]/65 border border-[#a89c84]/35 flex items-center justify-center font-serif text-[11px] font-bold text-[#c7bba3]/65 shadow-[0_2px_6px_rgba(0,0,0,0.7)]"
                      title="Contrée inexplorée"
                    >
                      ?
                    </div>
                  )}
                </div>
              );
            })}

            {/* Lore Stele Mini-Dots inside Discovered Regions */}
            {LORE_STELES.map((st) => {
              const regionId = getWorldRegion(st.x, st.z);
              if (!discoveredRegions.includes(regionId)) return null;
              const isRead = readSteles.includes(st.id);
              const [sx, sz] = worldToNorm(st.x, st.z);
              return (
                <div
                  key={st.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#07090b] z-[8] ${
                    isRead
                      ? 'w-[7px] h-[7px] bg-[#b8924f]/80'
                      : 'w-[8px] h-[8px] bg-[#5ccbc2] shadow-[0_0_6px_rgba(92,203,194,0.85)]'
                  }`}
                  style={{ left: `${sx * 100}%`, top: `${sz * 100}%` }}
                  title={`${st.title} (${isRead ? 'Déchiffrée' : 'Non lue'})`}
                />
              );
            })}

            {/* Subtle Regional Sanctuary / Encounter Sigils inside Discovered Regions */}
            {encounterMarkers.map((enc) => {
              if (!discoveredRegions.includes(enc.regionId)) return null;
              const [ex, ez] = worldToNorm(enc.x, enc.z);
              return (
                <div
                  key={enc.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-[15px] h-[15px] rounded-full flex items-center justify-center border z-[9] ${
                    enc.cleared
                      ? 'bg-[#1a1610]/85 border-[#c89b4b]/55 text-[#c89b4b]/80'
                      : 'bg-[#291012]/90 border-[#d95b5b]/80 text-[#f0a3a3] shadow-[0_0_8px_rgba(217,91,91,0.5)]'
                  }`}
                  style={{ left: `${ex * 100}%`, top: `${ez * 100}%` }}
                  title={`${enc.title} (${enc.cleared ? 'Purifié' : 'Épreuve active'})`}
                >
                  <Swords className="w-2.5 h-2.5" />
                </div>
              );
            })}

            {/* Wayside Cursed Stones & Small Dolmens (all 8) */}
            {WAYSIDE_SITES.map((ws) => {
              const purified = purifiedWaysides.includes(ws.id);
              const isHovered = hoveredWayside?.id === ws.id;
              const [wx, wz] = worldToNorm(ws.x, ws.z);
              const xPct = wx * 100;
              const yPct = wz * 100;
              const alignClass =
                xPct > 64 ? 'right-0' : xPct < 36 ? 'left-0' : 'left-1/2 -translate-x-1/2';
              const vertClass = yPct < 32 ? 'top-full mt-2' : 'bottom-full mb-2';
              return (
                <div
                  key={ws.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isHovered ? 'z-30' : 'z-[11]'
                  }`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredWayside(ws)}
                    onMouseLeave={() =>
                      setHoveredWayside((prev) => (prev?.id === ws.id ? null : prev))
                    }
                    onFocus={() => setHoveredWayside(ws)}
                    onBlur={() =>
                      setHoveredWayside((prev) => (prev?.id === ws.id ? null : prev))
                    }
                    aria-label={`${ws.name} (${purified ? 'Purifiée' : 'Maudite'})`}
                    className={`block rounded-full border transition-transform hover:scale-150 focus:scale-150 focus:outline-none ${
                      purified
                        ? 'w-[9px] h-[9px] bg-[#9b9652] border-[#e6d8a2] shadow-[0_0_5px_rgba(200,180,100,0.45)]'
                        : 'w-[10px] h-[10px] bg-[#9c6ae8] border-[#64e6de] shadow-[0_0_8px_rgba(156,106,232,0.85)]'
                    }`}
                  />
                  {isHovered && (
                    <div
                      className={`pointer-events-none absolute ${alignClass} ${vertClass} w-[196px] p-2 bg-[#0a0d0f]/95 border ${
                        purified ? 'border-[#b9b06e]/70' : 'border-[#9c6ae8]/80'
                      } shadow-[0_8px_22px_rgba(0,0,0,0.92)] text-left z-40`}
                    >
                      <div className="font-serif text-[12px] font-bold text-[#efe5d0] leading-tight">
                        {ws.name}
                      </div>
                      <div className="text-[10px] font-body italic text-[#cfc6b4]/75 mt-0.5">
                        {ws.kind === 'petit_dolmen' ? 'Petit Dolmen' : 'Pierre Maudite'} ·{' '}
                        {WORLD_REGIONS[ws.regionId].title}
                      </div>
                      <div className="mt-1.5 pt-1 border-t border-parchment/15 flex items-center justify-between text-[9.5px] font-sans">
                        <span
                          className={`uppercase font-bold ${
                            purified ? 'text-[#d9c98e]' : 'text-[#c4b5fd]'
                          }`}
                        >
                          {purified ? 'Purifiée' : 'Maudite · Actif'}
                        </span>
                        <span className="text-[#e6c47c] font-semibold tabular-nums">
                          {purified ? 'Rejouable (0 XP)' : `+${ws.xpReward} XP`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Accepted Regional Bounty Pins (visible even before region discovery!) */}
            {BOUNTY_LIST.filter((b) => !b.isMainCall).map((bounty) => {
              const cleared =
                bounty.id === 'bounty_pen_hir'
                  ? penHirCleared
                  : bounty.id === 'bounty_yeun_elez'
                  ? yeunElezCleared
                  : rochRuzCleared;
              if (cleared || !acceptedBounties.includes(bounty.id)) return null;
              const [bx, bz] = worldToNorm(bounty.targetX, bounty.targetZ);
              return (
                <div
                  key={bounty.id}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-[12] group"
                  style={{ left: `${bx * 100}%`, top: `${bz * 100}%` }}
                  title={`Avis accepté : ${bounty.title} (${WORLD_REGIONS[bounty.regionId].title})`}
                >
                  <span
                    className="w-[22px] h-[22px] rounded-full border-[1.5px] border-[#f0e4c8]/85 ring-2 ring-[#07090b] flex items-center justify-center shadow-[0_0_12px_rgba(200,155,75,0.55)]"
                    style={{ backgroundColor: bounty.waxColor }}
                  >
                    <Pin className="w-2.5 h-2.5 text-[#f5ebd4]" />
                  </span>
                </div>
              );
            })}

            {/* Sanctuary Bell / Frère Ronan Pin at Mont Saint-Michel de Brasparts */}
            {(() => {
              const sealsCount = countFinistereSeals({
                penHirCleared,
                yeunElezCleared,
                rochRuzCleared,
              });
              const bellReady = sealsCount >= 3 && !braspartsBellRung;
              const showPin =
                bellReady ||
                braspartsBellRung ||
                hermitMet ||
                acceptedBounties.includes('quest_brasparts') ||
                discoveredRegions.includes('brasparts');
              if (!showPin) return null;
              const [cx, cz] = worldToNorm(
                WORLD_LANDMARKS.braspartsChapel.x,
                WORLD_LANDMARKS.braspartsChapel.z
              );
              return (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-[15]"
                  style={{
                    left: `${cx * 100}%`,
                    top: `${Math.max(4, cz * 100 - 3.2)}%`,
                  }}
                  title={
                    braspartsBellRung
                      ? 'Sanctuaire de Brasparts — Cloche sonnée'
                      : bellReady
                      ? 'Cloche de Brasparts — PRÊTE À SONNER (3/3 sceaux brisés)'
                      : `Sanctuaire de Brasparts · Frère Ronan (${sealsCount}/3 sceaux)`
                  }
                >
                  <span
                    className={`w-[22px] h-[22px] rounded-full border-[1.5px] flex items-center justify-center shadow-[0_2px_10px_rgba(0,0,0,0.9)] ${
                      braspartsBellRung
                        ? 'bg-[#0e2326]/95 border-[#5ccbc2] text-[#7de0d8]'
                        : bellReady
                        ? 'bg-[#33240d]/95 border-[#f2d68d] text-[#f5e1a4] ring-2 ring-[#e6c47c]/65 animate-pulse shadow-[0_0_16px_rgba(230,196,124,0.85)]'
                        : 'bg-[#1f170e]/90 border-[#c89b4b] text-[#e6c47c]'
                    }`}
                  >
                    <Bell className="w-3 h-3" />
                  </span>
                </div>
              );
            })()}

            {/* Interactive Fast-Travel Pins (All 10 FAST_TRAVEL_POINTS) */}
            {FAST_TRAVEL_POINTS.map((pt) => {
              const discovered = discoveredFastTravel.includes(pt.id);
              const isHovered = hoveredPoint?.id === pt.id;
              const [px, pz] = worldToNorm(pt.x, pt.z);
              const xPct = px * 100;
              const yPct = pz * 100;
              const elevationM = Math.round(getTerrainHeight(pt.x, pt.z));
              const distM = Math.round(Math.hypot(pt.x - actorX, pt.z - actorZ));

              // Smart tooltip flip so cards stay inside the 1:1 chart viewport
              const alignClass =
                xPct > 62 ? 'right-0' : xPct < 38 ? 'left-0' : 'left-1/2 -translate-x-1/2';
              const vertClass = yPct < 34 ? 'top-full mt-2' : 'bottom-full mb-2';

              return (
                <div
                  key={pt.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isHovered ? 'z-30' : 'z-[14]'
                  }`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                >
                  <button
                    type="button"
                    onClick={() => handleFastTravel(pt)}
                    onMouseEnter={() => setHoveredPoint(pt)}
                    onMouseLeave={() =>
                      setHoveredPoint((prev) => (prev?.id === pt.id ? null : prev))
                    }
                    onFocus={() => setHoveredPoint(pt)}
                    onBlur={() => setHoveredPoint((prev) => (prev?.id === pt.id ? null : prev))}
                    aria-label={
                      discovered
                        ? `Voyager vers ${pt.title}`
                        : `${pt.title} (Non découvert)`
                    }
                    className={`group flex items-center justify-center p-0.5 rounded-full transition-transform duration-150 ${
                      discovered
                        ? 'cursor-pointer hover:scale-125 focus:scale-125 focus:outline-none focus:ring-2 focus:ring-[#e6c47c]'
                        : 'opacity-55 cursor-not-allowed hover:opacity-85 focus:outline-none'
                    }`}
                  >
                    <FastTravelIcon kind={pt.kind} discovered={discovered} />
                  </button>

                  {/* Rich Hover Card */}
                  {isHovered && (
                    <div
                      className={`pointer-events-none absolute ${alignClass} ${vertClass} w-[212px] p-2.5 bg-[#0a0d0f]/95 border ${
                        discovered ? 'border-[#c89b4b]/75' : 'border-[#4a5357]'
                      } shadow-[0_8px_22px_rgba(0,0,0,0.92)] text-left z-40`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-serif text-[13px] font-bold text-[#efe5d0] leading-tight">
                          {pt.title}
                        </div>
                        {!discovered && (
                          <Lock className="w-3.5 h-3.5 text-[#8a9498] shrink-0 mt-0.5" />
                        )}
                      </div>
                      <div className="text-[10.5px] font-body italic text-[#cfc6b4]/75 mt-0.5">
                        {WORLD_REGIONS[pt.regionId].title}
                      </div>

                      <div className="mt-2 pt-1.5 border-t border-parchment/15 flex items-center justify-between text-[10px] font-sans">
                        <span
                          className={`uppercase tracking-wider font-semibold ${
                            discovered ? 'text-[#5ccbc2]' : 'text-[#9aa3a6]'
                          }`}
                        >
                          {discovered ? 'Voyage rapide disponible' : 'Non découvert'}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between text-[10px] font-sans text-[#cfc6b4]/80 tabular-nums">
                        <span>Altitude : {elevationM} m</span>
                        <span>{distM} m</span>
                      </div>

                      <div
                        className={`mt-1.5 text-[10px] font-sans leading-snug ${
                          discovered ? 'text-[#e6c47c]' : 'text-[#a3abae] italic'
                        }`}
                      >
                        {discovered
                          ? 'Cliquez pour voyager instantanément'
                          : DISCOVERY_HINTS[pt.kind]}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* V15 Unclaimed Sea Salvage Nodes (subtle teal anchor/salvage glyph) */}
            {SEA_SALVAGE_NODES.map((node) => {
              if (claimedSeaSalvageIds.includes(node.id)) return null;
              const isHovered = hoveredSalvage?.id === node.id;
              const [sx, sz] = worldToNorm(node.x, node.z);
              const xPct = sx * 100;
              const yPct = sz * 100;
              const alignClass =
                xPct > 64 ? 'right-0' : xPct < 36 ? 'left-0' : 'left-1/2 -translate-x-1/2';
              const vertClass = yPct < 34 ? 'top-full mt-2' : 'bottom-full mb-2';
              const distM = Math.round(Math.hypot(node.x - actorX, node.z - actorZ));

              return (
                <div
                  key={node.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isHovered ? 'z-30' : 'z-[12]'
                  }`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredSalvage(node)}
                    onMouseLeave={() =>
                      setHoveredSalvage((prev) => (prev?.id === node.id ? null : prev))
                    }
                    onFocus={() => setHoveredSalvage(node)}
                    onBlur={() =>
                      setHoveredSalvage((prev) => (prev?.id === node.id ? null : prev))
                    }
                    aria-label={`Épave en mer : ${node.title}`}
                    className="w-[15px] h-[15px] rotate-45 bg-[#0c2126]/90 border border-[#56e8dc]/80 text-[#72f0e4] flex items-center justify-center shadow-[0_0_8px_rgba(86,232,220,0.45)] transition-transform hover:scale-125 focus:scale-125 focus:outline-none"
                  >
                    <Anchor className="w-2.5 h-2.5 -rotate-45" />
                  </button>
                  {isHovered && (
                    <div
                      className={`pointer-events-none absolute ${alignClass} ${vertClass} w-[200px] p-2 bg-[#0a0d0f]/95 border border-[#56e8dc]/70 shadow-[0_8px_22px_rgba(0,0,0,0.92)] text-left z-40`}
                    >
                      <div className="font-serif text-[12px] font-bold text-[#efe5d0] leading-tight">
                        {node.title}
                      </div>
                      <div className="text-[10px] font-body italic text-[#cfc6b4]/75 mt-0.5">
                        {node.subtitle}
                      </div>
                      <div className="mt-1.5 pt-1 border-t border-parchment/15 flex items-center justify-between text-[9.5px] font-sans">
                        <span className="uppercase font-bold text-[#56e8dc]">
                          Épave dérivante
                        </span>
                        <span className="text-[#e6c47c] font-semibold tabular-nums">
                          +{node.essenceYs} Essence · {distM} m
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* V15 Hidden Coves (revealed once discovered; faint '?' coastal rumor hint before discovery) */}
            {HIDDEN_COVES.map((cove) => {
              const discovered = discoveredCoveIds.includes(cove.id);
              const isHovered = hoveredCove?.id === cove.id;
              const [cx, cz] = worldToNorm(cove.x, cove.z);
              const xPct = cx * 100;
              const yPct = cz * 100;
              const alignClass =
                xPct > 64 ? 'right-0' : xPct < 36 ? 'left-0' : 'left-1/2 -translate-x-1/2';
              const vertClass = yPct < 34 ? 'top-full mt-2' : 'bottom-full mb-2';
              const distM = Math.round(Math.hypot(cove.x - actorX, cove.z - actorZ));

              return (
                <div
                  key={cove.id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    isHovered ? 'z-30' : 'z-[13]'
                  }`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredCove(cove)}
                    onMouseLeave={() =>
                      setHoveredCove((prev) => (prev?.id === cove.id ? null : prev))
                    }
                    onFocus={() => setHoveredCove(cove)}
                    onBlur={() =>
                      setHoveredCove((prev) => (prev?.id === cove.id ? null : prev))
                    }
                    aria-label={
                      discovered
                        ? `Crique secrète découverte : ${cove.title}`
                        : 'Rumeur côtière : crique secrète inexplorée'
                    }
                    className={
                      discovered
                        ? 'w-[18px] h-[18px] rounded-[2px] bg-[#142224]/95 border-[1.5px] border-[#e6c47c] text-[#f0d8a0] flex items-center justify-center shadow-[0_0_10px_rgba(230,196,124,0.55)] transition-transform hover:scale-125 focus:scale-125 focus:outline-none'
                        : 'w-[16px] h-[16px] rounded-full bg-[#0c1417]/70 border border-[#5ccbc2]/45 text-[#7de0d8]/80 font-serif text-[10px] font-bold flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.75)] transition-transform hover:scale-125 focus:scale-125 focus:outline-none'
                    }
                  >
                    {discovered ? <Waves className="w-2.5 h-2.5" /> : '?'}
                  </button>
                  {isHovered && (
                    <div
                      className={`pointer-events-none absolute ${alignClass} ${vertClass} w-[204px] p-2 bg-[#0a0d0f]/95 border ${
                        discovered ? 'border-[#e6c47c]/75' : 'border-[#5ccbc2]/50'
                      } shadow-[0_8px_22px_rgba(0,0,0,0.92)] text-left z-40`}
                    >
                      <div className="font-serif text-[12px] font-bold text-[#efe5d0] leading-tight">
                        {discovered ? cove.title : 'Rumeur côtière'}
                      </div>
                      <div className="text-[10px] font-body italic text-[#cfc6b4]/75 mt-0.5">
                        {discovered
                          ? cove.subtitle
                          : 'Crique secrète dissimulée le long des falaises'}
                      </div>
                      <div className="mt-1.5 pt-1 border-t border-parchment/15 flex items-center justify-between text-[9.5px] font-sans">
                        <span
                          className={`uppercase font-bold ${
                            discovered ? 'text-[#e6c47c]' : 'text-[#7de0d8]'
                          }`}
                        >
                          {discovered ? 'Crique découverte' : 'Explorer en barque'}
                        </span>
                        <span className="text-[#cfc6b4]/80 tabular-nums">{distM} m</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* V15 Outer-Bay Sea-Guardian Bell-Buoy Sigil */}
            {(() => {
              const [gx, gz] = worldToNorm(SEA_GUARDIAN_BUOY.x, SEA_GUARDIAN_BUOY.z);
              const xPct = gx * 100;
              const yPct = gz * 100;
              const distM = Math.round(
                Math.hypot(SEA_GUARDIAN_BUOY.x - actorX, SEA_GUARDIAN_BUOY.z - actorZ)
              );

              return (
                <div
                  className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                    hoveredGuardian ? 'z-30' : 'z-[15]'
                  }`}
                  style={{ left: `${xPct}%`, top: `${yPct}%` }}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredGuardian(true)}
                    onMouseLeave={() => setHoveredGuardian(false)}
                    onFocus={() => setHoveredGuardian(true)}
                    onBlur={() => setHoveredGuardian(false)}
                    aria-label={`${SEA_GUARDIAN_BUOY.title} (${
                      seaGuardianCleared ? 'Purifiée' : 'Défi maritime actif'
                    })`}
                    className={`rounded-full border-[1.5px] flex items-center justify-center transition-transform hover:scale-125 focus:scale-125 focus:outline-none ${
                      seaGuardianCleared
                        ? 'w-[20px] h-[20px] bg-[#141c1a]/90 border-[#5ccbc2]/65 text-[#7de0d8] shadow-[0_2px_8px_rgba(0,0,0,0.85)]'
                        : 'w-[22px] h-[22px] bg-[#10262b]/95 border-[#e5b84b] text-[#56e8dc] ring-2 ring-[#56e8dc]/40 animate-pulse shadow-[0_0_14px_rgba(86,232,220,0.65)]'
                    }`}
                  >
                    {seaGuardianCleared ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Bell className="w-3 h-3" />
                    )}
                  </button>
                  {hoveredGuardian && (
                    <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 w-[216px] p-2 bg-[#0a0d0f]/95 border border-[#e5b84b]/75 shadow-[0_8px_22px_rgba(0,0,0,0.92)] text-left z-40">
                      <div className="font-serif text-[12px] font-bold text-[#efe5d0] leading-tight">
                        {SEA_GUARDIAN_BUOY.title}
                      </div>
                      <div className="text-[10px] font-body italic text-[#cfc6b4]/75 mt-0.5">
                        {SEA_GUARDIAN_BUOY.encounterTitle}
                      </div>
                      <div className="mt-1.5 pt-1 border-t border-parchment/15 flex items-center justify-between text-[9.5px] font-sans">
                        <span
                          className={`uppercase font-bold ${
                            seaGuardianCleared ? 'text-[#7de0d8]' : 'text-[#e5b84b]'
                          }`}
                        >
                          {seaGuardianCleared ? 'Vigie apaisée' : 'Défi maritime'}
                        </span>
                        <span className="text-[#cfc6b4]/80 tabular-nums">
                          {seaGuardianCleared
                            ? `${distM} m`
                            : `+${SEA_GUARDIAN_BUOY.essenceYs} Essences · ${distM} m`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Live Moored Boat Marker (shown when player is on foot) */}
            <div
              ref={boatMarkerRef}
              className="pointer-events-none absolute z-[16] items-center justify-center"
              style={{ display: 'none' }}
              title="Barque amarrée"
            >
              <svg width="14" height="18" viewBox="0 0 14 18" className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                <path
                  d="M7 1 L12 6 L11 16 Q7 17.5 3 16 L2 6 Z"
                  fill="#b58d50"
                  stroke="#080a0c"
                  strokeWidth="1.6"
                />
                <line x1="7" y1="5" x2="7" y2="14" stroke="#3c2b16" strokeWidth="1.3" />
              </svg>
            </div>

            {/* Live Player Directional Chevron */}
            <div
              ref={playerMarkerRef}
              className="pointer-events-none absolute z-[18] flex items-center justify-center"
              title="Votre position"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                className="drop-shadow-[0_0_6px_rgba(230,196,124,0.85)]"
              >
                <path
                  d="M10 1.8 L16.2 17 L10 13.2 L3.8 17 Z"
                  fill="#f3e8ce"
                  stroke="#090c0e"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* Subtle Iron Corner Brackets */}
            <div className="pointer-events-none absolute inset-1.5 border border-[#c89b4b]/20" />
          </div>
        </div>

        {/* Bottom Legend, V15 Summary Pills & Hint Bar */}
        <footer className="px-3.5 py-2 border-t border-[#343b3e] bg-[#090c0e]/90 flex flex-col gap-1.5 text-[10px] font-sans text-[#d5ccb8]/80 shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rotate-45 bg-[#c89b4b] border border-[#f0d8a0]" />
              Calvaire
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-full bg-[#17140f] border border-[#c89b4b] flex items-center justify-center">
                <Anchor className="w-2 h-2 text-[#e6c47c]" />
              </span>
              Ponton
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-[2px] bg-[#1f1710] border border-[#b88642] flex items-center justify-center">
                <Signpost className="w-2 h-2 text-[#e0b876]" />
              </span>
              Repère
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#5ccbc2] border border-black" />
              Stèle
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-[#291012] border border-[#d95b5b] flex items-center justify-center">
                <Swords className="w-2 h-2 text-[#f0a3a3]" />
              </span>
              Épreuve
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#9c6ae8] border border-[#64e6de]" />
              Pierre maudite
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-3 rotate-45 bg-[#0c2126] border border-[#56e8dc]/80 flex items-center justify-center">
                <Anchor className="w-2 h-2 -rotate-45 text-[#72f0e4]" />
              </span>
              Épave
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-full bg-[#10262b] border border-[#e5b84b] flex items-center justify-center">
                <Bell className="w-2 h-2 text-[#56e8dc]" />
              </span>
              Bouée-Cloche
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-[2px] bg-[#142224] border border-[#e6c47c] flex items-center justify-center">
                <Waves className="w-2 h-2 text-[#f0d8a0]" />
              </span>
              Crique
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-full bg-[#7a2222] border border-[#f0e4c8]/85 flex items-center justify-center">
                <Pin className="w-2 h-2 text-[#f5ebd4]" />
              </span>
              Avis
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-full bg-[#1f170e] border border-[#c89b4b] flex items-center justify-center">
                <Bell className="w-2 h-2 text-[#e6c47c]" />
              </span>
              Brasparts
            </span>
            <span className="flex items-center gap-1">
              <span className="w-0 h-0 border-l-[4px] border-r-[4px] border-b-[8px] border-l-transparent border-r-transparent border-b-[#f3e8ce]" />
              Vous
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-3 bg-[#b58d50] border border-black rounded-[1px]" />
              Barque
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3.5 h-3.5 rounded-full bg-[#0d1012] border border-[#a89c84]/40 flex items-center justify-center font-serif text-[9px] text-[#c7bba3]/75">
                ?
              </span>
              Inexploré
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#262d30]">
            {/* Compact V15 Exploration Summary Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 bg-[#0c1d21] border border-[#56e8dc]/45 text-[10px] font-sans flex items-center gap-1.5 text-[#d7ebe9]">
                <Anchor className="w-2.5 h-2.5 text-[#56e8dc]" />
                <span className="uppercase tracking-wider text-[#b7d6d4]/80">Épaves</span>
                <strong className="tabular-nums text-[#72f0e4]">
                  {claimedSeaSalvageIds.length}/{SEA_SALVAGE_NODES.length}
                </strong>
              </span>

              <span className="px-2 py-0.5 bg-[#111c1f] border border-[#e6c47c]/45 text-[10px] font-sans flex items-center gap-1.5 text-[#e6dcc8]">
                <Waves className="w-2.5 h-2.5 text-[#e6c47c]" />
                <span className="uppercase tracking-wider text-[#cfc6b4]/80">Criques</span>
                <strong className="tabular-nums text-[#f0d8a0]">
                  {discoveredCoveIds.length}/{HIDDEN_COVES.length}
                </strong>
              </span>

              <span className="px-2 py-0.5 bg-[#15121d] border border-[#a78bfa]/45 text-[10px] font-sans flex items-center gap-1.5 text-[#dfd6c3]">
                <Sparkles className="w-2.5 h-2.5 text-[#a78bfa]" />
                <span className="uppercase tracking-wider text-[#cfc6b4]/80">Secrets</span>
                <strong className="tabular-nums text-[#c4b5fd]">
                  {unlockedSecretIds.length}/{WORLD_SECRETS.length}
                </strong>
              </span>
            </div>

            <span className="text-[10px] italic font-body text-[#c89b4b]/85">
              Cliquez sur un amer découvert pour voyager
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
