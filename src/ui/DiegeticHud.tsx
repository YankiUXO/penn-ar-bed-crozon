import React, { useEffect, useRef, useState } from 'react';
import {
  Anchor,
  Award,
  BookOpen,
  Compass,
  Droplets,
  Eye,
  Feather,
  Flame,
  FlaskConical,
  Gem,
  Map,
  Music,
  Settings,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { CHARACTER_CLASSES, ClassId } from '../config/classes';
import { CONSUMABLES_CATALOG } from '../config/consumables';
import {
  BRIDGES,
  CAUSEWAYS,
  DISCOVERABLE_CALVAIRES,
  getWorldRegion,
  LORE_STELES,
  PIERS,
  WAYSIDE_SITES,
  WORLD_LANDMARKS,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WORLD_SIZE_X,
  WORLD_SIZE_Z,
  WorldRegionId,
} from '../config/crozonWorld';
import { getRankProgress, MAX_RANK } from '../config/progression';
import { RELIC_LIST } from '../config/relics';
import { COTTAGE_WEST } from '../config/worldColliders';
import { soundEngine } from '../engine/audio/soundEngine';
import { InputAction, useInputPrompts } from '../engine/input/inputManager';
import { runtimeState, TutorialId, useGameStore } from '../state/gameStore';

// Full-world scrolling parchment minimap parameters (1,280 x 1,280m baked chart)
const MINIMAP_SIZE = 108;
const MINIMAP_VIEW_RADIUS_M = 90;

const COMPASS_WIDTH = 288;
const COMPASS_HEIGHT = 28;
const COMPASS_FOV_RAD = Math.PI * 0.92;

const CARDINALS: Array<{ label: string; angle: number; major: boolean }> = [
  { label: 'N', angle: 0, major: true },
  { label: 'NE', angle: Math.PI * 0.25, major: false },
  { label: 'E', angle: Math.PI * 0.5, major: true },
  { label: 'SE', angle: Math.PI * 0.75, major: false },
  { label: 'S', angle: Math.PI, major: true },
  { label: 'SO', angle: -Math.PI * 0.75, major: false },
  { label: 'O', angle: -Math.PI * 0.5, major: true },
  { label: 'NO', angle: -Math.PI * 0.25, major: false },
];

function wrapAngleRad(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Diegetic Top-Edge Horizontal Bearing Compass (~12 Hz canvas draw, zero React re-renders).
 */
const BearingCompass: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [distLabel, setDistLabel] = useState<string>('Crique · 66m');

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const store = useGameStore.getState();
      const actorX = store.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const actorZ = store.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;

      const region = getWorldRegion(actorX, actorZ);

      const allSealsCleared =
        store.penHirCleared && store.yeunElezCleared && store.rochRuzCleared;

      let objX: number = WORLD_LANDMARKS.coveOverlook.x;
      let objZ: number = WORLD_LANDMARKS.coveOverlook.z;
      let objName = 'Crique de Crozon';
      let objColor = '#c89b4b';

      if (allSealsCleared && !store.braspartsBellRung) {
        objX = WORLD_LANDMARKS.braspartsChapel.x;
        objZ = WORLD_LANDMARKS.braspartsChapel.z;
        objName = 'Cloche · Brasparts';
        objColor = '#e6c47c';
      } else if (store.braspartsBellRung && store.openSeaUnlocked) {
        objX = WORLD_LANDMARKS.openSeaGate.x;
        objZ = WORLD_LANDMARKS.openSeaGate.z;
        objName = 'Passe · Fin V.';
        objColor = '#e6c47c';
      } else if (region === 'pen_hir' && !store.penHirCleared) {
        objX = WORLD_LANDMARKS.penHirEncounter.x;
        objZ = WORLD_LANDMARKS.penHirEncounter.z;
        objName = 'Pen-Hir';
        objColor = '#d95b5b';
      } else if (region === 'yeun_elez' && !store.yeunElezCleared) {
        objX = WORLD_LANDMARKS.yeunEncounter.x;
        objZ = WORLD_LANDMARKS.yeunEncounter.z;
        objName = 'Youdig';
        objColor = '#d95b5b';
      } else if (region === 'roch_ruz' && !store.rochRuzCleared) {
        objX = WORLD_LANDMARKS.rochRuzEncounter.x;
        objZ = WORLD_LANDMARKS.rochRuzEncounter.z;
        objName = "Roc'h Ruz";
        objColor = '#d95b5b';
      } else if (
        region === 'brasparts' &&
        !store.discoveredFastTravel.includes('calvaire_brasparts')
      ) {
        objX = WORLD_LANDMARKS.braspartsChapel.x;
        objZ = WORLD_LANDMARKS.braspartsChapel.z;
        objName = 'Brasparts';
        objColor = '#c89b4b';
      } else if (!store.menhirActivated && actorZ > 42) {
        objX = WORLD_LANDMARKS.coveOverlook.x;
        objZ = WORLD_LANDMARKS.coveOverlook.z;
        objName = 'Crique (Nord)';
        objColor = '#c89b4b';
      } else if (!store.menhirActivated) {
        objX = WORLD_LANDMARKS.menhir.x;
        objZ = WORLD_LANDMARKS.menhir.z;
        objName = 'Menhir';
        objColor = '#5ccbc2';
      } else if (store.wraithsSpawned && !store.banishedWraiths && store.activeWraithCount > 0) {
        objX = WORLD_LANDMARKS.menhir.x;
        objZ = WORLD_LANDMARKS.menhir.z;
        objName = 'Sonneur';
        objColor = '#d95b5b';
      } else if (!store.arrivedByBoat) {
        if (store.mode === 'BOAT') {
          objX = WORLD_LANDMARKS.chapelPierTip.x;
          objZ = WORLD_LANDMARKS.chapelPierTip.z;
          objName = 'Chapelle';
          objColor = '#c89b4b';
        } else {
          objX = runtimeState.boat.x;
          objZ = runtimeState.boat.z;
          objName = 'Barque';
          objColor = '#c89b4b';
        }
      } else if (!store.openSeaUnlocked) {
        objX = WORLD_LANDMARKS.yannPos.x;
        objZ = WORLD_LANDMARKS.yannPos.z;
        objName = 'Yann';
        objColor = '#c89b4b';
      } else {
        objX = WORLD_LANDMARKS.openSeaGate.x;
        objZ = WORLD_LANDMARKS.openSeaGate.z;
        objName = 'Passe du Large';
        objColor = '#5ccbc2';
      }

      const distMeters = Math.max(1, Math.round(Math.hypot(objX - actorX, objZ - actorZ)));
      setDistLabel((prev) => {
        const next = `${objName} · ${distMeters}m`;
        return prev === next ? prev : next;
      });

      const camYaw = runtimeState.camera.yaw;
      const camHeading = Math.atan2(-Math.sin(camYaw), Math.cos(camYaw));

      ctx.clearRect(0, 0, COMPASS_WIDTH, COMPASS_HEIGHT);
      const cx = COMPASS_WIDTH * 0.5;
      const halfSpan = COMPASS_FOV_RAD * 0.5;

      ctx.strokeStyle = 'rgba(200, 155, 75, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, COMPASS_HEIGHT - 4);
      ctx.lineTo(COMPASS_WIDTH - 10, COMPASS_HEIGHT - 4);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < CARDINALS.length; i++) {
        const c = CARDINALS[i];
        const rel = wrapAngleRad(c.angle - camHeading);
        if (Math.abs(rel) > halfSpan) continue;
        const x = cx + (rel / halfSpan) * (cx - 16);
        const edgeAlpha = Math.max(0.15, 1 - Math.abs(rel) / halfSpan);

        ctx.strokeStyle = `rgba(218, 208, 186, ${edgeAlpha * (c.major ? 0.55 : 0.3)})`;
        ctx.beginPath();
        ctx.moveTo(x, COMPASS_HEIGHT - (c.major ? 9 : 6));
        ctx.lineTo(x, COMPASS_HEIGHT - 3);
        ctx.stroke();

        ctx.font = c.major ? 'bold 10px Georgia, serif' : '9px sans-serif';
        ctx.fillStyle =
          c.label === 'N'
            ? `rgba(200, 155, 75, ${edgeAlpha})`
            : `rgba(216, 207, 188, ${edgeAlpha * (c.major ? 0.85 : 0.55)})`;
        ctx.fillText(c.label, x, 10);
      }

      // Unread Lore Steles subtle pins (within 120m)
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (store.readSteles.includes(st.id)) continue;
        if (Math.hypot(st.x - actorX, st.z - actorZ) > 120) continue;
        const bearing = Math.atan2(st.x - actorX, -(st.z - actorZ));
        const rel = wrapAngleRad(bearing - camHeading);
        if (Math.abs(rel) > halfSpan) continue;
        const x = cx + (rel / halfSpan) * (cx - 16);
        ctx.fillStyle = 'rgba(92, 203, 194, 0.6)';
        ctx.beginPath();
        ctx.arc(x, COMPASS_HEIGHT - 8, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Active Objective glowing diamond marker
      const objBearing = Math.atan2(objX - actorX, -(objZ - actorZ));
      const relObj = wrapAngleRad(objBearing - camHeading);
      const clampedRel = Math.max(-halfSpan, Math.min(halfSpan, relObj));
      const ox = cx + (clampedRel / halfSpan) * (cx - 16);

      ctx.save();
      ctx.translate(ox, COMPASS_HEIGHT - 10);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = objColor;
      ctx.strokeStyle = '#07090b';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();

      ctx.fillStyle = '#e6dcc8';
      ctx.beginPath();
      ctx.moveTo(cx, COMPASS_HEIGHT - 1);
      ctx.lineTo(cx - 3.5, COMPASS_HEIGHT - 5);
      ctx.lineTo(cx + 3.5, COMPASS_HEIGHT - 5);
      ctx.closePath();
      ctx.fill();
    };

    draw();
    const timer = window.setInterval(draw, 84);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className="relative bg-[#090c0e]/80 backdrop-blur-[2px] border-x border-b border-[#c89b4b]/35 px-2 pt-0.5 shadow-[0_4px_14px_rgba(0,0,0,0.72)]">
        <canvas
          ref={canvasRef}
          width={COMPASS_WIDTH}
          height={COMPASS_HEIGHT}
          className="block"
        />
      </div>
      <div className="px-2 py-[1px] bg-[#090c0e]/80 border border-[#3a4246]/70 text-[9.5px] font-sans uppercase tracking-[0.18em] text-[#dfc083]">
        {distLabel}
      </div>
    </div>
  );
};

