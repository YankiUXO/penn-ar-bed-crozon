import React, { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  ArrowLeft,
  Award,
  Backpack,
  BookOpen,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudSun,
  Coins,
  Compass,
  Droplets,
  Flame,
  FlaskConical,
  Lamp,
  Map as MapIcon,
  MessageSquareQuote,
  Moon,
  Music,
  Navigation,
  Package,
  ScrollText,
  Settings,
  Sparkles,
  SunDim,
  Sunrise,
  Sunset,
  User,
  Utensils,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import {
  PHASE_LABELS_FR,
  WEATHER_LABELS_FR,
  formatWorldClock,
  getDayPhase,
} from '../config/atmosphere';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  MAX_LEVEL,
  NG_PLUS_MAX_LEVEL,
  getLevelProgress,
} from '../config/progression';
import {
  type CardinalDirectionFr,
  type CompassBearing,
  QUESTS_CATALOG,
  type QuestObjectiveMarker,
  computeCompassBearing,
  getPinnedQuestObjective,
  getZoneLandmarkMarkers,
} from '../config/quests';
import {
  type NpcId,
  type PlateId,
  ZONES,
  getWorldRegion,
} from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { resolveAssetUrl } from '../engine/world/assetCache';
import {
  type TutorialId,
  getHoldUsedSlots,
  getMaxBoatHull,
  getVeilTier,
  runtimeState,
  useGameStore,
} from '../state/gameStore';

interface SceneHotspotItem {
  id: string;
  label: string;
  action: string;
}

interface CompassRadarDot {
  id: string;
  label: string;
  kind: QuestObjectiveMarker['kind'];
  relX: number; // normalized [-1, 1] inside radar circle
  relY: number; // normalized [-1, 1] inside radar circle
  distance: number;
}

interface HudRadarSnapshot {
  regionLabel: string;
  headingCardinal: CardinalDirectionFr;
  objective: QuestObjectiveMarker | null;
  objectiveBearing: CompassBearing | null;
  dots: CompassRadarDot[];
  nearestLandmarkText: string | null;
}

const RADAR_MAX_RANGE_M = 85;

const HEADING_CARDINALS: ReadonlyArray<CardinalDirectionFr> = [
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SO',
  'O',
  'NO',
];

function facingToCardinal(facingRad: number): CardinalDirectionFr {
  // In world XZ space, facing = atan2(vx, vz); North is -Z (PI), East is +X (PI/2), South is +Z (0)
  const vx = Math.sin(facingRad);
  const vz = Math.cos(facingRad);
  const bearing = computeCompassBearing(0, 0, vx, vz);
  const idx = Math.floor(((bearing.angleDeg + 22.5) % 360) / 45) % 8;
  return HEADING_CARDINALS[idx];
}

const TUTORIAL_TEXT: Record<TutorialId, { title: string; body: string }> = {
  movement: {
    title: 'Exploration',
    body: 'Déplacez-vous dans le Havre de Ker-Ys, parlez aux habitants et embarquez à la cale.',
  },
  interact: {
    title: 'Interaction',
    body: 'Approchez-vous d’un PNJ, de la taverne ou d’une stèle pour ouvrir l’action contextuelle.',
  },
  cidre: {
    title: 'Cidre de Ker-Ys',
    body: 'Pressez [H] pour boire un cidre et restaurer 45% de vos PV max.',
  },
  boat: {
    title: 'Navigation en Houle',
    body: 'Ramez en rythme avec la houle [Espace] pour enchaîner les combos ×1..×3 et éviter les remous.',
  },
  combat_defense: {
    title: 'Parade & Esquive',
    body: 'Attaque Or : [E / Clic D] Parade Parfaite · Attaque Écarlate : [Espace] Esquive obligatoire !',
  },
};

