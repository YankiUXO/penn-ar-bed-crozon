import React, { useEffect, useRef, useState } from 'react';
import {
  Anchor,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Droplets,
  Eye,
  Feather,
  Flame,
  Gem,
  Music,
  RefreshCw,
  Settings,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { CHARACTER_CLASSES, ClassId } from '../config/classes';
import {
  BRIDGES,
  getCreekCenterZ,
  getTerrainHeight,
  LORE_STELES,
  PIERS,
  SEA_STACKS,
  WORLD_LANDMARKS,
} from '../config/crozonWorld';
import { RELIC_LIST } from '../config/relics';
import { COTTAGE_WEST } from '../config/worldColliders';
import { soundEngine } from '../engine/audio/soundEngine';
import { runtimeState, useGameStore } from '../state/gameStore';

// Full-world scrolling minimap parameters (covers x: -85..+85, z: -72..+128 at 2px/m)
const MINIMAP_SIZE = 108;
const WORLD_MIN_X = -85;
const WORLD_MAX_X = 85;
const WORLD_MIN_Z = -72;
const WORLD_MAX_Z = 128;
const WORLD_PX_PER_M = 2;
const BAKED_W = (WORLD_MAX_X - WORLD_MIN_X) * WORLD_PX_PER_M; // 340px
const BAKED_H = (WORLD_MAX_Z - WORLD_MIN_Z) * WORLD_PX_PER_M; // 400px
const MINIMAP_VIEW_RADIUS_M = 54; // ~54m radius shown around player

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

function worldToBaked(wx: number, wz: number): [number, number] {
  return [(wx - WORLD_MIN_X) * WORLD_PX_PER_M, (wz - WORLD_MIN_Z) * WORLD_PX_PER_M];
}

function bakeFullWorldCanvas(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = BAKED_W;
  off.height = BAKED_H;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const img = ctx.createImageData(BAKED_W, BAKED_H);
  const data = img.data;

  for (let py = 0; py < BAKED_H; py++) {
    const wz = WORLD_MIN_Z + py / WORLD_PX_PER_M;
    for (let px = 0; px < BAKED_W; px++) {
      const wx = WORLD_MIN_X + px / WORLD_PX_PER_M;
      const idx = (py * BAKED_W + px) * 4;
      const h = getTerrainHeight(wx, wz);

      let r = 24;
      let g = 37;
      let b = 42;

      const isCreekWater =
        wz > 65 && wz < 82 && Math.abs(wz - getCreekCenterZ(wx)) < 2.6 && h < 6.9;

      if (wz < 28 && h <= -0.18) {
        // Stormy Atlantic ocean cove
        const depth = Math.max(0, Math.min(1, (-h - 0.18) / 3.5));
        r = Math.round(30 - depth * 12);
        g = Math.round(48 - depth * 16);
        b = Math.round(54 - depth * 15);
      } else if (isCreekWater) {
        // Highland Breton creek ribbon
        r = 34;
        g = 62;
        b = 68;
      } else if (wz < 28 && h <= 0.2) {
        r = 82;
        g = 94;
        b = 93;
      } else if (wz < 30 && h <= 1.3) {
        r = 76;
        g = 71;
        b = 60;
      } else if (wz >= 44) {
        // Inland Breton moorland, woodland & hamlet countryside
        const elev = Math.max(0, Math.min(1, (h - 6.0) / 7.5));
        r = Math.round(58 + elev * 24);
        g = Math.round(68 + elev * 20);
        b = Math.round(48 + elev * 14);
      } else if (h <= 4.8) {
        const t = Math.max(0, (h - 1.3) / 3.5);
        r = Math.round(62 + t * 24);
        g = Math.round(65 + t * 18);
        b = Math.round(47 + t * 14);
      } else {
        const t = Math.min(1, (h - 4.8) / 8.0);
        r = Math.round(66 - t * 22);
        g = Math.round(68 - t * 20);
        b = Math.round(64 - t * 16);
      }

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Subtle beaten earth country lane connecting Hamlet -> Bridge -> Barrow -> Overlook -> Cove
  ctx.strokeStyle = 'rgba(116, 102, 82, 0.72)';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const trailPts: Array<[number, number]> = [
    [-2.0, 100.5],
    [-4.2, 89.2],
    [-4.0, 73.2],
    [-9.2, 56.5],
    [-10.0, 34.5],
    [-13.5, 22.0],
    [-15.5, 14.2],
    [-24.0, 6.5],
  ];
  for (let i = 0; i < trailPts.length; i++) {
    const [bx, by] = worldToBaked(trailPts[i][0], trailPts[i][1]);
    if (i === 0) ctx.moveTo(bx, by);
    else ctx.lineTo(bx, by);
  }
  ctx.stroke();

  // Hamlet cottages (3 mossy stone roofs)
  const cottages: Array<[number, number, number, number]> = [
    [-13.2, 97.5, 6.2, 7.6],
    [11.8, 95.0, 6.2, 7.6],
    [-9.5, 109.0, 7.2, 5.4],
  ];
  ctx.fillStyle = '#5a5045';
  ctx.strokeStyle = '#141719';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < cottages.length; i++) {
    const [cx, cz, cw, cd] = cottages[i];
    const [bx, by] = worldToBaked(cx - cw * 0.5, cz - cd * 0.5);
    ctx.fillRect(bx, by, cw * WORLD_PX_PER_M, cd * WORLD_PX_PER_M);
    ctx.strokeRect(bx, by, cw * WORLD_PX_PER_M, cd * WORLD_PX_PER_M);
  }

  // Stone Arch Bridge(s)
  ctx.fillStyle = '#8b8374';
  ctx.strokeStyle = '#121618';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < BRIDGES.length; i++) {
    const b = BRIDGES[i];
    const [x1, y1] = worldToBaked(b.minX, b.minZ);
    const [x2, y2] = worldToBaked(b.maxX, b.maxZ);
    ctx.fillRect(x1, y1, Math.max(4, x2 - x1), Math.max(4, y2 - y1));
    ctx.strokeRect(x1, y1, Math.max(4, x2 - x1), Math.max(4, y2 - y1));
  }

  // Barrow Stone Circle mound
  const [tux, tuy] = worldToBaked(
    WORLD_LANDMARKS.barrowTumulus.x,
    WORLD_LANDMARKS.barrowTumulus.z
  );
  ctx.beginPath();
  ctx.arc(tux, tuy, 6.2 * WORLD_PX_PER_M, 0, Math.PI * 2);
  ctx.fillStyle = '#4a5241';
  ctx.fill();
  ctx.strokeStyle = '#1c2320';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Sea Stacks
  for (let i = 0; i < SEA_STACKS.length; i++) {
    const st = SEA_STACKS[i];
    const [sx, sy] = worldToBaked(st.x, st.z);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(3, st.radius * WORLD_PX_PER_M * 0.85), 0, Math.PI * 2);
    ctx.fillStyle = '#393e3e';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#121719';
    ctx.stroke();
  }

  // Wooden Piers
  ctx.fillStyle = '#6c5740';
  ctx.strokeStyle = '#111416';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < PIERS.length; i++) {
    const p = PIERS[i];
    const [x1, y1] = worldToBaked(p.minX, p.minZ);
    const [x2, y2] = worldToBaked(p.maxX, p.maxZ);
    ctx.fillRect(x1, y1, Math.max(3, x2 - x1), Math.max(3, y2 - y1));
    ctx.strokeRect(x1, y1, Math.max(3, x2 - x1), Math.max(3, y2 - y1));
  }

  return off;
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

      let objX: number = WORLD_LANDMARKS.coveOverlook.x;
      let objZ: number = WORLD_LANDMARKS.coveOverlook.z;
      let objName = 'Crique de Crozon';
      let objColor = '#c89b4b';

      if (!store.menhirActivated && actorZ > 42) {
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

      // Unread Lore Steles subtle pins (within 55m)
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (store.readSteles.includes(st.id)) continue;
        if (Math.hypot(st.x - actorX, st.z - actorZ) > 55) continue;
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
      <div className="relative bg-[#090c0e]/78 backdrop-blur-[2px] border-x border-b border-[#c89b4b]/35 px-2 pt-0.5 shadow-[0_4px_14px_rgba(0,0,0,0.72)]">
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
 * Player-Centered Scrolling 108px Circular Minimap over the Full 170x200 World (~12 Hz).
 */
const CoastalMinimap: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldCacheRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!worldCacheRef.current) {
      worldCacheRef.current = bakeFullWorldCanvas();
    }

    const draw = () => {
      const canvas = canvasRef.current;
      const worldMap = worldCacheRef.current;
      if (!canvas || !worldMap) return;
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

      // Base slate background outside world bounds
      ctx.fillStyle = '#141e22';
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Blit player-centered window from pre-baked full-world terrain canvas
      const [actorBakedX, actorBakedY] = worldToBaked(actorX, actorZ);
      const srcRadiusPx = MINIMAP_VIEW_RADIUS_M * WORLD_PX_PER_M;
      ctx.drawImage(
        worldMap,
        actorBakedX - srcRadiusPx,
        actorBakedY - srcRadiusPx,
        srcRadiusPx * 2,
        srcRadiusPx * 2,
        0,
        0,
        MINIMAP_SIZE,
        MINIMAP_SIZE
      );

      // Subtle iron radial vignette inside circular frame
      const grad = ctx.createRadialGradient(half, half, half * 0.58, half, half, half);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(6,9,11,0.58)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Subtle compass crosshairs
      ctx.strokeStyle = 'rgba(200, 190, 170, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(half, 6);
      ctx.lineTo(half, MINIMAP_SIZE - 6);
      ctx.moveTo(6, half);
      ctx.lineTo(MINIMAP_SIZE - 6, half);
      ctx.stroke();

      // Unread Lore Steles (all 5)
      for (let i = 0; i < LORE_STELES.length; i++) {
        const st = LORE_STELES[i];
        if (store.readSteles.includes(st.id)) continue;
        const [sx, sy] = toScreen(st.x, st.z);
        if (Math.hypot(sx - half, sy - half) > half - 3) continue;
        ctx.fillStyle = '#9ce3dc';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Katell / Hamlet Hearth marker
      const [kx, ky] = toScreen(WORLD_LANDMARKS.katellPos.x, WORLD_LANDMARKS.katellPos.z);
      if (Math.hypot(kx - half, ky - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(kx, ky, 3.1, 0, Math.PI * 2);
        ctx.fillStyle = '#e89c38';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = '#090b0d';
        ctx.stroke();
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

      // Barrow Tumulus portal marker
      const [barX, barY] = toScreen(-10.8, 54.5);
      if (Math.hypot(barX - half, barY - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(barX, barY, 3.4, 0, Math.PI * 2);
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
        ctx.arc(bx, by, 3.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#5ccbc2';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Yann / Chapel lantern marker
      const [yx, yy] = toScreen(WORLD_LANDMARKS.yannPos.x, WORLD_LANDMARKS.yannPos.z);
      if (Math.hypot(yx - half, yy - half) < half - 3) {
        ctx.beginPath();
        ctx.arc(yx, yy, 3.2, 0, Math.PI * 2);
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
        ctx.fillStyle = store.openSeaUnlocked ? '#5ccbc2' : 'rgba(130, 148, 152, 0.55)';
        ctx.beginPath();
        ctx.arc(gx - 3.5, gy, 2.0, 0, Math.PI * 2);
        ctx.arc(gx + 3.5, gy, 2.0, 0, Math.PI * 2);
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
      ctx.fillStyle = 'rgba(224, 214, 190, 0.14)';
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
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      className="relative w-[108px] h-[108px] shrink-0 rounded-full border-[3px] border-[#3d4447] ring-2 ring-[#07090b] shadow-[0_6px_18px_rgba(0,0,0,0.85),inset_0_0_12px_rgba(0,0,0,0.75)] bg-[#141c1f]"
      title="Carte déroulante du Pays de Crozon (Nord en haut)"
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
      <div className="pointer-events-none absolute inset-[3px] rounded-full border border-[#d6ccb4]/15" />
    </div>
  );
};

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
  const relics = useGameStore((s) => s.relics);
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
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleLantern = useGameStore((s) => s.toggleLantern);
  const startBattle = useGameStore((s) => s.startBattle);
  const resetSlice = useGameStore((s) => s.resetSlice);

  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [regionBannerVisible, setRegionBannerVisible] = useState(false);
  const [isInland, setIsInland] = useState(() => runtimeState.player.z > 42);

  // Sync inland flag softly (~4 Hz) so objective updates cleanly when crossing Overlook
  useEffect(() => {
    const timer = window.setInterval(() => {
      const inland = runtimeState.player.z > 42;
      setIsInland((prev) => (prev === inland ? prev : inland));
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

  const cls = CHARACTER_CLASSES[classId];
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (stamina / Math.max(1, maxStamina)) * 100));
  const spellReady = spellReadyRatio >= 0.99;

  // Dynamic Countryside -> Cove Vertical Slice Objective Tracker
  let currentObjective = '';
  let objectiveSub = '';
  if (!menhirActivated && isInland) {
    currentObjective = 'Gagner la Crique de Crozon au Nord (ou parler à Katell)';
    objectiveSub = 'Suivez le chemin de terre par le Pont du Ruisseau et le Tumulus des Landes';
  } else if (!menhirActivated) {
    currentObjective = 'Explorer la crique & réveiller le Menhir Runique';
    objectiveSub = 'Suivez le sentier ouest jusqu’au promontoire de granit';
  } else if (wraithsSpawned && !banishedWraiths && activeWraithCount > 0) {
    currentObjective = 'Vaincre le Sonneur Englouti & les Spectres';
    objectiveSub = 'Retournez au Menhir [E] ou cliquez « Boss » / « Défier le Voile »';
  } else if (!arrivedByBoat) {
    currentObjective = 'Traverser la crique en barque jusqu’à la Chapelle';
    objectiveSub = 'Embarquez au ponton sud et ramez au rythme de la houle vers le nord-est';
  } else if (!openSeaUnlocked) {
    currentObjective = 'Convaincre Yann le Veilleur d’ouvrir la Passe du Large';
    objectiveSub = 'Parlez à Yann devant la chapelle et explorez la nef éclairée à la bougie';
  } else {
    currentObjective = 'Prendre la mer vers le Nord au-delà des balises';
    objectiveSub = 'Reprenez la barque et franchissez la Passe du Large vers les Flèches d’Ys';
  }

  const relicRowBonus = relics.includes('compas_amers') ? 1.25 : 1.0;
  const targetHalfWidthPct = Math.min(
    32,
    Math.max(11, 14 * cls.stats.rowingTolerance * relicRowBonus)
  );
  const swellPosPct = ((boatSwellPhase % 1) + 1) % 1;
  const distFromCenter = Math.abs(swellPosPct - 0.5) * 100;
  const inSweetSpot = distFromCenter <= targetHalfWidthPct;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 md:p-4">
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
          <div className="px-10 md:px-16 py-3 bg-gradient-to-r from-transparent via-[#07090b]/82 to-transparent text-center">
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

            <div className="flex flex-col gap-1.5">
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
                  style={{ clipPath: 'polygon(0 0, 100% 0, 97% 100%, 0 100%)' }}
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

              {/* Compact Class Name + Weathered Iron [R], [F] & Relics Pips */}
              <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                <span className="font-serif text-[11px] font-semibold tracking-wide text-[#e0d7c5]/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] mr-0.5">
                  {cls.name}
                </span>

                <div
                  title={`[R] ${cls.magicName}`}
                  className={`flex items-center gap-1 px-1.5 py-[2px] border text-[10px] font-sans transition-colors ${
                    spellReady
                      ? 'bg-[#0c1618]/85 border-[#5ccbc2]/50 text-[#5ccbc2]'
                      : 'bg-[#0b0e10]/75 border-[#383f42] text-[#a9a396]/50'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="font-semibold">[R]</span>
                  {!spellReady && (
                    <span className="text-[9px] tabular-nums">
                      {Math.round(spellReadyRatio * 100)}%
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    toggleLantern();
                  }}
                  title="Allumer / éteindre la lanterne [F]"
                  className={`px-1.5 py-[2px] border text-[10px] font-sans flex items-center gap-1 transition-colors ${
                    lanternOn
                      ? 'bg-[#1a150e]/90 border-[#c89b4b]/60 text-[#c89b4b]'
                      : 'bg-[#0b0e10]/75 border-[#383f42] text-[#a9a396]/50'
                  }`}
                >
                  <Flame className="w-3 h-3" />
                  <span>[F]</span>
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
        <div className="hidden md:flex flex-col items-center gap-1 max-w-md">
          <BearingCompass />
          <div className="hidden lg:block bg-[#0a0d0f]/68 backdrop-blur-[2px] border-y border-[#c89b4b]/25 px-4 py-1 text-center shadow-[0_4px_14px_rgba(0,0,0,0.6)]">
            <div className="font-serif text-[12.5px] font-bold text-[#e2d9c6] leading-snug">
              {currentObjective}
            </div>
            <div className="text-[10.5px] italic text-[#c9c1b0]/65 leading-tight">
              {objectiveSub}
            </div>
          </div>
        </div>

        {/* TOP-RIGHT: Understated Dark-Iron Buttons + Scrolling Circular Minimap */}
        <div className="pointer-events-auto flex items-start gap-2.5">
          <div className="flex flex-col items-end gap-1.5 pt-0.5">
            <div className="flex items-center gap-1">
              {mode === 'FOOT' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      startBattle('boss');
                    }}
                    className="bd-button px-2 py-1.5 bg-[#1c0e10]/92 hover:bg-[#2d1316] text-[#e6c47c] border-[#8c2d2d] text-[11px] font-sans font-bold flex items-center gap-1"
                    title="Affronter le Boss en 2 Phases : Le Sonneur Englouti d'Ys"
                  >
                    <Skull className="w-3.5 h-3.5 text-[#d95b5b]" />
                    <span className="hidden md:inline">Boss</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      startBattle('breach');
                    }}
                    className="bd-button px-2.5 py-1.5 bg-[#0e1417]/90 hover:bg-[#172226] text-[#5ccbc2] border-[#3d4d50] text-[11px] font-sans font-semibold flex items-center gap-1.5"
                    title="Lancer un combat tactique contre les Spectres du Voile"
                  >
                    <Swords className="w-3.5 h-3.5 text-[#c89b4b]" />
                    <span className="hidden lg:inline">Défier le Voile</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleLogbook();
                }}
                className="bd-button px-2 py-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf] text-[11px] font-sans flex items-center gap-1.5"
                title="Carnet de bord & Reliques [Tab]"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#c89b4b]" />
                <span className="hidden sm:inline">Carnet</span>
                <span className="px-1 bg-[#c89b4b] text-[#090c0e] font-bold text-[9px] leading-tight">
                  {logbookCount}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleMusicMuted();
                }}
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf]"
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
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf]"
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
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#dad1bf]"
                title="Audio, Graphismes, IA Gemini & Réglages"
              >
                <Settings className="w-3.5 h-3.5 text-[#5ccbc2]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  resetSlice();
                }}
                className="bd-button p-1.5 bg-[#0f1316]/90 hover:bg-[#1a2024] text-[#b9b09e] hover:text-[#c89b4b]"
                title="Changer de classe"
              >
                <RefreshCw className="w-3.5 h-3.5" />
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
        <div className="pointer-events-auto hidden sm:flex flex-col gap-1 max-w-[258px]">
          <div className="bg-[#0b0e10]/80 backdrop-blur-[2px] border border-[#384043]/80 px-2.5 py-1.5 text-[11px] font-sans text-[#d5ccb8]/80 shadow-[0_4px_12px_rgba(0,0,0,0.75)]">
            <button
              type="button"
              onClick={() => setControlsCollapsed((v) => !v)}
              className="w-full flex items-center justify-between text-[#c89b4b] font-semibold uppercase tracking-wider text-[10px]"
            >
              <span>Commandes ({mode === 'BOAT' ? 'Barque' : 'AZERTY'})</span>
              {controlsCollapsed ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {!controlsCollapsed && (
              <div className="mt-1 space-y-0.5 text-[10.5px] leading-tight text-[#cfc7b6]/75">
                {mode === 'BOAT' ? (
                  <>
                    <div>
                      <strong className="text-[#ebe2cf]">Q / D</strong> : Barrer •{' '}
                      <strong className="text-[#ebe2cf]">Z / S</strong> : Poussée
                    </div>
                    <div>
                      <strong className="text-[#c89b4b]">ESPACE</strong> : Ramer en rythme
                    </div>
                    <div>
                      <strong className="text-[#5ccbc2]">B</strong> : Écoper la cale •{' '}
                      <strong className="text-[#ebe2cf]">E</strong> : Accoster au ponton
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <strong className="text-[#ebe2cf]">Z Q S D</strong> : Marcher •{' '}
                      <strong className="text-[#ebe2cf]">Shift</strong> : Courir
                    </div>
                    <div>
                      <strong className="text-[#ebe2cf]">Flèches / Souris</strong> : Caméra •{' '}
                      <strong className="text-[#ebe2cf]">Espace</strong> : Esquive
                    </div>
                    <div>
                      <strong className="text-[#c89b4b]">E</strong> : Interagir •{' '}
                      <strong className="text-[#ebe2cf]">F</strong> : Lanterne •{' '}
                      <strong className="text-[#5ccbc2]">R</strong> : Sort
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {!pointerLocked && (
            <div className="px-2 py-0.5 bg-[#090c0e]/72 border border-parchment/10 text-[9.5px] font-sans text-parchment/55">
              Clic scène : caméra libre • Clic droit ou Flèches : orbite douce
            </div>
          )}
        </div>

        {/* BOTTOM-CENTER: Contextual Interact Pill & Boat Rowing Rhythm Bar */}
        <div className="flex-1 flex flex-col items-center gap-2.5 mb-1">
          {interactPrompt && (
            <div className="bd-panel-parchment px-4 py-2 flex items-center gap-2.5 border-[#c89b4b]/70 shadow-[0_0_18px_rgba(200,155,75,0.18)]">
              <span className="px-2 py-0.5 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-xs border border-black">
                E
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
                    ESPACE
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
                      [B] Écoper
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="hidden sm:block w-[220px]" />
      </div>
    </div>
  );
};