/**
 * Player-Centered Scrolling 108px Circular Minimap over the Full 1,280x1,280m Finistère Parchment Chart (~12 Hz).
 * Clicking toggles the full World Map ([M]).
 */
const CoastalMinimap: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapImageRef = useRef<HTMLImageElement | null>(null);
  const mapReadyRef = useRef<boolean>(false);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      mapImageRef.current = img;
      mapReadyRef.current = true;
    };
    img.onerror = () => {
      if (cancelled) return;
      mapReadyRef.current = false;
    };
    img.src = `${import.meta.env.BASE_URL}world/finistere_parchment_map.png`;

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const store = useGameStore.getState();
      const half = MINIMAP_SIZE * 0.5;
      const actorX = store.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const actorZ = store.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
      const actorYaw =
        store.mode === 'BOAT' ? runtimeState.boat.yaw : runtimeState.player.yaw;

      const scalePxPerM = half / MINIMAP_VIEW_RADIUS_M;
      const toScreen = (wx: number, wz: number): [number, number] => [
        half + (wx - actorX) * scalePxPerM,
        half + (wz - actorZ) * scalePxPerM,
      ];

      ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
      ctx.save();
      ctx.beginPath();
      ctx.arc(half, half, half - 1, 0, Math.PI * 2);
      ctx.clip();

      // Base dark slate fallback while parchment image loads or outside bounds
      ctx.fillStyle = '#141e22';
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Blit clamped player-centered window from baked Finistère parchment chart
      const mapImg = mapImageRef.current;
      if (mapReadyRef.current && mapImg && mapImg.naturalWidth > 0 && mapImg.naturalHeight > 0) {
        const imgW = mapImg.naturalWidth;
        const imgH = mapImg.naturalHeight;
        const rawSx = ((actorX - MINIMAP_VIEW_RADIUS_M - WORLD_MIN_X) / WORLD_SIZE_X) * imgW;
        const rawSy = ((actorZ - MINIMAP_VIEW_RADIUS_M - WORLD_MIN_Z) / WORLD_SIZE_Z) * imgH;
        const rawSw = ((MINIMAP_VIEW_RADIUS_M * 2) / WORLD_SIZE_X) * imgW;
        const rawSh = ((MINIMAP_VIEW_RADIUS_M * 2) / WORLD_SIZE_Z) * imgH;

        const sx = Math.max(0, rawSx);
        const sy = Math.max(0, rawSy);
        const sRight = Math.min(imgW, rawSx + rawSw);
        const sBottom = Math.min(imgH, rawSy + rawSh);
        if (sRight > sx && sBottom > sy) {
          const dstScaleX = MINIMAP_SIZE / rawSw;
          const dstScaleY = MINIMAP_SIZE / rawSh;
          ctx.drawImage(
            mapImg,
            sx,
            sy,
            sRight - sx,
            sBottom - sy,
            (sx - rawSx) * dstScaleX,
            (sy - rawSy) * dstScaleY,
            (sRight - sx) * dstScaleX,
            (sBottom - sy) * dstScaleY
          );
        }
      }

      // Soft dark-slate glaze so glowing markers read sharply against aged parchment
      ctx.fillStyle = 'rgba(10, 14, 16, 0.24)';
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Subtle iron radial vignette inside circular frame
      const grad = ctx.createRadialGradient(half, half, half * 0.56, half, half, half);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(6,9,11,0.68)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Subtle compass crosshairs
      ctx.strokeStyle = 'rgba(200, 190, 170, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(half, 6);
      ctx.lineTo(half, MINIMAP_SIZE - 6);
      ctx.moveTo(6, half);
      ctx.lineTo(MINIMAP_SIZE - 6, half);
      ctx.stroke();

      // Yeun Elez oak plank Causeways
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < CAUSEWAYS.length; i++) {
        const cw = CAUSEWAYS[i];
        if (cw.points.length < 2) continue;
        ctx.beginPath();
        for (let j = 0; j < cw.points.length; j++) {
          const [sx, sy] = toScreen(cw.points[j][0], cw.points[j][1]);
          if (j === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = '#120e0a';
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.strokeStyle = '#8e6a40';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Stone Arch Bridges
      ctx.fillStyle = '#9a9181';
      ctx.strokeStyle = '#111517';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < BRIDGES.length; i++) {
        const b = BRIDGES[i];
        const [x1, y1] = toScreen(b.minX, b.minZ);
        const [x2, y2] = toScreen(b.maxX, b.maxZ);
        const w = Math.max(3, x2 - x1);
        const h = Math.max(3, y2 - y1);
        if (Math.hypot((x1 + x2) * 0.5 - half, (y1 + y2) * 0.5 - half) > half + 8) continue;
        ctx.fillRect(x1, y1, w, h);
        ctx.strokeRect(x1, y1, w, h);
      }

      // All 4 Wooden Piers
      ctx.fillStyle = '#8a6842';
      ctx.strokeStyle = '#111416';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < PIERS.length; i++) {
        const p = PIERS[i];
        const [x1, y1] = toScreen(p.minX, p.minZ);
        const [x2, y2] = toScreen(p.maxX, p.maxZ);
        const w = Math.max(3.2, x2 - x1);
        const h = Math.max(2.6, y2 - y1);
        if (Math.hypot((x1 + x2) * 0.5 - half, (y1 + y2) * 0.5 - half) > half + 8) continue;
        ctx.fillRect(x1, y1, w, h);
        ctx.strokeRect(x1, y1, w, h);
      }

      // Tavern (COTTAGE_WEST) warm amber square marker
      const [tx, ty] = toScreen(COTTAGE_WEST.x, COTTAGE_WEST.z);
      if (Math.hypot(tx - half, ty - half) < half - 3) {
        ctx.fillStyle = '#e0913d';
        ctx.strokeStyle = '#090b0d';
        ctx.lineWidth = 1.1;
        ctx.fillRect(tx - 2.8, ty - 2.8, 5.6, 5.6);
        ctx.strokeRect(tx - 2.8, ty - 2.8, 5.6, 5.6);
      }

      // Unread Lore Steles (all 10)
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (store.readSteles.includes(st.id)) continue;
        const [sx, sy] = toScreen(st.x, st.z);
        if (Math.hypot(sx - half, sy - half) > half - 3) continue;
        ctx.fillStyle = '#9ce3dc';
        ctx.strokeStyle = '#070a0c';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Discoverable Calvaires (4)
      for (let i = 0; i < DISCOVERABLE_CALVAIRES.length; i++) {
        const cal = DISCOVERABLE_CALVAIRES[i];
        const [cx, cy] = toScreen(cal.x, cal.z);
        if (Math.hypot(cx - half, cy - half) > half - 3) continue;
        const found = store.discoveredFastTravel.includes(cal.id);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = found ? '#c89b4b' : '#586266';
        ctx.strokeStyle = found ? '#f0d8a0' : '#090b0d';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
        ctx.strokeRect(-2.6, -2.6, 5.2, 5.2);
        ctx.restore();
      }

      // Katell / Hamlet Hearth marker
      const [kx, ky] = toScreen(WORLD_LANDMARKS.katellPos.x, WORLD_LANDMARKS.katellPos.z);
      if (Math.hypot(kx - half, ky - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(kx, ky, 2.9, 0, Math.PI * 2);
        ctx.fillStyle = '#e89c38';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = '#090b0d';
        ctx.stroke();
      }

      // Barrow Tumulus portal marker
      const [barX, barY] = toScreen(
        WORLD_LANDMARKS.barrowTumulus.x,
        WORLD_LANDMARKS.barrowTumulus.z
      );
      if (Math.hypot(barX - half, barY - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(barX, barY, 3.2, 0, Math.PI * 2);
        ctx.strokeStyle = store.barrowCleared ? '#c89b4b' : '#5ccbc2';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Menhir Runique marker (diamond)
      const [mx, my] = toScreen(WORLD_LANDMARKS.menhir.x, WORLD_LANDMARKS.menhir.z);
      if (Math.hypot(mx - half, my - half) < half - 3) {
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = store.menhirActivated ? '#c89b4b' : '#5ccbc2';
        ctx.strokeStyle = '#080b0d';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-2.9, -2.9, 5.8, 5.8);
        ctx.strokeRect(-2.9, -2.9, 5.8, 5.8);
        ctx.restore();
      }

      // Regional Encounter Shrines (Pen-Hir, Yeun Elez, Roc'h Ruz)
      const regionalShrines = [
        {
          x: WORLD_LANDMARKS.penHirEncounter.x,
          z: WORLD_LANDMARKS.penHirEncounter.z,
          cleared: store.penHirCleared,
        },
        {
          x: WORLD_LANDMARKS.yeunEncounter.x,
          z: WORLD_LANDMARKS.yeunEncounter.z,
          cleared: store.yeunElezCleared,
        },
        {
          x: WORLD_LANDMARKS.rochRuzEncounter.x,
          z: WORLD_LANDMARKS.rochRuzEncounter.z,
          cleared: store.rochRuzCleared,
        },
      ];
      for (let i = 0; i < regionalShrines.length; i++) {
        const sh = regionalShrines[i];
        const [rx, ry] = toScreen(sh.x, sh.z);
        if (Math.hypot(rx - half, ry - half) > half - 3) continue;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = sh.cleared ? '#c89b4b' : '#d95b5b';
        ctx.strokeStyle = '#080a0c';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-3, -3, 6, 6);
        ctx.strokeRect(-3, -3, 6, 6);
        ctx.restore();
      }

      // Spectral Breach Dolmen marker
      const [bx, by] = toScreen(
        WORLD_LANDMARKS.spectralBreach.x,
        WORLD_LANDMARKS.spectralBreach.z
      );
      if (Math.hypot(bx - half, by - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(bx, by, 3.1, 0, Math.PI * 2);
        ctx.strokeStyle = '#5ccbc2';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      // Wayside Cursed Stones & Small Dolmens (8)
      for (let i = 0; i < WAYSIDE_SITES.length; i++) {
        const ws = WAYSIDE_SITES[i];
        const [wx, wy] = toScreen(ws.x, ws.z);
        if (Math.hypot(wx - half, wy - half) > half - 3) continue;
        const purified = store.purifiedWaysides.includes(ws.id);
        ctx.beginPath();
        ctx.arc(wx, wy, purified ? 2.4 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = purified ? '#9b9652' : '#9c6ae8';
        ctx.fill();
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = purified ? '#d9c98e' : '#64e6de';
        ctx.stroke();
      }

      // Yann / Chapel lantern marker
      const [yx, yy] = toScreen(WORLD_LANDMARKS.yannPos.x, WORLD_LANDMARKS.yannPos.z);
      if (Math.hypot(yx - half, yy - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(yx, yy, 2.9, 0, Math.PI * 2);
        ctx.fillStyle = '#c89b4b';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = '#090b0d';
        ctx.stroke();
      }

      // Open Sea Gate beacons
      const [gx, gy] = toScreen(
        WORLD_LANDMARKS.openSeaGate.x,
        WORLD_LANDMARKS.openSeaGate.z
      );
      if (Math.hypot(gx - half, gy - half) < half - 3) {
        ctx.fillStyle = store.openSeaUnlocked ? '#5ccbc2' : 'rgba(130, 148, 152, 0.7)';
        ctx.beginPath();
        ctx.arc(gx - 3.2, gy, 1.9, 0, Math.PI * 2);
        ctx.arc(gx + 3.2, gy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Boat marker (when on foot)
      if (store.mode !== 'BOAT') {
        const [boatX, boatY] = toScreen(runtimeState.boat.x, runtimeState.boat.z);
        if (Math.hypot(boatX - half, boatY - half) < half - 3) {
          ctx.save();
          ctx.translate(boatX, boatY);
          ctx.rotate(-runtimeState.boat.yaw);
          ctx.fillStyle = '#b48d53';
          ctx.strokeStyle = '#090c0e';
          ctx.lineWidth = 1;
          ctx.fillRect(-2.2, -3.8, 4.4, 7.6);
          ctx.strokeRect(-2.2, -3.8, 4.4, 7.6);
          ctx.restore();
        }
      }

      // Camera view cone centered on player
      const camYaw = runtimeState.camera.yaw;
      const camAngle = Math.atan2(-Math.cos(camYaw), -Math.sin(camYaw));
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.arc(half, half, 18, camAngle - 0.42, camAngle + 0.42);
      ctx.closePath();
      ctx.fillStyle = 'rgba(224, 214, 190, 0.2)';
      ctx.fill();

      // Player directional arrow at center
      const fwdAngle = Math.atan2(-Math.cos(actorYaw), -Math.sin(actorYaw));
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(fwdAngle);
      ctx.beginPath();
      ctx.moveTo(5.8, 0);
      ctx.lineTo(-4.0, -3.6);
      ctx.lineTo(-2.1, 0);
      ctx.lineTo(-4.0, 3.6);
      ctx.closePath();
      ctx.fillStyle = '#ece3d0';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#080a0c';
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    };

    draw();
    const timer = window.setInterval(draw, 84);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      img.onload = null;
      img.onerror = null;
      mapImageRef.current = null;
      mapReadyRef.current = false;
    };
  }, []);

  const { glyph } = useInputPrompts();

  return (
    <button
      type="button"
      onClick={() => {
        soundEngine.playUiClick();
        toggleWorldMap();
      }}
      className="relative w-[108px] h-[108px] shrink-0 rounded-full border-[3px] border-[#3d4447] hover:border-[#c89b4b]/80 ring-2 ring-[#07090b] shadow-[0_6px_18px_rgba(0,0,0,0.85),inset_0_0_12px_rgba(0,0,0,0.75)] bg-[#141c1f] transition-colors cursor-pointer focus:outline-none focus:ring-[#c89b4b]/60"
      title={`Ouvrir la Carte du Finistère [${glyph('map')}] (Nord en haut)`}
      aria-label="Ouvrir la Carte du Finistère"
    >
      <canvas
        ref={canvasRef}
        width={MINIMAP_SIZE}
        height={MINIMAP_SIZE}
        className="w-full h-full rounded-full block"
      />
      <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 px-1.5 py-[1px] bg-[#14181b] border border-[#525a5d] text-[8px] font-serif font-bold tracking-widest text-[#c89b4b] shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
        N
      </div>
      <div className="pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 py-[0.5px] bg-[#14181b] border border-[#525a5d]/90 text-[7.5px] font-sans font-semibold tracking-wider text-[#dfd6c3]/85 shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
        [{glyph('map')}]
      </div>
      <div className="pointer-events-none absolute inset-[3px] rounded-full border border-[#d6ccb4]/15" />
    </button>
  );
};

function getTutorialCard(
  id: TutorialId,
  glyph: (action: InputAction) => string,
  isGamepad: boolean
): { title: string; body: string; keys: Array<{ key: string; label: string }> } {
  switch (id) {
    case 'movement':
      return {
        title: 'Premiers pas sur la lande',
        body: isGamepad
          ? 'Déplacez-vous dans Ker-Ys et orientez la caméra vers le chemin du Nord.'
          : 'Marchez vers le Nord ou cliquez la scène pour orienter la caméra libre.',
        keys: [
          { key: glyph('move'), label: 'Marcher' },
          { key: glyph('sprint'), label: 'Courir' },
          { key: glyph('camera'), label: 'Caméra' },
        ],
      };
    case 'interact':
      return {
        title: 'Rencontres & Stèles',
        body: 'Approchez les villageois, les stèles anciennes, les autels ou le tableau d’avis.',
        keys: [
          { key: glyph('interact'), label: 'Interagir' },
          { key: glyph('lantern'), label: 'Lanterne' },
          { key: glyph('map'), label: 'Carte' },
        ],
      };
    case 'cidre':
      return {
        title: 'Provisions de route',
        body: 'Votre vitalité persiste hors combat. Buvez un Cidre de Ker-Ys ou reposez-vous près d’un foyer.',
        keys: [
          { key: glyph('cidre'), label: 'Boire un Cidre' },
          { key: glyph('logbook'), label: 'Carnet' },
        ],
      };
    case 'boat':
      return {
        title: 'Navigation dans la houle',
        body: 'Souquez lorsque l’aiguille traverse la zone dorée et écopez si la cale se remplit.',
        keys: [
          { key: glyph('row'), label: 'Souquer' },
          { key: glyph('bail'), label: 'Écoper' },
          { key: glyph('interact'), label: 'Accoster' },
        ],
      };
    case 'combat_defense':
      return {
        title: 'Défense & Parade Runique',
        body: 'Esquivez toute attaque dans la zone cyan ; parez les attaques dorées pour contre-attaquer.',
        keys: [
          { key: glyph('dodge'), label: 'Esquive' },
          { key: glyph('parry'), label: 'Parade' },
        ],
      };
  }
}

function ClassCrestIcon({ id }: { id: ClassId }) {
  switch (id) {
    case 'garde-menhir':
      return <Shield className="w-4 h-4 text-[#5ccbc2]" />;
    case 'passeur-ecume':
      return <Anchor className="w-4 h-4 text-[#8eb2bd]" />;
    case 'barde-tisseur':
      return <Feather className="w-4 h-4 text-[#c89b4b]" />;
    case 'ombrier-yeun':
      return <Sparkles className="w-4 h-4 text-[#6ba892]" />;
  }
}

export const DiegeticHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const screenPhase = useGameStore((s) => s.screenPhase);
  const endingClimaxActive = useGameStore((s) => s.endingClimaxActive);
  const trueEndingArmed = useGameStore((s) => s.trueEndingArmed);
  const activeTutorialId = useGameStore((s) => s.activeTutorialId);
  const dismissActiveTutorial = useGameStore((s) => s.dismissActiveTutorial);
  const skipOpeningPan = useGameStore((s) => s.skipOpeningPan);
  const skipEndingClimax = useGameStore((s) => s.skipEndingClimax);

  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const stamina = useGameStore((s) => s.stamina);
  const maxStamina = useGameStore((s) => s.maxStamina);
  const lanternOn = useGameStore((s) => s.lanternOn);
  const spellReadyRatio = useGameStore((s) => s.spellReadyRatio);
  const counterWindowActive = useGameStore((s) => s.counterWindowActive);
  const veilVisionActive = useGameStore((s) => s.veilVisionActive);

  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const wraithsSpawned = useGameStore((s) => s.wraithsSpawned);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const activeWraithCount = useGameStore((s) => s.activeWraithCount);
  const arrivedByBoat = useGameStore((s) => s.arrivedByBoat);
  const openSeaUnlocked = useGameStore((s) => s.openSeaUnlocked);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const relics = useGameStore((s) => s.relics);
  const xp = useGameStore((s) => s.xp);
  const rank = useGameStore((s) => s.rank);
  const consumables = useGameStore((s) => s.consumables);
  const activeRankUpBanner = useGameStore((s) => s.activeRankUpBanner);
  const useExplorationCidre = useGameStore((s) => s.useExplorationCidre);
  const activeRegionBanner = useGameStore((s) => s.activeRegionBanner);

  const boatSpeedKnots = useGameStore((s) => s.boatSpeedKnots);
  const boatWaterPct = useGameStore((s) => s.boatWaterPct);
  const boatRowFeedback = useGameStore((s) => s.boatRowFeedback);
  const boatSwellPhase = useGameStore((s) => s.boatSwellPhase);

  const interactPrompt = useGameStore((s) => s.interactPrompt);
  const logbookCount = useGameStore((s) => s.logbook.length);
  const toasts = useGameStore((s) => s.toasts);
  const pointerLocked = useGameStore((s) => s.pointerLocked);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const musicMuted = useGameStore((s) => s.musicMuted);

  const toggleLogbook = useGameStore((s) => s.toggleLogbook);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleLantern = useGameStore((s) => s.toggleLantern);

  const { glyph, isGamepad } = useInputPrompts();

  const [regionBannerVisible, setRegionBannerVisible] = useState(false);
  const [rankUpVisible, setRankUpVisible] = useState(false);
  const [isInland, setIsInland] = useState(() => runtimeState.player.z > 42);
  const [currentRegion, setCurrentRegion] = useState<WorldRegionId>(() =>
    getWorldRegion(runtimeState.player.x, runtimeState.player.z)
  );
  const [seaWhirlpoolActive, setSeaWhirlpoolActive] = useState(false);
  const [seaFogActive, setSeaFogActive] = useState(false);

  // Sync inland, region & V15 sea hazard flags softly (~4 Hz) so HUD updates cleanly across Finistère
  useEffect(() => {
    const timer = window.setInterval(() => {
      const store = useGameStore.getState();
      const actorX = store.mode === 'BOAT' ? runtimeState.boat.x : runtimeState.player.x;
      const actorZ = store.mode === 'BOAT' ? runtimeState.boat.z : runtimeState.player.z;
      const inland = actorZ > 42;
      const reg = getWorldRegion(actorX, actorZ);
      const whirl = store.mode === 'BOAT' && runtimeState.seaWhirlpoolStrength > 0.08;
      const fog = store.mode === 'BOAT' && runtimeState.seaFogDensity > 0.15;
      setIsInland((prev) => (prev === inland ? prev : inland));
      setCurrentRegion((prev) => (prev === reg ? prev : reg));
      setSeaWhirlpoolActive((prev) => (prev === whirl ? prev : whirl));
      setSeaFogActive((prev) => (prev === fog ? prev : fog));
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  // Dark Souls-style Region Discovery Banner auto-fade (~3.4s)
  const regionSeq = activeRegionBanner?.seq ?? 0;
  useEffect(() => {
    if (!regionSeq) {
      setRegionBannerVisible(false);
      return;
    }
    setRegionBannerVisible(true);
    const timer = window.setTimeout(() => {
      setRegionBannerVisible(false);
    }, 3400);
    return () => window.clearTimeout(timer);
  }, [regionSeq]);

  // Rank-Up celebration banner auto-fade (~3.8s)
  const rankUpSeq = activeRankUpBanner?.seq ?? 0;
  useEffect(() => {
    if (!rankUpSeq) {
      setRankUpVisible(false);
      return;
    }
    setRankUpVisible(true);
    const timer = window.setTimeout(() => {
      setRankUpVisible(false);
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [rankUpSeq]);

  const cls = CHARACTER_CLASSES[classId];
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (stamina / Math.max(1, maxStamina)) * 100));
  const spellReady = spellReadyRatio >= 0.99;
  const rankInfo = getRankProgress(xp);
  const cidreCount = consumables.cidre_ker_ys ?? 0;
  const canUseCidre = mode === 'FOOT' && hp < maxHp && cidreCount > 0;

  // Dynamic Finistère Open World & Cove Vertical Slice Objective Tracker
  const sealsCount =
    (penHirCleared ? 1 : 0) + (yeunElezCleared ? 1 : 0) + (rochRuzCleared ? 1 : 0);
  const allSealsCleared = sealsCount >= 3;

  let currentObjective = '';
  let objectiveSub = '';
  if (allSealsCleared && !braspartsBellRung) {
    currentObjective = 'Mont Saint-Michel de Brasparts — Sonner la Cloche du Sanctuaire';
    objectiveSub = 'Les 3 sceaux du Finistère sont brisés · Faites retentir l’airain pour fendre le Voile';
  } else if (braspartsBellRung && openSeaUnlocked) {
    currentObjective = 'Passe du Large — Fin Véritable';
    objectiveSub = 'Reprenez la barque vers le Nord : le glas de Brasparts a déchiré le Voile d’Ys';
  } else if (currentRegion === 'pen_hir' && !penHirCleared) {
    currentObjective = 'Briser le gardien de la Pointe de Pen-Hir';
    objectiveSub = 'Longez la falaise face aux Tas de Pois ou rejoignez la cale en barque';
  } else if (currentRegion === 'pen_hir') {
    currentObjective = 'Pointe de Pen-Hir pacifiée — Explorer le Finistère';
    objectiveSub = `Utilisez la Carte [${glyph('map')}] pour voyager ou longez la côte vers Crozon`;
  } else if (currentRegion === 'yeun_elez' && !yeunElezCleared) {
    currentObjective = 'Purifier le Gouffre du Youdig au cœur du Yeun Elez';
    objectiveSub = 'Suivez les passerelles de chêne vers l’îlot central de la tourbière';
  } else if (currentRegion === 'yeun_elez') {
    currentObjective = 'Marais du Yeun Elez apaisé — Cap vers les crêtes';
    objectiveSub = `La passerelle est mène vers Roc’h Ruz ; Carte [${glyph('map')}] pour le voyage rapide`;
  } else if (currentRegion === 'brasparts') {
    currentObjective = 'Veiller sur le Mont Saint-Michel de Brasparts';
    objectiveSub = braspartsBellRung
      ? 'L’écho de la cloche résonne encore · Cap vers la Crique de Crozon'
      : `Parlez à Frère Ronan · ${sealsCount}/3 sceaux brisés avant de sonner la cloche`;
  } else if (currentRegion === 'roch_ruz' && !rochRuzCleared) {
    currentObjective = 'Affronter la Vigie au sommet de Roc’h Ruz';
    objectiveSub = 'Grimpez les crêtes de quartzite des Monts d’Arrée';
  } else if (currentRegion === 'roch_ruz') {
    currentObjective = 'Crêtes de Roc’h Ruz conquises — Tout le Finistère veille';
    objectiveSub = `Ouvrez la Carte [${glyph('map')}] pour regagner la Crique de Crozon ou vos amers`;
  } else if (!menhirActivated && isInland) {
    currentObjective = 'Gagner la Crique de Crozon au Nord (ou parler à Katell)';
    objectiveSub = 'Suivez le chemin de terre par le Pont du Ruisseau et le Tumulus des Landes';
  } else if (!menhirActivated) {
    currentObjective = 'Explorer la crique & réveiller le Menhir Runique';
    objectiveSub = 'Suivez le sentier ouest jusqu’au promontoire de granit';
  } else if (wraithsSpawned && !banishedWraiths && activeWraithCount > 0) {
    currentObjective = 'Vaincre le Sonneur Englouti & les Spectres';
    objectiveSub = `Retournez au Menhir [${glyph('interact')}] sur le promontoire pour affronter le Sonneur`;
  } else if (!arrivedByBoat) {
    currentObjective = 'Traverser la crique en barque jusqu’à la Chapelle';
    objectiveSub = 'Embarquez au ponton sud et ramez au rythme de la houle vers le nord-est';
  } else if (!openSeaUnlocked) {
    currentObjective = 'Convaincre Yann le Veilleur d’ouvrir la Passe du Large';
    objectiveSub = 'Parlez à Yann devant la chapelle et explorez la nef éclairée à la bougie';
  } else {
    currentObjective = 'Prendre la mer vers le Nord au-delà des balises';
    objectiveSub = `Franchissez la Passe du Large · Optionnel : ${sealsCount}/3 sceaux pour la Fin Véritable`;
  }

  const relicRowBonus = relics.includes('compas_amers') ? 1.25 : 1.0;
  const targetHalfWidthPct = Math.min(
    32,
    Math.max(11, 14 * cls.stats.rowingTolerance * relicRowBonus)
  );
  const swellPosPct = ((boatSwellPhase % 1) + 1) % 1;
  const distFromCenter = Math.abs(swellPosPct - 0.5) * 100;
  const inSweetSpot = distFromCenter <= targetHalfWidthPct;

  // Cinematic narrative letterbox during Opening Camera Pan (Hameau de Ker-Ys)
  if (screenPhase === 'opening_pan') {
    return (
      <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between select-none">
        <div className="h-10 md:h-12 w-full bg-[#040608] border-b border-[#c89b4b]/40" />
        <div className="flex flex-col items-center gap-3 pb-6 px-4">
          <div className="px-8 md:px-12 py-3 bg-gradient-to-r from-transparent via-[#070a0c]/90 to-transparent text-center max-w-2xl">
            <div className="flex items-center justify-center gap-2 mb-1">
              <div className="h-[1px] w-14 bg-gradient-to-r from-transparent to-[#c89b4b]/80" />
              <Compass className="w-3.5 h-3.5 text-[#c89b4b]" />
              <div className="h-[1px] w-14 bg-gradient-to-l from-transparent to-[#c89b4b]/80" />
            </div>
            <div className="font-serif text-base md:text-2xl font-extrabold uppercase tracking-[0.2em] text-[#f0e4c8] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
              Hameau de Ker-Ys · Crique de Crozon
            </div>
            <p className="mt-1 font-body italic text-xs md:text-sm text-[#d8cfbe]/90 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              La pluie d&apos;équinoxe couvre les landes du Finistère. Au nord du ruisseau, le
              menhir de la crique vibre au rythme du glas englouti d&apos;Ys…
            </p>
            <div className="mt-1.5 h-[1px] w-full bg-gradient-to-r from-transparent via-[#c89b4b]/65 to-transparent" />
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              skipOpeningPan();
            }}
            className="pointer-events-auto bd-button px-3.5 py-1 bg-[#0b0e10]/90 hover:bg-[#171e22] text-[11px] font-sans uppercase tracking-wider text-[#e6dcc8]/90 border-[#485256]"
          >
            [{glyph('skip')}] Passer
          </button>
        </div>
        <div className="h-10 md:h-12 w-full bg-[#040608] border-t border-[#c89b4b]/40" />
      </div>
    );
  }

  // Cinematic narrative letterbox during Passe du Large Ending Climax
  if (endingClimaxActive) {
    const isGoldenTrueEnding = trueEndingArmed || braspartsBellRung;
    return (
      <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between select-none">
        <div
          className={`h-11 md:h-14 w-full bg-[#040608] border-b ${
            isGoldenTrueEnding ? 'border-[#e6c47c]/75' : 'border-[#5ccbc2]/50'
          }`}
        />
        <div className="flex flex-col items-center gap-3 pb-6 px-4">
          <div className="px-8 md:px-12 py-3 bg-gradient-to-r from-transparent via-[#070a0d]/90 to-transparent text-center max-w-4xl">
            <div className="flex items-center justify-center gap-2 mb-1">
              <div
                className={`h-[1px] w-16 bg-gradient-to-r from-transparent ${
                  isGoldenTrueEnding ? 'to-[#e6c47c]/90' : 'to-[#5ccbc2]/85'
                }`}
              />
              <div
                className={`w-2.5 h-2.5 rotate-45 border border-black ${
                  isGoldenTrueEnding
                    ? 'bg-[#f2d68d] shadow-[0_0_12px_rgba(242,214,141,0.9)]'
                    : 'bg-[#5ccbc2] shadow-[0_0_10px_rgba(92,203,194,0.85)]'
                }`}
              />
              <div
                className={`h-[1px] w-16 bg-gradient-to-l from-transparent ${
                  isGoldenTrueEnding ? 'to-[#e6c47c]/90' : 'to-[#5ccbc2]/85'
                }`}
              />
            </div>
            <div
              className={`font-serif text-base md:text-xl font-extrabold uppercase tracking-[0.16em] drop-shadow-[0_2px_10px_rgba(0,0,0,0.98)] ${
                isGoldenTrueEnding ? 'text-[#f5dda0]' : 'text-[#e6dcc8]'
              }`}
            >
              {isGoldenTrueEnding
                ? '«\u00a0PASSE DU LARGE — FIN VÉRITABLE\u00a0: LE VOILE DÉCHIRÉ\u00a0»'
                : "«\u00a0LA PASSE DU LARGE — CAP SUR LES FLÈCHES D'YS\u00a0»"}
            </div>
            <p
              className={`mt-1 font-body italic text-xs md:text-sm drop-shadow-[0_2px_6px_rgba(0,0,0,0.98)] ${
                isGoldenTrueEnding ? 'text-[#f2d68d]/95' : 'text-[#9ce3dc]/90'
              }`}
            >
              {isGoldenTrueEnding
                ? "Les nuées s'ouvrent dans un rayon d'or sur l'Iroise ; l'airain de Brasparts guide votre étrave au-delà du Voile."
                : "Votre barque franchit les balises embrasées de Crozon tandis que les flèches englouties d'Ys s'éveillent à l'horizon."}
            </p>
            <div
              className={`mt-1.5 h-[1px] w-full bg-gradient-to-r from-transparent ${
                isGoldenTrueEnding ? 'via-[#e6c47c]/80' : 'via-[#5ccbc2]/70'
              } to-transparent`}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              skipEndingClimax();
            }}
            className="pointer-events-auto bd-button px-3.5 py-1 bg-[#0b0e10]/90 hover:bg-[#171e22] text-[11px] font-sans uppercase tracking-wider text-[#e6dcc8]/90 border-[#485256]"
          >
            [{glyph('skip')}] Passer
          </button>
        </div>
        <div
          className={`h-11 md:h-14 w-full bg-[#040608] border-t ${
            isGoldenTrueEnding ? 'border-[#e6c47c]/75' : 'border-[#5ccbc2]/50'
          }`}
        />
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 md:p-4">
      {/* RANK-UP CELEBRATION BANNER */}
      {(mode === 'FOOT' || mode === 'BOAT') && activeRankUpBanner && (
        <div
          key={`rankup-${activeRankUpBanner.seq}`}
          className={`pointer-events-none fixed left-1/2 top-[15%] -translate-x-1/2 z-40 transition-all duration-500 ease-out ${
            rankUpVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 -translate-y-2 scale-95'
          }`}
        >
          <div className="px-8 md:px-12 py-2.5 bg-gradient-to-r from-transparent via-[#17120a]/95 to-transparent border-y border-[#c89b4b]/75 text-center shadow-[0_0_26px_rgba(200,155,75,0.45)]">
            <div className="flex items-center justify-center gap-2 text-[10px] font-sans font-extrabold uppercase tracking-[0.26em] text-[#5ccbc2]">
              <Award className="w-3.5 h-3.5 text-[#e6c47c]" />
              <span>Rang {activeRankUpBanner.rank} atteint</span>
            </div>
            <div className="font-serif text-lg md:text-2xl font-extrabold uppercase tracking-[0.18em] text-[#f2d68d] whitespace-nowrap drop-shadow-[0_2px_8px_rgba(0,0,0,0.98)]">
              {activeRankUpBanner.title}
            </div>
            <div className="text-xs font-body italic text-[#ece3d0]/90">
              {activeRankUpBanner.subtitle}
            </div>
          </div>
        </div>
      )}

      {/* DARK SOULS-STYLE REGION DISCOVERY BANNER */}
      {(mode === 'FOOT' || mode === 'BOAT') && activeRegionBanner && (
        <div
          key={activeRegionBanner.seq}
          className={`pointer-events-none fixed left-1/2 top-[26%] -translate-x-1/2 z-30 transition-all duration-700 ease-out ${
            regionBannerVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 -translate-y-3 scale-95'
          }`}
        >
          <div className="px-10 md:px-16 py-3 bg-gradient-to-r from-transparent via-[#07090b]/80 to-transparent text-center">
            <div className="flex items-center justify-center gap-2.5 mb-1.5">
              <div className="h-[1px] w-16 md:w-28 bg-gradient-to-r from-transparent to-[#c89b4b]/80" />
              <div className="w-2 h-2 rotate-45 bg-[#c89b4b] border border-black shadow-[0_0_8px_rgba(200,155,75,0.65)]" />
              <div className="h-[1px] w-16 md:w-28 bg-gradient-to-l from-transparent to-[#c89b4b]/80" />
            </div>
            <div className="font-serif text-xl md:text-3xl font-extrabold uppercase tracking-[0.26em] text-[#e6c47c] whitespace-nowrap drop-shadow-[0_3px_10px_rgba(0,0,0,0.98)]">
              « {activeRegionBanner.title} »
            </div>
            <div className="mt-1 font-body italic text-xs md:text-sm tracking-wide text-[#dfd6c3]/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              {activeRegionBanner.subtitle}
            </div>
            <div className="mt-1.5 h-[1px] w-full bg-gradient-to-r from-transparent via-[#c89b4b]/65 to-transparent" />
          </div>
        </div>
      )}

      {/* TOP BAR */}
      <div className="flex items-start justify-between gap-3">
        {/* TOP-LEFT: Sleek Minimalist Soulsborne / GIF-Inspired Weathered Iron Vitals */}
        <div className="pointer-events-auto flex flex-col gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="relative w-10 h-10 shrink-0 rotate-45 bg-[#12171a]/95 border-2 border-[#4d5457] ring-2 ring-[#07090b] shadow-[0_4px_12px_rgba(0,0,0,0.85)] flex items-center justify-center"
              title={`${cls.name} — ${cls.subtitle}`}
            >
              <div className="-rotate-45 flex items-center justify-center">
                <ClassCrestIcon id={classId} />
              </div>
              <div className="pointer-events-none absolute inset-[2px] border border-[#c89b4b]/25" />
            </div>

            <div className="flex flex-col gap-1">
              {/* Blood-Crimson Vitality Bar */}
              <div className="flex items-center gap-2">
                <div
                  className="relative w-[178px] sm:w-[208px] h-[10px] bg-[#0b0d0f]/95 border border-[#4a5154] ring-1 ring-[#060809] shadow-[0_2px_8px_rgba(0,0,0,0.85)] overflow-hidden"
                  style={{ clipPath: 'polygon(0 0, 100% 0, 97.5% 100%, 0 100%)' }}
                  title={`Vitalité : ${Math.round(hp)} / ${maxHp}`}
                >
                  <div
                    className="h-full bg-gradient-to-r from-[#4b1111] via-[#832020] to-[#a92e28] transition-all duration-150"
                    style={{ width: `${hpPct}%` }}
                  />
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-white/10" />
                </div>
                <span className="text-[10px] font-sans font-semibold tabular-nums text-[#d8cfbe]/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                  {Math.round(hp)}
                </span>
              </div>

              {/* Muted Moss-Gold Stamina Bar */}
              <div className="flex items-center gap-2">
                <div
                  className="relative w-[142px] sm:w-[166px] h-[7px] bg-[#0b0d0f]/95 border border-[#434a4c] ring-1 ring-[#060809] shadow-[0_2px_6px_rgba(0,0,0,0.8)] overflow-hidden"
                  style={{ clipPath: 'polygon(0 0, 100% 0, 97.5% 100%, 0 100%)' }}
                  title={`Souffle : ${Math.round(stamina)} / ${maxStamina}`}
                >
                  <div
                    className="h-full bg-gradient-to-r from-[#3f4f24] via-[#667234] to-[#8f8942] transition-all duration-100"
                    style={{ width: `${stamPct}%` }}
                  />
                </div>
                <span className="text-[9px] font-sans uppercase tracking-wider text-[#b9b2a1]/65 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                  {mode === 'BOAT' ? 'En Mer' : 'À Pied'}
                </span>
              </div>

              {/* Thin XP Bar */}
              <div
                className="flex items-center gap-2"
                title={
                  rankInfo.nextRankXp !== null
                    ? `Expérience : ${xp} / ${rankInfo.nextRankXp} XP (Rang ${rank}/${MAX_RANK})`
                    : `Expérience : ${xp} XP (Rang max ${MAX_RANK})`
                }
              >
                <div className="relative w-[142px] sm:w-[166px] h-[3px] bg-[#090c0e]/90 border border-[#323a3d] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#8b6826] via-[#c89b4b] to-[#5ccbc2] transition-all duration-300"
                    style={{
                      width: `${Math.max(3, Math.min(100, rankInfo.progressRatio * 100))}%`,
                    }}
                  />
                </div>
                <span className="text-[8.5px] font-sans font-bold uppercase tracking-wider text-[#e6c47c]/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                  {rankInfo.nextRankXp !== null ? `${xp}/${rankInfo.nextRankXp} XP` : 'MAX'}
                </span>
              </div>

              {/* Compact Class Name + Rang Badge + Weathered Iron [R], [F], [C] & Relics Pips */}
              <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                <span className="font-serif text-[11px] font-semibold tracking-wide text-[#e0d7c5]/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                  {cls.name}
                </span>

                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-[1px] bg-[#21190c]/95 border border-[#c89b4b]/70 text-[9.5px] font-sans font-extrabold uppercase text-[#f0d388] tabular-nums shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                  title={`Rang ${rank}/${MAX_RANK} · +8% PV / +6% ATQ par rang`}
                >
                  <Award className="w-2.5 h-2.5 text-[#c89b4b]" />
                  Rang {rank}
                </span>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    toggleLantern();
                  }}
                  title={`Allumer / éteindre la lanterne [${glyph('lantern')}]`}
                  className={`px-1.5 py-[2px] border text-[10px] font-sans flex items-center gap-1 transition-colors ${
                    lanternOn
                      ? 'bg-[#1a150e]/90 border-[#c89b4b]/60 text-[#c89b4b]'
                      : 'bg-[#0b0e10]/75 border-[#383f42] text-[#a9a396]/50'
                  }`}
                >
                  <Flame className="w-3 h-3" />
                  <span>[{glyph('lantern')}]</span>
                </button>

                <button
                  type="button"
                  disabled={!canUseCidre}
                  onClick={() => {
                    if (!canUseCidre) return;
                    useExplorationCidre();
                  }}
                  title={`${CONSUMABLES_CATALOG.cidre_ker_ys.name} [${glyph('cidre')}] — ${CONSUMABLES_CATALOG.cidre_ker_ys.description}`}
                  className={`px-1.5 py-[2px] border text-[10px] font-sans flex items-center gap-1 transition-colors ${
                    canUseCidre
                      ? 'bg-[#22190c]/95 hover:bg-[#312310] border-[#c89b4b]/75 text-[#f0d388]'
                      : 'bg-[#0b0e10]/75 border-[#383f42] text-[#a9a396]/50 cursor-not-allowed'
                  }`}
                >
                  <FlaskConical className="w-3 h-3 shrink-0" />
                  <span className="tabular-nums">
                    [{glyph('cidre')}] Cidre ({cidreCount})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    toggleLogbook(true);
                  }}
                  title="Reliques d'Ys découvertes (ouvrir le Carnet)"
                  className={`px-1.5 py-[2px] border text-[10px] font-sans flex items-center gap-1 transition-colors ${
                    relics.length > 0
                      ? 'bg-[#1b150c]/90 border-[#c89b4b]/65 text-[#e6c47c]'
                      : 'bg-[#0b0e10]/75 border-[#383f42] text-[#a9a396]/65 hover:text-[#c89b4b]'
                  }`}
                >
                  <Gem className="w-3 h-3 text-[#c89b4b]" />
                  <span className="tabular-nums">
                    {relics.length}/{RELIC_LIST.length}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* V15 Compact Diegetic [R] Exploration Spell Pill (FOOT mode only) */}
          {mode === 'FOOT' && (
            <div
              title={`[${glyph('spell')}] ${cls.magicName} — Révèle les caches spectrales, brise les cairns fissurés et accorde les pierres levées`}
              className={`w-fit flex items-center gap-1.5 px-2 py-0.5 border text-[10px] font-sans shadow-[0_2px_8px_rgba(0,0,0,0.75)] transition-colors ${
                spellReady
                  ? 'bg-[#0b181b]/90 border-[#5ccbc2]/60 text-[#a4f3ec]'
                  : 'bg-[#0a0d10]/80 border-[#384044]/85 text-[#b4aea0]/65'
              }`}
            >
              <Sparkles
                className={`w-3 h-3 shrink-0 ${
                  spellReady ? 'text-[#5ccbc2]' : 'text-[#849296]/60'
                }`}
              />
              <kbd className="px-1 bg-[#070a0c] border border-[#5ccbc2]/50 text-[#e6c47c] font-bold text-[9px] leading-tight">
                {glyph('spell')}
              </kbd>
              <span className="font-serif font-semibold tracking-wide text-[#e6dcc8]">
                {cls.magicName}
              </span>
              {spellReady ? (
                <span className="inline-flex items-center gap-1 text-[9px] uppercase tracking-wider font-bold text-[#5ccbc2]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#5ccbc2]" />
                  Prêt
                </span>
              ) : (
                <span className="text-[9px] tabular-nums font-semibold text-[#c89b4b]">
                  {Math.round(spellReadyRatio * 100)}%
                </span>
              )}
            </div>
          )}

          {counterWindowActive && (
            <div className="bg-[#18140d]/90 border border-[#c89b4b]/70 px-3 py-1 text-[#c89b4b] text-xs font-serif font-bold uppercase tracking-wider flex items-center gap-2 animate-pulse">
              <Swords className="w-3.5 h-3.5" />
              <span>Parade Parfaite ! Contre-Attaque !</span>
            </div>
          )}
          {veilVisionActive && (
            <div className="bg-[#0b1618]/90 border border-[#5ccbc2]/60 px-3 py-1 text-[#5ccbc2] text-xs font-serif font-bold uppercase tracking-wider flex items-center gap-2">
              <Eye className="w-3.5 h-3.5" />
              <span>Vision du Voile d&apos;Ys active</span>
            </div>
          )}
        </div>

        {/* TOP-CENTER: Diegetic Horizontal Bearing Compass + Understated Objective Ribbon */}
        <div className="hidden md:flex flex-col items-center gap-1.5 max-w-md">
          <BearingCompass />
          <div className="hidden lg:block bg-[#0a0d0f]/75 backdrop-blur-[2px] border-y border-[#c89b4b]/25 px-4 py-1 text-center shadow-[0_4px_14px_rgba(0,0,0,0.6)]">
            <div className="font-serif text-[12.5px] font-bold text-[#e2d9c6] leading-snug">
              {currentObjective}
            </div>
            <div className="text-[10.5px] italic text-[#c9c1b0]/70 leading-tight">
              {objectiveSub}
            </div>
          </div>
        </div>

        {/* TOP-RIGHT: Clean Diegetic Action Bar (Carte, Carnet, Options) + Scrolling Circular Minimap */}
        <div className="pointer-events-auto flex items-start gap-2.5">
          <div className="flex flex-col items-end gap-1.5 pt-0.5">
            <div className="flex items-center flex-nowrap gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleWorldMap();
                }}
                className="bd-button px-2.5 py-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] text-[11px] font-sans flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={`Carte du Finistère & Voyage rapide [${glyph('map')}]`}
              >
                <Map className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0" />
                <span className="hidden sm:inline">Carte</span>
                <span className="px-1 bg-[#1e2629] border border-[#4a5458] text-[#e6c47c] font-bold text-[9px] leading-tight">
                  {glyph('map')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleLogbook();
                }}
                className="bd-button px-2.5 py-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] text-[11px] font-sans flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={`Carnet de bord & Reliques [${glyph('logbook')}]`}
              >
                <BookOpen className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                <span className="hidden sm:inline">Carnet</span>
                <span className="px-1 bg-[#c89b4b] text-[#090c0e] font-bold text-[9px] leading-tight">
                  {logbookCount}
                </span>
              </button>
            </div>

            <div className="flex items-center flex-nowrap gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleMusicMuted();
                }}
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] shrink-0"
                title={
                  musicMuted
                    ? 'Réactiver la bande-son orchestrale'
                    : 'Couper la bande-son orchestrale'
                }
              >
                <Music
                  className={`w-3.5 h-3.5 ${
                    musicMuted ? 'text-red-400/80 opacity-60' : 'text-[#c89b4b]'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleAudioMuted();
                }}
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] shrink-0"
                title={
                  audioMuted
                    ? 'Réactiver les effets & tempête'
                    : 'Couper les effets & tempête'
                }
              >
                {audioMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-red-400/80" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#cfc7b6]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleSettings();
                }}
                className="bd-button px-2 py-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] text-[11px] font-sans flex items-center gap-1 whitespace-nowrap shrink-0"
                title={`Options, Difficulté, Clavier & Sauvegarde [${glyph('settings')}]`}
              >
                <Settings className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0" />
                <span className="hidden sm:inline">Options</span>
              </button>
            </div>
          </div>

          <CoastalMinimap />
        </div>
      </div>

      {/* TOAST STACK */}
      {toasts.length > 0 && (
        <div className="fixed top-[134px] right-4 z-30 flex flex-col gap-2 max-w-sm pointer-events-none">
          {toasts.map((t) => {
            const toneClass =
              t.tone === 'cyan'
                ? 'border-[#5ccbc2]/60 text-[#9ce3dc]'
                : t.tone === 'amber'
                ? 'border-[#c89b4b]/65 text-[#dfc083]'
                : t.tone === 'danger'
                ? 'border-[#a63434]/80 text-red-200'
                : 'border-parchment/25 text-parchment';
            return (
              <div
                key={t.id}
                className={`bd-panel px-3.5 py-2 text-xs md:text-sm font-body leading-snug ${toneClass}`}
              >
                {t.text}
              </div>
            );
          })}
        </div>
      )}

      {/* BOTTOM AREA */}
      <div className="flex items-end justify-between gap-4">
        {/* BOTTOM-LEFT: Contextual First-Time Diegetic Tutorial Prompt (dismissible) */}
        <div className="pointer-events-auto hidden sm:flex flex-col gap-1.5 w-[264px]">
          {activeTutorialId ? (
            (() => {
              const card = getTutorialCard(activeTutorialId, glyph, isGamepad);
              return (
                <div className="bd-panel-parchment px-3 py-2.5 border-[#c89b4b]/65 shadow-[0_6px_18px_rgba(0,0,0,0.85)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#e6c47c]">
                      {card.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        dismissActiveTutorial();
                      }}
                      className="p-0.5 text-parchment/60 hover:text-[#e6c47c] transition-colors"
                      aria-label="Fermer l'indication"
                      title="Fermer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="font-body text-[11.5px] leading-snug text-[#dfd6c3]/85">
                    {card.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-parchment/15">
                    {card.keys.map((k) => (
                      <span
                        key={k.label}
                        className="inline-flex items-center gap-1 text-[10px] font-sans text-[#d6ccb8]/85"
                      >
                        <kbd className="px-1.5 py-[1px] bg-[#0a0d0f] border border-[#c89b4b]/55 text-[#f0d388] font-bold">
                          {k.key}
                        </kbd>
                        <span>{k.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()
          ) : (
            !pointerLocked &&
            !isGamepad && (
              <div className="px-2 py-0.5 bg-[#090c0e]/70 border border-parchment/10 text-[9.5px] font-sans text-parchment/50 w-fit">
                Clic scène : caméra libre • Clic D / Flèches : orbite
              </div>
            )
          )}
        </div>

        {/* BOTTOM-CENTER: Contextual Interact Pill, Sea Hazards & Boat Rowing Rhythm Bar */}
        <div className="flex-1 flex flex-col items-center gap-2.5 mb-1">
          {interactPrompt && (
            <div
              className={`bd-panel-parchment px-4 py-2 flex items-center gap-2.5 ${
                interactPrompt.label.startsWith('[R]')
                  ? 'border-[#5ccbc2]/70 shadow-[0_0_18px_rgba(92,203,194,0.2)]'
                  : 'border-[#c89b4b]/70 shadow-[0_0_18px_rgba(200,155,75,0.18)]'
              }`}
            >
              <span
                className={`px-2 py-0.5 font-sans font-extrabold text-xs border border-black ${
                  interactPrompt.label.startsWith('[R]')
                    ? 'bg-[#5ccbc2] text-[#090c0e]'
                    : 'bg-[#c89b4b] text-[#090c0e]'
                }`}
              >
                {interactPrompt.label.startsWith('[R]') ? glyph('spell') : glyph('interact')}
              </span>
              <div>
                <div className="font-serif text-sm font-bold text-[#eae1ce] leading-tight">
                  {interactPrompt.label}
                </div>
                {interactPrompt.sublabel && (
                  <div className="text-[11px] font-sans text-[#cfc6b4]/70">
                    {interactPrompt.sublabel}
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === 'BOAT' && (seaWhirlpoolActive || seaFogActive) && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {seaWhirlpoolActive && (
                <div className="px-3 py-1 bg-[#0a1a1f]/90 border border-[#5ccbc2]/65 text-[#9ce3dc] text-[11px] font-sans font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5 shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                  <Waves className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0" />
                  <span>Courant spectral</span>
                </div>
              )}
              {seaFogActive && (
                <div className="px-3 py-1 bg-[#11171b]/90 border border-[#9fb6be]/60 text-[#d4e0e4] text-[11px] font-sans font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5 shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                  <Eye className="w-3.5 h-3.5 text-[#9fb6be] shrink-0" />
                  <span>Banc de brume</span>
                </div>
              )}
            </div>
          )}

          {mode === 'BOAT' && (
            <div className="bd-panel px-4 py-3 w-full max-w-md space-y-2">
              <div className="flex items-center justify-between text-xs font-sans">
                <div className="flex items-center gap-1.5 text-[#c89b4b] font-semibold">
                  <Waves className="w-4 h-4" />
                  <span>Cadence de la Houle</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1 text-parchment">
                    <Anchor className="w-3.5 h-3.5 text-[#5ccbc2]" />
                    <strong>{boatSpeedKnots.toFixed(1)}</strong> nds
                  </span>
                  <span
                    className={`flex items-center gap-1 ${
                      boatWaterPct >= 45
                        ? 'text-red-400 font-bold animate-pulse'
                        : boatWaterPct > 20
                        ? 'text-[#c89b4b]'
                        : 'text-[#8eb2bd]'
                    }`}
                  >
                    <Droplets className="w-3.5 h-3.5" />
                    Cale {Math.round(boatWaterPct)}%
                  </span>
                </div>
              </div>

              <div className="relative h-4 w-full bg-[#090c0e] border border-[#3e4649] overflow-hidden">
                <div
                  className={`absolute top-0 bottom-0 transition-colors ${
                    inSweetSpot ? 'bg-[#5ccbc2]/45' : 'bg-[#c89b4b]/25'
                  } border-x border-[#c89b4b]/65`}
                  style={{
                    left: `${50 - targetHalfWidthPct}%`,
                    width: `${targetHalfWidthPct * 2}%`,
                  }}
                />
                <div className="absolute top-0 bottom-0 left-1/2 w-[2px] bg-parchment/55 -translate-x-1/2" />
                <div
                  className={`absolute top-0 bottom-0 w-2.5 -translate-x-1/2 border border-black ${
                    inSweetSpot
                      ? 'bg-[#5ccbc2] shadow-[0_0_8px_#5ccbc2]'
                      : 'bg-[#e3dac6]'
                  }`}
                  style={{ left: `${swellPosPct * 100}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] font-sans">
                <span className="text-parchment/75">
                  <kbd className="px-1.5 py-0.5 bg-[#090c0e] border border-parchment/25 text-[#c89b4b] font-bold">
                    {glyph('row')}
                  </kbd>{' '}
                  dans la zone dorée pour souquer
                </span>
                <div className="flex items-center gap-2">
                  {boatRowFeedback && (
                    <span
                      className={`font-bold uppercase tracking-wider ${
                        boatRowFeedback === 'perfect'
                          ? 'text-[#5ccbc2]'
                          : boatRowFeedback === 'good'
                          ? 'text-[#c89b4b]'
                          : 'text-red-400'
                      }`}
                    >
                      {boatRowFeedback === 'perfect'
                        ? 'Coup Parfait !'
                        : boatRowFeedback === 'good'
                        ? 'Bien souqué'
                        : 'Faux rythme'}
                    </span>
                  )}
                  {boatWaterPct > 20 && (
                    <span className="px-1.5 py-0.5 bg-[#122229] border border-[#5ccbc2]/50 text-[#9bd4d8] font-semibold">
                      [{glyph('bail')}] Écoper
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="hidden sm:block w-[264px]" />
      </div>
    </div>
  );
};