export const DiegeticHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const zoneId = useGameStore((s) => s.zoneId);
  const activePlateId = useGameStore((s) => s.activePlateId);
  const classId = useGameStore((s) => s.classId);
  const hp = useGameStore((s) => s.hp);
  const maxHp = useGameStore((s) => s.maxHp);
  const xp = useGameStore((s) => s.xp);
  const level = useGameStore((s) => s.level);
  const ngPlusUnlocked = useGameStore((s) => s.ngPlusUnlocked);
  const statPoints = useGameStore((s) => s.statPoints);
  const talentPoints = useGameStore((s) => s.talentPoints);
  const ecus = useGameStore((s) => s.ecus);
  const activeMealBuff = useGameStore((s) => s.activeMealBuff);
  const quests = useGameStore((s) => s.quests);
  const pinnedQuestId = useGameStore((s) => s.pinnedQuestId);
  const consumables = useGameStore((s) => s.consumables);
  const veilPressure = useGameStore((s) => s.veilPressure);
  const lanternOil = useGameStore((s) => s.lanternOil);
  const lanternOn = useGameStore((s) => s.lanternOn);
  const boatHull = useGameStore((s) => s.boatHull);
  const boatBilge = useGameStore((s) => s.boatBilge);
  const swellCombo = useGameStore((s) => s.swellCombo);
  const boatSpeedKnots = useGameStore((s) => s.boatSpeedKnots);
  const boatRowFeedback = useGameStore((s) => s.boatRowFeedback);
  const boatSwellPhase = useGameStore((s) => s.boatSwellPhase);
  const unbankedHold = useGameStore((s) => s.unbankedHold);
  const havreUpgrades = useGameStore((s) => s.havreUpgrades);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const activeRoastBuff = useGameStore((s) => s.activeRoastBuff);
  const spellReadyRatio = useGameStore((s) => s.spellReadyRatio);
  const interactPrompt = useGameStore((s) => s.interactPrompt);
  const toasts = useGameStore((s) => s.toasts);
  const activeTutorialId = useGameStore((s) => s.activeTutorialId);
  const activeRegionBanner = useGameStore((s) => s.activeRegionBanner);
  const activeRankUpBanner = useGameStore((s) => s.activeRankUpBanner);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const worldTimeHours = useGameStore((s) => s.worldTimeHours);
  const weatherId = useGameStore((s) => s.weatherId);
  const targetWeatherId = useGameStore((s) => s.targetWeatherId);
  const weatherBlend = useGameStore((s) => s.weatherBlend);
  const weatherOverride = useGameStore((s) => s.weatherOverride);

  const toggleLantern = useGameStore((s) => s.toggleLantern);
  const useExplorationCidre = useGameStore((s) => s.useExplorationCidre);
  const toggleCharacterSheet = useGameStore((s) => s.toggleCharacterSheet);
  const openInventoryShop = useGameStore((s) => s.openInventoryShop);
  const toggleQuestJournal = useGameStore((s) => s.toggleQuestJournal);
  const toggleCodex = useGameStore((s) => s.toggleCodex);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);
  const removeToast = useGameStore((s) => s.removeToast);
  const dismissActiveTutorial = useGameStore((s) => s.dismissActiveTutorial);
  const exitScenePlate = useGameStore((s) => s.exitScenePlate);
  const openNpcDialogue = useGameStore((s) => s.openNpcDialogue);
  const openSanctuaryCraft = useGameStore((s) => s.openSanctuaryCraft);
  const toggleBountyBoard = useGameStore((s) => s.toggleBountyBoard);

  const { glyph } = useInputPrompts();

  const [radar, setRadar] = useState<HudRadarSnapshot>(() => ({
    regionLabel: ZONES[zoneId]?.title ?? 'Rade de Crozon',
    headingCardinal: 'N',
    objective: null,
    objectiveBearing: null,
    dots: [],
    nearestLandmarkText: null,
  }));
  const [regionBannerVisible, setRegionBannerVisible] = useState(false);
  const [rankBannerVisible, setRankBannerVisible] = useState(false);
  const [plateHotspots, setPlateHotspots] = useState<SceneHotspotItem[]>([]);

  // Lightweight ~4.5 Hz compass/mini-map polling reading mutable runtimeState (zero 60fps re-renders)
  useEffect(() => {
    const sampleRadar = () => {
      const st = useGameStore.getState();
      const isBoat = st.mode === 'EXPLORATION_BOAT';
      const px = isBoat ? runtimeState.boat.x : runtimeState.player.x;
      const pz = isBoat ? runtimeState.boat.z : runtimeState.player.z;
      const facing = isBoat ? runtimeState.boat.facing : runtimeState.player.facing;

      const regionLabel = getWorldRegion(st.zoneId, px, pz).title;
      const headingCardinal = facingToCardinal(facing);
      const objective = getPinnedQuestObjective(st.quests, st.pinnedQuestId, st.zoneId);
      const objectiveBearing =
        objective && objective.zoneId === st.zoneId
          ? computeCompassBearing(px, pz, objective.x, objective.z)
          : null;

      const landmarks = getZoneLandmarkMarkers(st.zoneId);
      const dots: CompassRadarDot[] = [];
      let nearestLandmark: { label: string; dist: number } | null = null;

      for (const lm of landmarks) {
        const dx = lm.x - px;
        const dz = lm.z - pz;
        const dist = Math.hypot(dx, dz);
        if (!nearestLandmark || dist < nearestLandmark.dist) {
          nearestLandmark = { label: lm.label, dist };
        }
        const scale = Math.min(1, dist / RADAR_MAX_RANGE_M);
        const norm = dist > 1e-4 ? scale / dist : 0;
        dots.push({
          id: `${lm.kind}_${lm.anchorId ?? lm.label}`,
          label: lm.label,
          kind: lm.kind,
          relX: dx * norm,
          relY: dz * norm,
          distance: dist,
        });
      }

      if (objective && objective.zoneId === st.zoneId) {
        const dx = objective.x - px;
        const dz = objective.z - pz;
        const dist = Math.hypot(dx, dz);
        const scale = Math.min(0.95, dist / RADAR_MAX_RANGE_M);
        const norm = dist > 1e-4 ? scale / dist : 0;
        dots.push({
          id: 'pinned_objective',
          label: objective.label,
          kind: 'quest',
          relX: dx * norm,
          relY: dz * norm,
          distance: dist,
        });
      }

      const nearestLandmarkText =
        nearestLandmark && nearestLandmark.dist <= 65
          ? `${nearestLandmark.label} (${Math.round(nearestLandmark.dist)}m)`
          : null;

      setRadar({
        regionLabel,
        headingCardinal,
        objective,
        objectiveBearing,
        dots,
        nearestLandmarkText,
      });
    };

    sampleRadar();
    const id = window.setInterval(sampleRadar, 220);
    return () => window.clearInterval(id);
  }, [zoneId, pinnedQuestId, quests]);

  // Load hotspots from public/scenes/<plateId>/scene.json when inside SCENE_25D
  useEffect(() => {
    if (mode !== 'SCENE_25D' || !activePlateId) {
      setPlateHotspots([]);
      return;
    }
    let cancelled = false;
    const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
    fetch(`${base}scenes/${activePlateId}/scene.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { hotspots?: SceneHotspotItem[] } | null) => {
        if (cancelled) return;
        setPlateHotspots(Array.isArray(data?.hotspots) ? data!.hotspots : []);
      })
      .catch(() => {
        if (!cancelled) setPlateHotspots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, activePlateId]);

  const regionSeq = activeRegionBanner?.seq ?? 0;
  useEffect(() => {
    if (!regionSeq) return;
    setRegionBannerVisible(true);
    const t = window.setTimeout(() => setRegionBannerVisible(false), 3200);
    return () => window.clearTimeout(t);
  }, [regionSeq]);

  const rankSeq = activeRankUpBanner?.seq ?? 0;
  useEffect(() => {
    if (!rankSeq) return;
    setRankBannerVisible(true);
    const t = window.setTimeout(() => setRankBannerVisible(false), 3600);
    return () => window.clearTimeout(t);
  }, [rankSeq]);

  const handleHotspotClick = (hotspot: SceneHotspotItem) => {
    soundEngine.playUiClick();
    const action = hotspot.action || '';
    if (action.startsWith('npc:')) {
      const npcId = action.slice(4) as NpcId;
      openNpcDialogue(npcId);
    } else if (action === 'service:contracts') {
      toggleBountyBoard(true);
    } else if (action === 'service:forge' || action === 'service:brew') {
      openSanctuaryCraft('tavern', action === 'service:forge' ? 'forge' : 'inn');
    } else if (action === 'service:chart') {
      toggleWorldMap(true);
    } else if (action.startsWith('exit:')) {
      exitScenePlate();
    }
  };

  const cls = CHARACTER_CLASSES[classId];
  const heroTokenUrl = resolveAssetUrl(`characters/${classId}/token.webp`);
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const veilTier = getVeilTier(veilPressure);
  const veilBadgeMeta =
    veilTier === 'glas'
      ? { label: 'Glas', cls: 'bg-[#361114] border-[#e05252] text-[#fca5a5]' }
      : veilTier === 'grain'
        ? { label: 'Brisants', cls: 'bg-[#2a1f0b] border-[#d99a4e] text-[#f3d188]' }
        : { label: 'Écume', cls: 'bg-[#102428] border-[#5ccbc2]/70 text-[#9ce3dc]' };

  const maxHull = getMaxBoatHull(havreUpgrades);
  const holdUsed = getHoldUsedSlots(unbankedHold);
  const holdMax = unbankedHold.maxSlots;
  const cidreCount = consumables.cidre_ker_ys ?? 0;
  const canUseCidre =
    (mode === 'EXPLORATION_FOOT' || mode === 'SCENE_25D') &&
    hp < maxHp &&
    cidreCount > 0;
  const levelInfo = getLevelProgress(xp, ngPlusUnlocked ? NG_PLUS_MAX_LEVEL : MAX_LEVEL);
  const displayLevel = Math.max(1, level || levelInfo.level);
  const pendingPoints = Math.max(0, (statPoints ?? 0) + (talentPoints ?? 0));
  const spellReady = spellReadyRatio >= 0.99;

  const pinnedQuestSummary = useMemo(() => {
    if (!pinnedQuestId) return null;
    const def = QUESTS_CATALOG[pinnedQuestId];
    const rt = quests[pinnedQuestId];
    if (!def || !rt || rt.status !== 'active') return null;
    const step = def.steps[rt.currentStepIndex] ?? def.steps[0];
    if (!step) return null;
    const target = Math.max(1, step.targetCount ?? 1);
    const progress = Math.min(target, rt.stepProgress[step.id] ?? 0);
    return {
      questTitle: def.title,
      stepTitle: step.title,
      counterText: target > 1 ? `${progress}/${target}` : null,
    };
  }, [pinnedQuestId, quests]);

  const activeWeather =
    weatherOverride !== 'auto'
      ? weatherOverride
      : weatherBlend >= 0.5
        ? targetWeatherId
        : weatherId;
  const dayPhase = getDayPhase(worldTimeHours);
  const clockLabel = formatWorldClock(worldTimeHours);
  const PhaseIcon =
    dayPhase === 'aube'
      ? Sunrise
      : dayPhase === 'crepuscule'
        ? Sunset
        : dayPhase === 'nuit'
          ? Moon
          : CloudSun;
  const phaseIconColor =
    dayPhase === 'aube'
      ? 'text-[#efc4a4]'
      : dayPhase === 'apres_midi'
        ? 'text-[#e2c09a]'
        : dayPhase === 'crepuscule'
          ? 'text-[#e69564]'
          : dayPhase === 'nuit'
            ? 'text-[#9eb8d8]'
            : 'text-[#d9e7ee]';
  const WeatherIcon =
    activeWeather === 'eclaircie'
      ? SunDim
      : activeWeather === 'brume'
        ? CloudFog
        : activeWeather === 'grain'
          ? CloudLightning
          : CloudDrizzle;
  const weatherIconColor =
    activeWeather === 'eclaircie'
      ? 'text-[#f0dca8]'
      : activeWeather === 'brume'
        ? 'text-[#a8bcc6]'
        : activeWeather === 'grain'
          ? 'text-[#f2c86e]'
          : 'text-[#7ec3d6]';

  const plateTitles: Record<PlateId, string> = {
    yann_tavern: "Taverne de L'Ancre d'Ys",
    cove_boat: 'Îlot de la Chapelle',
    cliff_menhir: 'Promontoire du Menhir',
    ritual_menhir: 'Grand Menhir Runique',
    dolmen_combat: 'Dolmen Fendu',
    sea_battle: 'Rade de Crozon',
    pen_hir_cliffs: 'Panorama des Tas de Pois',
    pen_hir_combat: 'Falaises de Pen-Hir',
  };

  const plateSublabels: Record<PlateId, string> = {
    yann_tavern: 'Intérieur',
    cove_boat: 'Panorama',
    cliff_menhir: 'Panorama',
    ritual_menhir: 'Rituel',
    dolmen_combat: 'Combat',
    sea_battle: 'Combat',
    pen_hir_cliffs: 'Panorama',
    pen_hir_combat: 'Combat',
  };

  const zoneTitle = ZONES[zoneId]?.title ?? 'Rade de Crozon';
  const modeWord = mode === 'EXPLORATION_BOAT' ? 'En Mer' : 'À Pied';
  const locationSublabel =
    mode === 'SCENE_25D' && activePlateId
      ? plateSublabels[activePlateId]
      : radar.regionLabel === zoneTitle
        ? modeWord
        : `${zoneTitle} · ${modeWord}`;
  const exitHotspot = plateHotspots.find((hs) => hs.action.startsWith('exit:'));
  const exitButtonLabel =
    exitHotspot?.action === 'exit:pen_hir' ||
    activePlateId === 'pen_hir_cliffs' ||
    zoneId === 'pen_hir'
      ? 'Retour à Pen-Hir'
      : 'Retour au Quai';

  const isSceneInterior = mode === 'SCENE_25D' && Boolean(activePlateId);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-3.5 select-none">
      {/* TOP BAR: Exploration Clusters + Pinned Quest & Diegetic Compass + RPG Quick Access */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {isSceneInterior && activePlateId ? (
          <div className="pointer-events-auto bd-panel-parchment px-2.5 py-1.5 flex items-center gap-2.5">
            <div className="flex items-center gap-2 pr-2 border-r border-parchment/15">
              <Compass className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
              <div className="leading-tight">
                <div className="font-serif text-xs font-bold text-[#f2e8d2] whitespace-nowrap">
                  {plateTitles[activePlateId]}
                </div>
                <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/70 whitespace-nowrap">
                  {plateSublabels[activePlateId]}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick();
                exitScenePlate();
              }}
              className="bd-button px-2.5 py-1 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] text-[10.5px] font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{exitButtonLabel}</span>
            </button>
          </div>
        ) : (
          /* Left Column: Compass/Region + Veil/Lantern/Hold + Pinned Quest Tracker */
          <div className="pointer-events-auto flex flex-col items-start gap-1.5 max-w-full">
            <div className="flex flex-wrap items-center gap-2">
              {/* Micro-cluster A: Diegetic Mini-Map Compass + Region + Clock/Weather */}
              <div className="bd-panel-parchment px-2.5 py-1.5 flex items-center gap-2.5">
                {/* Circular Diegetic Radar Mini-Map */}
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    toggleWorldMap(true);
                  }}
                  className="relative w-11 h-11 rounded-full border-2 border-[#c89b4b]/80 bg-[#090e11] shrink-0 flex items-center justify-center hover:border-[#4cf2df] transition-colors"
                  title={
                    radar.nearestLandmarkText
                      ? `Cap ${radar.headingCardinal} · Proche : ${radar.nearestLandmarkText}`
                      : `Cap ${radar.headingCardinal} · Ouvrir le Portulan [M]`
                  }
                >
                  <span className="absolute -top-1.5 text-[7.5px] font-sans font-extrabold text-[#e5bc5c] bg-[#090e11] px-0.5 leading-none">
                    N
                  </span>
                  <svg viewBox="-22 -22 44 44" className="w-full h-full">
                    <circle
                      cx="0"
                      cy="0"
                      r="18"
                      fill="none"
                      stroke="rgba(200,155,75,0.22)"
                      strokeWidth="0.8"
                    />
                    <line
                      x1="-17"
                      y1="0"
                      x2="17"
                      y2="0"
                      stroke="rgba(200,155,75,0.14)"
                      strokeWidth="0.6"
                    />
                    <line
                      x1="0"
                      y1="-17"
                      x2="0"
                      y2="17"
                      stroke="rgba(200,155,75,0.14)"
                      strokeWidth="0.6"
                    />
                    {radar.dots.map((dot) => {
                      const cx = dot.relX * 16;
                      const cy = dot.relY * 16;
                      if (dot.kind === 'quest') {
                        return (
                          <polygon
                            key={dot.id}
                            points={`${cx},${cy - 3.2} ${cx + 3.2},${cy} ${cx},${cy + 3.2} ${cx - 3.2},${cy}`}
                            fill="#4cf2df"
                            stroke="#07090b"
                            strokeWidth="0.8"
                          />
                        );
                      }
                      const fill =
                        dot.kind === 'inn'
                          ? '#f2a93b'
                          : dot.kind === 'lighthouse'
                            ? '#fef08a'
                            : '#9ec5d6';
                      return (
                        <circle
                          key={dot.id}
                          cx={cx}
                          cy={cy}
                          r="2.1"
                          fill={fill}
                          stroke="#07090b"
                          strokeWidth="0.6"
                        />
                      );
                    })}
                    {/* Player center marker */}
                    <circle cx="0" cy="0" r="2.2" fill="#f5e9cf" stroke="#07090b" strokeWidth="0.8" />
                  </svg>
                </button>

                <div className="flex items-center gap-1.5 pr-2 border-r border-parchment/15">
                  <div className="leading-tight">
                    <div className="font-serif text-[11.5px] font-bold text-[#f2e8d2] whitespace-nowrap flex items-center gap-1.5">
                      <span>{radar.regionLabel}</span>
                      <span className="px-1 py-[1px] bg-[#141a1e] border border-[#3e4a52] text-[8.5px] font-sans font-extrabold text-[#e5bc5c]">
                        {radar.headingCardinal}
                      </span>
                    </div>
                    <div className="text-[9.5px] font-sans uppercase tracking-wider text-parchment/65 whitespace-nowrap">
                      {locationSublabel}
                    </div>
                    {radar.nearestLandmarkText && (
                      <div className="text-[9px] font-sans text-[#9ce3dc]/85 whitespace-nowrap">
                        {radar.nearestLandmarkText}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5"
                  title={`${PHASE_LABELS_FR[dayPhase]} · ${WEATHER_LABELS_FR[activeWeather]}`}
                >
                  <PhaseIcon className={`w-3.5 h-3.5 shrink-0 ${phaseIconColor}`} />
                  <div className="leading-tight">
                    <div className="text-[10.5px] font-sans font-bold tabular-nums text-[#f2e8d2] whitespace-nowrap">
                      {clockLabel}
                    </div>
                    <div className="flex items-center gap-1 text-[9.5px] font-sans text-parchment/75 whitespace-nowrap">
                      <WeatherIcon className={`w-2.5 h-2.5 shrink-0 ${weatherIconColor}`} />
                      <span>{WEATHER_LABELS_FR[activeWeather]}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Micro-cluster B: Slim Veil Bar + Lantern Toggle + Hold + Roast/Meal Buffs */}
              <div className="bd-panel px-2.5 py-1.5 flex items-center gap-2.5">
                <div
                  className="flex items-center gap-1.5"
                  title="Pression du Voile d'Ys : Écume · Brisants · Glas"
                >
                  <div className="w-24 sm:w-28 space-y-0.5">
                    <div className="flex items-center justify-between gap-1 text-[9px] font-sans leading-none">
                      <span
                        className={`px-1 py-[1px] border text-[8.5px] font-extrabold uppercase tracking-wider whitespace-nowrap ${veilBadgeMeta.cls}`}
                      >
                        Voile · {veilBadgeMeta.label}
                      </span>
                      <span className="tabular-nums font-bold text-parchment/85">
                        {veilPressure}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#06080a] border border-black overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          veilTier === 'glas'
                            ? 'bg-[#e05252]'
                            : veilTier === 'grain'
                              ? 'bg-[#d99a4e]'
                              : 'bg-[#5ccbc2]'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, veilPressure))}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick();
                    toggleLantern();
                  }}
                  className="flex items-center gap-1.5 pl-2 border-l border-parchment/15 hover:opacity-90"
                  title="Allumer / éteindre la lanterne [F]"
                >
                  <Lamp
                    className={`w-3.5 h-3.5 ${
                      lanternOn && lanternOil > 0 ? 'text-[#f2a93b]' : 'text-parchment/45'
                    }`}
                  />
                  <div className="w-12 sm:w-14 space-y-0.5">
                    <div className="flex justify-between text-[9px] font-sans text-parchment/75 leading-none">
                      <span>Huile</span>
                      <span className="tabular-nums font-bold">{Math.round(lanternOil)}%</span>
                    </div>
                    <div className="h-1.5 bg-[#06080a] border border-black overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          lanternOn ? 'bg-[#f2a93b]' : 'bg-[#555046]'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, lanternOil))}%` }}
                      />
                    </div>
                  </div>
                </button>

                <div
                  className="flex items-center gap-1.5 pl-2 border-l border-parchment/15 text-[10.5px] font-sans"
                  title={`Cargaison en cale : ${unbankedHold.essenceYs} Essence d'Ys · En réserve au Havre : ${essenceYs}`}
                >
                  <Package
                    className={`w-3.5 h-3.5 ${
                      holdUsed >= holdMax ? 'text-[#e05252]' : 'text-[#c89b4b]'
                    }`}
                  />
                  <div className="leading-tight">
                    <div className="text-[9px] uppercase text-parchment/60">Cale</div>
                    <div
                      className={`font-bold tabular-nums ${
                        holdUsed >= holdMax ? 'text-[#fca5a5]' : 'text-[#e6dcc8]'
                      }`}
                    >
                      {holdUsed}/{holdMax}
                    </div>
                  </div>
                </div>

                {activeMealBuff && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      toggleCharacterSheet(true);
                    }}
                    className="px-2 py-0.5 border border-[#e5a93c]/80 bg-[#251a0a] text-[#f7dca0] text-[9.5px] font-sans font-extrabold inline-flex items-center gap-1 whitespace-nowrap hover:bg-[#33230d]"
                    title={`Repas actif : ${activeMealBuff.name} (${activeMealBuff.remainingCombats} combat(s) restant(s))`}
                  >
                    <Utensils className="w-3 h-3 text-[#e5a93c]" />
                    <span className="max-w-[110px] truncate">{activeMealBuff.name}</span>
                    <span className="text-[#9ce3dc] tabular-nums">
                      ({activeMealBuff.remainingCombats})
                    </span>
                  </button>
                )}

                {activeRoastBuff && (
                  <span
                    className={`px-2 py-0.5 border text-[9.5px] font-sans font-extrabold uppercase tracking-wider inline-flex items-center gap-1 whitespace-nowrap ${
                      activeRoastBuff === 'verbe_tranchant'
                        ? 'bg-[#21190a] border-[#e6c47c] text-[#f5d88f]'
                        : 'bg-[#2e1214] border-[#e05252] text-[#fca5a5]'
                    }`}
                  >
                    <MessageSquareQuote className="w-3 h-3" />
                    {activeRoastBuff === 'verbe_tranchant'
                      ? 'Verbe Tranchant'
                      : 'Risée du Port'}
                  </span>
                )}
              </div>
            </div>

            {/* Pinned Quest Tracker Card */}
            {pinnedQuestSummary && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  toggleQuestJournal(true);
                }}
                className="bd-panel px-2.5 py-1.5 border-[#4cf2df]/55 hover:border-[#4cf2df] bg-[#0c1317]/92 text-left flex items-center gap-2.5 max-w-sm transition-colors"
                title="Ouvrir le Journal de Quêtes [J]"
              >
                <div className="w-7 h-7 border border-[#4cf2df]/60 bg-[#081a1d] flex items-center justify-center shrink-0">
                  <Navigation
                    className="w-3.5 h-3.5 text-[#4cf2df] transition-transform duration-200"
                    style={{
                      transform: radar.objectiveBearing
                        ? `rotate(${Math.round(radar.objectiveBearing.angleDeg)}deg)`
                        : undefined,
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif text-[11px] font-bold text-[#f4ead4] truncate">
                      {pinnedQuestSummary.questTitle}
                    </span>
                    {radar.objectiveBearing && (
                      <span className="text-[10px] font-sans font-extrabold tabular-nums text-[#4cf2df] shrink-0">
                        {radar.objectiveBearing.arrived
                          ? 'Ici'
                          : `${radar.objectiveBearing.cardinal} · ${Math.round(radar.objectiveBearing.distance)}m`}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-sans text-[#b8d4d8] truncate">
                    {radar.objective?.inCurrentZone === false && radar.objective.destinationZoneId
                      ? `Cap ${ZONES[radar.objective.destinationZoneId]?.title ?? radar.objective.destinationZoneId} · `
                      : ''}
                    {pinnedQuestSummary.stepTitle}
                    {pinnedQuestSummary.counterText ? ` (${pinnedQuestSummary.counterText})` : ''}
                  </div>
                </div>
              </button>
            )}
          </div>
        )}

        {/* Right Cluster: RPG Quick Action Icons (C, I, J, K, M) + Audio + Settings */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleCharacterSheet();
            }}
            className={`bd-button relative px-2 py-1.5 text-[10.5px] font-sans font-semibold inline-flex items-center gap-1 ${
              pendingPoints > 0
                ? 'bg-[#251d0b] border-[#f2c86e] text-[#fae09e]'
                : 'bg-[#0d1114]/90 hover:bg-[#1a2228] text-[#e6dcc8]'
            }`}
            title="Fiche Personnage & Talents [C]"
          >
            <User className="w-3.5 h-3.5 text-[#e5bc5c]" />
            <span className="hidden md:inline">Fiche</span>
            <span className="text-[9.5px] opacity-80">(C)</span>
            {pendingPoints > 0 && (
              <span className="w-2 h-2 rounded-full bg-[#4cf2df] animate-pulse" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              openInventoryShop(null);
            }}
            className="bd-button px-2 py-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228] text-[#e6dcc8] text-[10.5px] font-sans font-semibold inline-flex items-center gap-1"
            title="Inventaire & Équipement [I]"
          >
            <Backpack className="w-3.5 h-3.5 text-[#d99a4e]" />
            <span className="hidden md:inline">Sac</span>
            <span className="text-[9.5px] opacity-80">(I)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleQuestJournal();
            }}
            className="bd-button px-2 py-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228] text-[#e6dcc8] text-[10.5px] font-sans font-semibold inline-flex items-center gap-1"
            title="Journal de Quêtes & Factions [J]"
          >
            <ScrollText className="w-3.5 h-3.5 text-[#e6c47c]" />
            <span className="hidden md:inline">Quêtes</span>
            <span className="text-[9.5px] opacity-80">(J)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleCodex();
            }}
            className="bd-button px-2 py-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228] text-[#e6dcc8] text-[10.5px] font-sans font-semibold inline-flex items-center gap-1"
            title="Codex · Bestiaire, Herbier, Lore & PNJ [K]"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#5ccbc2]" />
            <span className="hidden md:inline">Codex</span>
            <span className="text-[9.5px] opacity-80">(K)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleWorldMap();
            }}
            className="bd-button px-2 py-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228] text-[#e6dcc8] text-[10.5px] font-sans font-semibold inline-flex items-center gap-1"
            title={`Portulan [${glyph('map')}]`}
          >
            <MapIcon className="w-3.5 h-3.5 text-[#c89b4b]" />
            <span className="hidden md:inline">Carte</span>
            <span className="text-[9.5px] opacity-80">(M)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleMusicMuted();
            }}
            className="bd-button p-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228]"
            title="Musique"
          >
            <Music className={`w-3.5 h-3.5 ${musicMuted ? 'text-red-400' : 'text-[#c89b4b]'}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleAudioMuted();
            }}
            className="bd-button p-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228]"
            title="Effets sonores"
          >
            {audioMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-red-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#5ccbc2]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleSettings(true);
            }}
            className="bd-button p-1.5 bg-[#0d1114]/90 hover:bg-[#1a2228]"
            title="Options"
          >
            <Settings className="w-3.5 h-3.5 text-[#e6dcc8]" />
          </button>
        </div>
      </div>

      {/* BANNERS & TOASTS */}
      <div className="flex flex-col items-center gap-2 pointer-events-none my-auto">
        {rankBannerVisible && activeRankUpBanner && (
          <div className="bd-panel-parchment px-5 py-2 border-[#e6c47c] text-center">
            <div className="flex items-center justify-center gap-1.5 text-[10px] font-sans uppercase tracking-[0.2em] text-[#f2d68d] font-bold">
              <Award className="w-3.5 h-3.5" />
              <span>{activeRankUpBanner.title}</span>
            </div>
            <div className="font-serif text-sm font-bold text-[#ece3d0]">
              {activeRankUpBanner.subtitle}
            </div>
          </div>
        )}

        {regionBannerVisible && activeRegionBanner && !rankBannerVisible && (
          <div className="px-6 py-1.5 bg-gradient-to-r from-transparent via-[#090c0e]/90 to-transparent text-center border-y border-[#c89b4b]/40">
            <div className="font-serif text-base font-bold text-[#e6c47c] tracking-[0.14em] uppercase">
              {activeRegionBanner.title}
            </div>
            <div className="text-[11px] font-body italic text-parchment/75">
              {activeRegionBanner.subtitle}
            </div>
          </div>
        )}

        {activeTutorialId && (
          <div className="pointer-events-auto bd-panel px-3.5 py-2 max-w-sm border-[#5ccbc2]/60 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#5ccbc2] shrink-0 mt-0.5" />
            <div className="text-xs leading-snug">
              <div className="font-serif font-bold text-[#9ce3dc]">
                {TUTORIAL_TEXT[activeTutorialId].title}
              </div>
              <div className="text-parchment/85">
                {TUTORIAL_TEXT[activeTutorialId].body}
              </div>
            </div>
            <button
              type="button"
              onClick={dismissActiveTutorial}
              className="text-parchment/55 hover:text-parchment"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* TOAST STACK (bottom right above HUD) */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed right-3 bottom-20 z-30 flex flex-col items-end gap-1.5 max-w-xs">
          {toasts.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => removeToast(t.id)}
              className={`pointer-events-auto text-left px-3 py-1.5 border text-xs font-sans shadow-[2px_3px_10px_rgba(0,0,0,0.85)] ${
                t.tone === 'danger'
                  ? 'bg-[#2b1114]/95 border-[#d95b5b]/80 text-[#fecaca]'
                  : t.tone === 'amber'
                    ? 'bg-[#241b0c]/95 border-[#c89b4b]/80 text-[#f3d48c]'
                    : t.tone === 'cyan'
                      ? 'bg-[#0e2326]/95 border-[#5ccbc2]/80 text-[#a8f2eb]'
                      : 'bg-[#101519]/95 border-[#455056] text-[#e6dcc8]'
              }`}
            >
              {t.text}
            </button>
          ))}
        </div>
      )}

      {/* BOTTOM BAR: Hero Vitals (Level/XP/Écus/Pts) + Center Ribbon/Boat + Quick Spell/Cidre */}
      <div
        className={`flex items-end justify-between gap-2 ${
          isSceneInterior ? 'flex-wrap lg:flex-nowrap' : 'flex-wrap'
        }`}
      >
        {/* Left: Hero Vitals with Level, XP Bar, Écus & Blinking Spendable Points Badge */}
        <div className="pointer-events-auto bd-panel px-2.5 py-1.5 flex items-center gap-2.5 min-w-[260px] shrink-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiClick();
              toggleCharacterSheet(true);
            }}
            className="w-12 h-12 border-2 border-[#07090b] ring-1 ring-[#c89b4b]/70 hover:ring-[#4cf2df] overflow-hidden shrink-0 transition-all"
            style={{
              background:
                'radial-gradient(ellipse at 50% 42%, rgba(200, 155, 75, 0.24) 0%, rgba(28, 38, 44, 0.65) 60%, rgba(9, 12, 14, 0.96) 100%)',
            }}
            title="Ouvrir la Fiche Personnage [C]"
          >
            <img
              src={heroTokenUrl}
              alt={cls.name}
              className="w-full h-full object-contain scale-[1.65] translate-y-[22%]"
            />
          </button>

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              <span className="font-serif font-bold text-[#f2e8d2] truncate">
                {cls.name}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="px-1.5 py-[1px] bg-[#1a150c] border border-[#c89b4b]/75 text-[#f2d68d] font-sans text-[10px] font-extrabold tabular-nums">
                  Niv. {displayLevel}
                </span>
                {pendingPoints > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      toggleCharacterSheet(true);
                    }}
                    className="px-1.5 py-[1px] bg-[#0e2a2d] border border-[#4cf2df] text-[#98fff4] font-sans text-[9.5px] font-extrabold tabular-nums animate-pulse"
                    title={`${statPoints} pts d'attributs · ${talentPoints} pts de talent à dépenser`}
                  >
                    +{pendingPoints} pts
                  </button>
                )}
              </div>
            </div>

            {/* HP Bar */}
            <div className="relative h-2.5 bg-[#07090b] border border-black overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#7f1d1d] to-[#c94a4a] transition-all duration-150"
                style={{ width: `${hpPct}%` }}
              />
            </div>

            {/* Slim XP Bar */}
            <div
              className="relative h-1 bg-[#07090b] border border-black/80 overflow-hidden"
              title={`XP : ${xp} (${Math.round(levelInfo.progressRatio * 100)}% vers Niv. ${displayLevel + 1})`}
            >
              <div
                className="h-full bg-gradient-to-r from-[#4cf2df] to-[#e5bc5c] transition-all duration-300"
                style={{ width: `${Math.round(levelInfo.progressRatio * 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[10px] font-sans text-parchment/85 tabular-nums">
              <span>
                {Math.round(hp)}/{maxHp} PV
              </span>
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex items-center gap-0.5 text-[#f2d68d] font-bold"
                  title="Écus de Bretagne"
                >
                  <Coins className="w-3 h-3 text-[#e5bc5c]" />
                  {ecus}
                </span>
                <span className="text-[#9ce3dc]" title="Essence d'Ys en réserve">
                  {essenceYs} Ess.
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Center: Compact Single-Row Interior Hotspot Ribbon OR Boat Gauge OR Foot Interact Prompt */}
        {isSceneInterior && activePlateId ? (
          <div className="pointer-events-auto bd-panel-parchment px-1.5 py-1 flex items-center gap-1 flex-nowrap overflow-x-auto min-w-0 max-w-full bg-[#0d1114]/85">
            {plateHotspots
              .filter((hs) => !hs.action.startsWith('exit:'))
              .map((hs) => {
                const isNpc = hs.action.startsWith('npc:');
                const isContracts = hs.action === 'service:contracts';
                const isChart = hs.action === 'service:chart';
                return (
                  <button
                    key={hs.id}
                    type="button"
                    onClick={() => handleHotspotClick(hs)}
                    className="bd-button px-2 py-1 bg-[#16191c]/90 hover:bg-[#23211a] border-[#c89b4b]/45 text-[#f0e6d2] text-[10.5px] font-sans font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {isNpc ? (
                      <MessageSquareQuote className="w-3.5 h-3.5 text-[#c89b4b] shrink-0" />
                    ) : isContracts ? (
                      <ScrollText className="w-3.5 h-3.5 text-[#e6c47c] shrink-0" />
                    ) : isChart ? (
                      <MapIcon className="w-3.5 h-3.5 text-[#5ccbc2] shrink-0" />
                    ) : (
                      <Flame className="w-3.5 h-3.5 text-[#f2a93b] shrink-0" />
                    )}
                    <span>{hs.label}</span>
                  </button>
                );
              })}
          </div>
        ) : mode === 'EXPLORATION_BOAT' ? (
          <div className="pointer-events-auto bd-panel-parchment px-3 py-1.5 flex items-center gap-3">
            {/* Hull pips */}
            <div className="flex flex-col gap-0.5">
              <span className="text-[9.5px] font-sans uppercase text-parchment/70">Coque</span>
              <div className="flex items-center gap-1">
                {Array.from({ length: maxHull }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-3 h-2.5 border border-black ${
                      i < boatHull ? 'bg-[#d99a4e]' : 'bg-[#2a1517]'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Bilge */}
            <div className="flex items-center gap-1 pl-2 border-l border-parchment/15 text-[10.5px] font-sans">
              <Droplets
                className={`w-3.5 h-3.5 ${
                  boatBilge > 60 ? 'text-[#e05252]' : 'text-[#5ccbc2]'
                }`}
              />
              <span className="tabular-nums font-bold text-[#e6dcc8]">
                {Math.round(boatBilge)}%
              </span>
            </div>

            {/* Swell Cadence Gauge & Combo */}
            <div className="flex items-center gap-2 pl-2 border-l border-parchment/15">
              <Waves className="w-3.5 h-3.5 text-[#7de0d8]" />
              <div className="w-24 space-y-0.5">
                <div className="flex justify-between text-[9.5px] font-sans text-parchment/75 leading-none">
                  <span>Houle</span>
                  <span className="text-[#f2d68d] font-bold">
                    {boatSpeedKnots.toFixed(1)} nds
                  </span>
                </div>
                <div className="relative h-2 bg-[#07090b] border border-black overflow-hidden">
                  <div className="absolute inset-y-0 left-[35%] w-[30%] bg-[#5ccbc2]/30" />
                  <div
                    className={`absolute inset-y-0 w-1.5 ${
                      boatRowFeedback === 'perfect'
                        ? 'bg-[#f2d68d]'
                        : boatRowFeedback === 'miss'
                          ? 'bg-[#e05252]'
                          : 'bg-[#5ccbc2]'
                    }`}
                    style={{
                      left: `${((Math.sin(boatSwellPhase) + 1) / 2) * 100}%`,
                      transform: 'translateX(-50%)',
                    }}
                  />
                </div>
              </div>
              <span
                className={`px-1.5 py-0.5 border text-[10.5px] font-serif font-extrabold tabular-nums ${
                  swellCombo >= 3
                    ? 'bg-[#2b200a] border-[#f2c86e] text-[#ffd97d]'
                    : swellCombo >= 2
                      ? 'bg-[#10262b] border-[#5ccbc2] text-[#98f5eb]'
                      : 'bg-[#121619] border-[#384247] text-parchment/75'
                }`}
              >
                ×{Math.max(1, swellCombo)}
              </span>
            </div>

            {interactPrompt && (
              <div className="px-2 py-0.5 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[10.5px] uppercase inline-flex items-center gap-1">
                <Anchor className="w-3 h-3" />
                [{glyph('interact')}] {interactPrompt.label}
              </div>
            )}
          </div>
        ) : (
          interactPrompt &&
          mode === 'EXPLORATION_FOOT' && (
            <div className="pointer-events-auto bd-panel-parchment px-3.5 py-1.5 border-[#e6c47c]/80 flex items-center gap-2">
              <span className="px-1.5 py-0.5 bg-[#c89b4b] text-[#090c0e] font-sans font-extrabold text-[10.5px]">
                {glyph('interact')}
              </span>
              <div className="leading-tight">
                <div className="font-serif text-xs font-bold text-[#f2e8d2]">
                  {interactPrompt.label}
                </div>
                {interactPrompt.sublabel && (
                  <div className="text-[10px] font-sans text-[#9ce3dc]">
                    {interactPrompt.sublabel}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {/* Right: Quick Spell [R] + Cidre */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {mode === 'EXPLORATION_FOOT' && (
            <button
              type="button"
              disabled={!spellReady}
              onClick={() => {
                soundEngine.playUiClick();
                window.dispatchEvent(new CustomEvent('pab:cast-overworld-spell'));
              }}
              className={`bd-button px-2.5 py-1.5 text-[11px] font-sans font-bold inline-flex items-center gap-1.5 ${
                spellReady
                  ? 'bg-[#0e2326]/95 border-[#5ccbc2]/70 text-[#9ce3dc]'
                  : 'bg-[#101417]/90 border-[#394248] text-parchment/55'
              }`}
              title={`${cls.magicName} [${glyph('spell')}]`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>[{glyph('spell')}]</span>
              <span className="hidden sm:inline">{cls.magicName}</span>
            </button>
          )}

          {mode !== 'EXPLORATION_BOAT' && (
            <button
              type="button"
              disabled={!canUseCidre}
              onClick={() => {
                soundEngine.playUiClick();
                useExplorationCidre();
              }}
              className={`bd-button px-2.5 py-1.5 text-[11px] font-sans font-bold inline-flex items-center gap-1.5 ${
                canUseCidre
                  ? 'bg-[#21190c]/95 border-[#c89b4b]/75 text-[#f2d68d]'
                  : 'bg-[#101417]/90 border-[#394248] text-parchment/55'
              }`}
              title={`Cidre de Ker-Ys [${glyph('cidre')}]`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>[{glyph('cidre')}]</span>
              <span className="tabular-nums">×{cidreCount}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
