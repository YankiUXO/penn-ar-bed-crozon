import React from 'react';
import {
  Anchor,
  CheckCircle2,
  Compass,
  Gem,
  Landmark,
  Lock,
  MapPin,
  Navigation,
  ScrollText,
  Sparkles,
  Swords,
  Waves,
  X,
} from 'lucide-react';
import {
  PLAYABLE_SLICE_RELIC_IDS,
  QUESTS_CATALOG,
  QUEST_LIST,
  getPinnedQuestObjective,
} from '../config/quests';
import { SEA_SALVAGE_NODES } from '../config/seaEvents';
import {
  ENCOUNTER_SITES,
  FAST_TRAVEL_POINTS,
  type FastTravelPointDef,
  LORE_STELES,
  ZONES,
  type ZoneId,
  worldToParchmentUV,
} from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import { useInputPrompts } from '../engine/input/inputManager';
import { runtimeState, useGameStore } from '../state/gameStore';

const ZONE_ORDER: ReadonlyArray<ZoneId> = [
  'crozon_rade',
  'pen_hir',
  'yeun_elez',
  'brasparts',
  'roch_ruz',
];

const ZONE_MAP_SHORT_LABEL: Record<ZoneId, string> = {
  crozon_rade: 'Rade de Crozon',
  pen_hir: 'Pen-Hir',
  yeun_elez: 'Yeun Elez',
  brasparts: 'Brasparts',
  roch_ruz: "Roc'h Ruz",
};

const FAST_TRAVEL_KIND_LABEL: Record<FastTravelPointDef['kind'], string> = {
  quay: 'Port',
  tavern: 'Auberge',
  chapel: 'Phare & Chapelle',
  menhir: 'Sanctuaire',
  landmark: 'Vigie',
};

const SECRET_PIN_COORDS: Record<string, { label: string; u: number; v: number }> = {
  compas_amers_reef_hint: { label: 'Amers des Récifs (Yann)', u: 0.42, v: 0.49 },
  salvage_fog_chest: { label: 'Coffre de Brume Est (Gwenole)', u: 0.42, v: 0.57 },
  wreck_iroise: { label: "Épave d'Iroise (Soazig)", u: 0.45, v: 0.61 },
  spectral_cache_chapel: { label: 'Cache de la Chapelle (Gwenola)', u: 0.44, v: 0.47 },
  salvage_pen_hir_abyss: { label: 'Épave des Abysses (Malo)', u: 0.145, v: 0.615 },
  spectral_cache_pen_hir: { label: 'Cache de la Vigie (Nolwenn)', u: 0.195, v: 0.515 },
  pen_hir_seal_clue: { label: 'Sceau de Pen-Hir (Nolwenn)', u: 0.11, v: 0.55 },
};

function CompassCorners({
  colorClass,
}: {
  colorClass: string;
}) {
  return (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 ${colorClass}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 ${colorClass}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-0 left-0 w-2.5 h-2.5 border-b-2 border-l-2 ${colorClass}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2 ${colorClass}`}
      />
    </>
  );
}

export const WorldMapModal: React.FC = () => {
  const worldMapOpen = useGameStore((s) => s.worldMapOpen);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const toggleQuestJournal = useGameStore((s) => s.toggleQuestJournal);
  const mode = useGameStore((s) => s.mode);
  const zoneId = useGameStore((s) => s.zoneId);
  const unlockedSeaLanes = useGameStore((s) => s.unlockedSeaLanes);
  const discoveredFastTravel = useGameStore((s) => s.discoveredFastTravel);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const readSteles = useGameStore((s) => s.readSteles);
  const relics = useGameStore((s) => s.relics);
  const quests = useGameStore((s) => s.quests);
  const pinnedQuestId = useGameStore((s) => s.pinnedQuestId);
  const revealedPortolanSecrets = useGameStore((s) => s.revealedPortolanSecrets);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const travelToZone = useGameStore((s) => s.travelToZone);
  const fastTravelTo = useGameStore((s) => s.fastTravelTo);

  const { glyph } = useInputPrompts();

  if (!worldMapOpen) return null;

  const baseUrl = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const mapImgUrl = `${baseUrl}world/finistere_parchment_map.png`;

  const actorX = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.x : runtimeState.player.x;
  const actorZ = mode === 'EXPLORATION_BOAT' ? runtimeState.boat.z : runtimeState.player.z;
  const [playerU, playerV] = worldToParchmentUV(zoneId, actorX, actorZ);

  const isZoneUnlocked = (zid: ZoneId) =>
    ZONES[zid].playable && (zid === 'crozon_rade' || unlockedSeaLanes.includes(zid));
  const penHirUnlocked = isZoneUnlocked('pen_hir');

  const isPointDiscovered = (pt: FastTravelPointDef) =>
    pt.playableInSlice && isZoneUnlocked(pt.zoneId) && discoveredFastTravel.includes(pt.id);

  const slicePoints = FAST_TRAVEL_POINTS.filter((pt) => pt.playableInSlice);
  const crozonPoints = slicePoints.filter((pt) => pt.zoneId === 'crozon_rade');
  const penHirPoints = slicePoints.filter((pt) => pt.zoneId === 'pen_hir');

  const pinnedObjective = getPinnedQuestObjective(quests, pinnedQuestId, zoneId);
  const pinnedQuestDef = pinnedQuestId ? QUESTS_CATALOG[pinnedQuestId] : null;
  const pinnedUV = pinnedObjective
    ? worldToParchmentUV(pinnedObjective.zoneId, pinnedObjective.x, pinnedObjective.z)
    : null;

  const unlockedEncounterTotal = ENCOUNTER_SITES.filter(
    (s) => s.playableInSlice && isZoneUnlocked(s.zoneId)
  ).length;
  const unlockedSteleTotal = LORE_STELES.filter((s) => isZoneUnlocked(s.zoneId)).length;
  const sliceQuestTotal = QUEST_LIST.filter(
    (q) => q.playableInSlice && quests[q.id]?.status !== 'locked'
  ).length;
  const completedQuestCount = QUEST_LIST.filter(
    (q) => q.playableInSlice && quests[q.id]?.status === 'completed'
  ).length;
  const sliceRelicsOwned = PLAYABLE_SLICE_RELIC_IDS.filter((rid) =>
    relics.includes(rid)
  ).length;

  const handleClose = () => {
    soundEngine.playUiClick();
    toggleWorldMap(false);
  };

  const handleTravelZone = (targetZoneId: ZoneId) => {
    if (!isZoneUnlocked(targetZoneId)) return;
    soundEngine.playUiClick();
    if (targetZoneId === zoneId) {
      toggleWorldMap(false);
      return;
    }
    travelToZone(targetZoneId);
  };

  const renderFastTravelRow = (pt: FastTravelPointDef) => {
    const zoneOpen = isZoneUnlocked(pt.zoneId);
    const discovered = isPointDiscovered(pt);
    const kindLabel = FAST_TRAVEL_KIND_LABEL[pt.kind];

    return (
      <div
        key={pt.id}
        className={`px-2.5 py-1.5 border flex items-center justify-between gap-2 ${
          discovered
            ? 'bg-[#201911] border-[#665034]'
            : 'bg-[#14110d] border-[#332a20] opacity-75'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {discovered ? (
              <CheckCircle2 className="w-3 h-3 text-[#5ccbc2] shrink-0" />
            ) : (
              <Lock className="w-3 h-3 text-[#8f8370] shrink-0" />
            )}
            <span className="font-serif text-xs font-bold text-[#f2e8d2] truncate">
              {pt.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 text-[9.5px] font-sans">
            <span className="px-1 py-[1px] bg-[#120e0a] border border-[#443728] text-[#d8c4a0] uppercase">
              {kindLabel}
            </span>
            <span
              className={`font-bold uppercase ${
                discovered ? 'text-[#7beae0]' : 'text-[#a3947d]'
              }`}
            >
              {discovered ? 'Découvert' : zoneOpen ? 'À découvrir' : 'Verrouillé'}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={!discovered}
          onClick={() => {
            if (!discovered) return;
            soundEngine.playUiClick();
            fastTravelTo(pt.id);
          }}
          className={`bd-button px-2.5 py-1 text-[10px] font-sans font-extrabold uppercase shrink-0 ${
            discovered
              ? 'bg-[#c89b4b] hover:bg-[#dcaf5f] border-[#f2d68d] text-[#0b0907]'
              : 'bg-[#181410] border-[#3a3126] text-[#7e7362] cursor-not-allowed'
          }`}
          title={
            discovered
              ? `Voyage rapide immédiat vers ${pt.title}`
              : zoneOpen
                ? 'Explorez ce port ou ce phare pour débloquer son voyage rapide'
                : 'Ouvrez la passe maritime pour accéder à cette zone'
          }
        >
          {discovered ? 'Voyager' : 'Fermé'}
        </button>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080b]/80 backdrop-blur-[2px] p-2 sm:p-4 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[94vh] flex flex-col border-[#c89b4b]/70 overflow-hidden">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-[#4a3b28] bg-gradient-to-r from-[#17120c] via-[#1c150e] to-[#14100b] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 border border-[#c89b4b]/65 bg-[#0e0b08] flex items-center justify-center shrink-0">
              <Compass className="w-[18px] h-[18px] text-[#e6c47c]" />
            </div>
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#f2e8d2] leading-tight">
                Portulan de la Rade &amp; du Finistère
              </h2>
              <p className="text-[11px] font-body italic text-[#d8c8ad]/75">
                Voyage rapide entre ports &amp; phares découverts · Objectif de quête &amp; secrets
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="bd-button p-1.5 bg-[#1a140e] hover:bg-[#281f15] text-[#f2e8d2]"
            aria-label="Fermer le portulan"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Body: Aspect-Locked Parchment Map + Harmonized Inked-Parchment Sidebar */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Aspect-locked 1:1 Portolan Canvas */}
          <div className="lg:col-span-8 bg-[#16110c] border-b lg:border-b-0 lg:border-r border-[#463826] flex items-center justify-center p-2.5 sm:p-3.5">
            <div className="relative aspect-square w-full max-w-[min(100%,calc(94vh-136px))] mx-auto overflow-hidden border-2 border-[#07090b] shadow-[inset_0_0_0_1px_rgba(200,155,75,0.28),0_10px_28px_rgba(0,0,0,0.85)] bg-[#1f1810]">
              <img
                src={mapImgUrl}
                alt="Portulan du Finistère"
                className="block w-full h-full object-contain opacity-95"
                draggable={false}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#120d08]/45 via-transparent to-[#120d08]/25" />

              {/* Zone Compass-Corner Markers & Wax Seal Badges */}
              {ZONE_ORDER.map((zid) => {
                const z = ZONES[zid];
                const shortLabel = ZONE_MAP_SHORT_LABEL[zid];
                const isActive = zid === zoneId;
                const laneUnlocked = unlockedSeaLanes.includes(zid);
                const canTravel = isZoneUnlocked(zid);
                const { u0, v0, u1, v1 } = z.parchmentRect;

                const washClass = isActive
                  ? 'bg-[#c89b4b]/10 shadow-[inset_0_0_24px_rgba(200,155,75,0.16)]'
                  : canTravel
                    ? 'bg-[#e6c47c]/10 hover:bg-[#e6c47c]/20 cursor-pointer'
                    : 'bg-[#120e0a]/50';

                const cornerClass = isActive
                  ? 'border-[#e6c47c]'
                  : canTravel
                    ? 'border-[#d4a34a]/90'
                    : laneUnlocked
                      ? 'border-[#a58654]/65'
                      : 'border-[#5a4d3c]/70';

                const rectStyle = {
                  left: `${u0 * 100}%`,
                  top: `${v0 * 100}%`,
                  width: `${(u1 - u0) * 100}%`,
                  height: `${(v1 - v0) * 100}%`,
                };

                const labelPlateClass = isActive
                  ? 'bg-[#2a1711]/95 text-[#f6dfb0] border-[#c89b4b]'
                  : canTravel
                    ? 'bg-[#23190d]/95 text-[#f2d68d] border-[#d4a34a]/85'
                    : 'bg-[#120e0a]/95 text-[#d2c3aa]/85 border-[#4e4131]';

                const statusText = isActive
                  ? 'Zone active'
                  : canTravel
                    ? zid === 'pen_hir'
                      ? 'Appareiller'
                      : 'Retourner'
                    : zid === 'pen_hir'
                      ? 'Route scellée'
                      : laneUnlocked
                        ? 'Brumes'
                        : 'Terres scellées';

                const statusTooltip = isActive
                  ? `${z.title} (zone active)`
                  : canTravel
                    ? zid === 'pen_hir'
                      ? 'Appareiller vers Pointe de Pen-Hir'
                      : 'Retourner à la Rade de Crozon'
                    : zid === 'pen_hir'
                      ? bossDefeated
                        ? 'Regagnez le Havre de Ker-Ys pour ouvrir la route'
                        : 'Vaincre le Sonneur pour ouvrir la route'
                      : 'Brumes impénétrables';

                const sealColor = isActive
                  ? 'bg-[#9b2c2c] border-[#f2c86e]'
                  : canTravel
                    ? 'bg-[#b5812e] border-[#f5dfa4]'
                    : 'bg-[#2c241b] border-[#6b5b45]';

                const content = (
                  <>
                    <CompassCorners colorClass={cornerClass} />
                    <span
                      className={`pointer-events-none inline-flex items-center gap-1 px-1.5 py-0.5 border text-[9px] font-serif font-bold tracking-wide leading-none whitespace-nowrap shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${labelPlateClass}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-block w-2 h-2 rotate-45 border shrink-0 ${sealColor}`}
                      />
                      <span>{shortLabel}</span>
                      {!canTravel && !laneUnlocked && (
                        <Lock className="w-2.5 h-2.5 text-[#b9a78c]/75 shrink-0" />
                      )}
                    </span>
                    <span
                      className={`pointer-events-none inline-block px-1.5 py-[2px] border text-[8.5px] font-sans font-semibold uppercase tracking-wider leading-none whitespace-nowrap shadow-[0_2px_6px_rgba(0,0,0,0.8)] ${
                        isActive
                          ? 'bg-[#1a130c]/95 border-[#c89b4b]/75 text-[#f2d68d]'
                          : canTravel
                            ? 'bg-[#2b1f0c]/95 border-[#e6c47c]/85 text-[#f6e3ae]'
                            : 'bg-[#120e0a]/95 border-[#4a3e2f] text-[#c7b79e]/80'
                      }`}
                    >
                      {statusText}
                    </span>
                  </>
                );

                if (canTravel) {
                  return (
                    <button
                      key={zid}
                      type="button"
                      onClick={() => handleTravelZone(zid)}
                      title={statusTooltip}
                      className={`absolute z-10 flex flex-col items-start justify-between p-1.5 transition-all text-left ${washClass}`}
                      style={rectStyle}
                    >
                      <span className="pointer-events-none absolute -top-5 left-0 z-20 inline-flex items-center gap-1 px-1.5 py-0.5 border text-[9px] font-serif font-bold tracking-wide leading-none whitespace-nowrap shadow-[0_2px_6px_rgba(0,0,0,0.85)] bg-[#23190d]/95 text-[#f6dfb0] border-[#c89b4b]">
                        <span
                          aria-hidden="true"
                          className={`inline-block w-2 h-2 rotate-45 border shrink-0 ${sealColor}`}
                        />
                        <span>{shortLabel}</span>
                      </span>
                      <CompassCorners colorClass={cornerClass} />
                      <span />
                      <span
                        className={`pointer-events-none inline-block px-1.5 py-[2px] border text-[8.5px] font-sans font-semibold uppercase tracking-wider leading-none whitespace-nowrap shadow-[0_2px_6px_rgba(0,0,0,0.8)] ${
                          isActive
                            ? 'bg-[#1a130c]/95 border-[#c89b4b]/75 text-[#f2d68d]'
                            : 'bg-[#2b1f0c]/95 border-[#e6c47c]/85 text-[#f6e3ae]'
                        }`}
                      >
                        {statusText}
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={zid}
                    title={statusTooltip}
                    className={`absolute z-0 flex flex-col items-start justify-between p-1.5 transition-all ${washClass}`}
                    style={rectStyle}
                  >
                    {content}
                  </div>
                );
              })}

              {/* Roast-Revealed Secret Wax Pins */}
              {revealedPortolanSecrets.map((pinId) => {
                const pin = SECRET_PIN_COORDS[pinId];
                if (!pin) return null;
                return (
                  <div
                    key={pinId}
                    title={pin.label}
                    className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-auto"
                    style={{ left: `${pin.u * 100}%`, top: `${pin.v * 100}%` }}
                  >
                    <span className="w-4 h-4 rotate-45 bg-[#d9a23b] border-2 border-[#090705] shadow-[0_0_12px_rgba(242,200,110,0.85)] flex items-center justify-center">
                      <Sparkles className="w-2.5 h-2.5 -rotate-45 text-[#090705]" />
                    </span>
                  </div>
                );
              })}

              {/* Fast Travel Anchor Seals (Discovered vs Locked) */}
              {slicePoints
                .filter((pt) => isZoneUnlocked(pt.zoneId))
                .map((pt) => {
                  const discovered = isPointDiscovered(pt);
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      disabled={!discovered}
                      onClick={() => {
                        if (!discovered) return;
                        soundEngine.playUiClick();
                        fastTravelTo(pt.id);
                      }}
                      title={
                        discovered
                          ? `Voyage rapide (${FAST_TRAVEL_KIND_LABEL[pt.kind]}) : ${pt.title}`
                          : `${pt.title} — À découvrir sur place pour débloquer le voyage rapide`
                      }
                      className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 group ${
                        discovered ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                      }`}
                      style={{ left: `${pt.mapU * 100}%`, top: `${pt.mapV * 100}%` }}
                    >
                      <span
                        className={`w-[19px] h-[19px] border-2 flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.92)] transition-transform ${
                          discovered
                            ? 'bg-[#172226] border-[#4cf2df] group-hover:scale-110 group-hover:bg-[#4cf2df]'
                            : 'bg-[#1c1712] border-[#665947]'
                        }`}
                      >
                        {discovered ? (
                          pt.kind === 'chapel' || pt.kind === 'landmark' ? (
                            <Landmark className="w-2.5 h-2.5 text-[#9ef8ee] group-hover:text-[#071012]" />
                          ) : (
                            <Anchor className="w-2.5 h-2.5 text-[#9ef8ee] group-hover:text-[#071012]" />
                          )
                        ) : (
                          <Lock className="w-2.5 h-2.5 text-[#a89a84]" />
                        )}
                      </span>
                    </button>
                  );
                })}

              {/* Pinned Quest Objective Pin (Runic Cyan Diamond) */}
              {pinnedObjective && pinnedUV && (
                <div
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-30"
                  style={{ left: `${pinnedUV[0] * 100}%`, top: `${pinnedUV[1] * 100}%` }}
                  title={`Quête épinglée : ${pinnedQuestDef?.title ?? ''} — ${pinnedObjective.label}`}
                >
                  <span className="w-5 h-5 rotate-45 bg-[#0a2a2e] border-2 border-[#4cf2df] shadow-[0_0_16px_rgba(76,242,223,0.95)] flex items-center justify-center animate-pulse">
                    <Navigation className="w-2.5 h-2.5 -rotate-45 text-[#9cfbf0]" />
                  </span>
                </div>
              )}

              {/* Player Live Position (Crimson-Gold Wax Marker) */}
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30"
                style={{ left: `${playerU * 100}%`, top: `${playerV * 100}%` }}
                title="Votre position"
              >
                <span className="block w-3.5 h-3.5 rotate-45 bg-[#c94a38] border-2 border-[#f6dfa6] shadow-[0_0_12px_rgba(242,169,59,0.9)]" />
              </div>
            </div>
          </div>

          {/* Right: Harmonized Dark Inked Parchment Sidebar */}
          <aside className="lg:col-span-4 p-3.5 space-y-3.5 bg-gradient-to-b from-[#1a150f] via-[#15110c] to-[#110d09] text-[#efe5d0]">
            {/* Pinned Quest Objective Card */}
            {pinnedObjective && pinnedQuestDef && (
              <section className="p-2.5 bg-[#0d1c1f] border border-[#4cf2df]/70 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-sans uppercase tracking-[0.16em] text-[#7beae0] font-extrabold inline-flex items-center gap-1">
                    <Navigation className="w-3 h-3" />
                    <span>Objectif épinglé</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      toggleQuestJournal(true);
                    }}
                    className="text-[10px] font-sans font-bold text-[#e5bc5c] hover:underline"
                  >
                    Journal
                  </button>
                </div>
                <div className="font-serif text-xs font-bold text-[#f4ead4]">
                  {pinnedQuestDef.title}
                </div>
                <div className="text-[11px] font-body text-[#c2e4e6] leading-snug">
                  {pinnedObjective.label}
                </div>
              </section>
            )}

            {/* Cross-Zone Sea Lane Action Button */}
            {penHirUnlocked && (
              <section className="space-y-1.5">
                {zoneId === 'crozon_rade' ? (
                  <button
                    type="button"
                    onClick={() => handleTravelZone('pen_hir')}
                    className="bd-button w-full px-2.5 py-2 bg-[#c89b4b] hover:bg-[#d8ac5e] border-[#f2d68d] text-[#0c0906] font-serif text-[11px] font-extrabold uppercase tracking-[0.04em] leading-snug flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0" />
                    <span>Appareiller vers Pointe{'\u00A0'}de{'\u00A0'}Pen{'\u2011'}Hir</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTravelZone('crozon_rade')}
                    className="bd-button w-full px-2.5 py-2 bg-[#a88240] hover:bg-[#c89b4b] border-[#f2d68d] text-[#0c0906] font-serif text-[11px] font-extrabold uppercase tracking-[0.04em] leading-snug flex items-center justify-center gap-1.5"
                  >
                    <Anchor className="w-3.5 h-3.5 shrink-0" />
                    <span>Retourner à la Rade{'\u00A0'}de{'\u00A0'}Crozon</span>
                  </button>
                )}
              </section>
            )}

            {/* Fast Travel List with Discovered / Locked Badges */}
            <section className="space-y-2.5">
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#c89b4b]" />
                    <span>Voyage Rapide · Crozon</span>
                  </span>
                  <span className="text-[10px] text-[#7beae0] tabular-nums">
                    {crozonPoints.filter((p) => isPointDiscovered(p)).length}/{crozonPoints.length}
                  </span>
                </div>
                {crozonPoints.map(renderFastTravelRow)}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[#433625]">
                <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#f2d68d] font-bold flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#e6c47c]" />
                    <span>Voyage Rapide · Pen-Hir</span>
                  </span>
                  <span className="text-[10px] text-[#7beae0] tabular-nums">
                    {penHirPoints.filter((p) => isPointDiscovered(p)).length}/{penHirPoints.length}
                  </span>
                </div>
                {penHirPoints.map(renderFastTravelRow)}
              </div>
            </section>

            {/* Roast-Revealed Secret Pins */}
            <section className="space-y-1.5 pt-2 border-t border-[#433625]">
              <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Secrets révélés par joute ({revealedPortolanSecrets.length})</span>
              </div>
              {revealedPortolanSecrets.length === 0 ? (
                <p className="text-[11.5px] font-body italic text-[#d2c3aa]/75 leading-snug">
                  Menez des joutes verbales avec Yann, Gwenole, Soazig, Gwenola, Malo et Nolwenn pour révéler des épaves et caches sur le portulan.
                </p>
              ) : (
                <div className="space-y-1">
                  {revealedPortolanSecrets.map((pinId) => {
                    const meta = SECRET_PIN_COORDS[pinId];
                    const salvage = SEA_SALVAGE_NODES.find((n) => n.id === pinId);
                    return (
                      <div
                        key={pinId}
                        className="px-2.5 py-1.5 bg-[#251b0e] border border-[#b08338]/70 text-xs font-body text-[#f2d68d]"
                      >
                        <div className="font-serif font-bold text-[#f7e9c7]">
                          {meta?.label ?? salvage?.title ?? pinId}
                        </div>
                        {salvage && (
                          <div className="text-[10px] font-sans text-[#d8c8ad]/80">
                            {salvage.subtitle}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Zone Progression Summary (Steles, Relics, Quests, Encounters) */}
            <section className="space-y-1.5 pt-2 border-t border-[#433625] text-[11px] font-sans">
              <div className="text-[10.5px] uppercase tracking-[0.18em] text-[#d9c095] font-bold flex items-center gap-1.5">
                <Waves className="w-3.5 h-3.5 text-[#c89b4b]" />
                <span>Progression de Zone</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-center">
                <div className="p-1.5 bg-[#1e1710] border border-[#453827]">
                  <div className="text-[9.5px] text-[#ccbba0]/75 uppercase">Stèles</div>
                  <div className="font-bold text-[#e6dcc8] tabular-nums">
                    {readSteles.length}/{unlockedSteleTotal}
                  </div>
                </div>
                <div className="p-1.5 bg-[#1e1710] border border-[#453827]">
                  <div className="text-[9.5px] text-[#ccbba0]/75 uppercase inline-flex items-center gap-1 justify-center">
                    <Gem className="w-2.5 h-2.5 text-[#d8b4fe]" />
                    <span>Reliques</span>
                  </div>
                  <div className="font-bold text-[#ead0ff] tabular-nums">
                    {sliceRelicsOwned}/{PLAYABLE_SLICE_RELIC_IDS.length}
                  </div>
                </div>
                <div className="p-1.5 bg-[#1e1710] border border-[#453827]">
                  <div className="text-[9.5px] text-[#ccbba0]/75 uppercase inline-flex items-center gap-1 justify-center">
                    <ScrollText className="w-2.5 h-2.5 text-[#5ccbc2]" />
                    <span>Quêtes</span>
                  </div>
                  <div className="font-bold text-[#8ff7ec] tabular-nums">
                    {completedQuestCount}/{sliceQuestTotal}
                  </div>
                </div>
                <div className="p-1.5 bg-[#1e1710] border border-[#453827]">
                  <div className="text-[9.5px] text-[#ccbba0]/75 uppercase">Épreuves</div>
                  <div className="font-bold text-[#f2d68d] tabular-nums">
                    {purifiedWaysides.length}/{unlockedEncounterTotal}
                  </div>
                </div>
              </div>
              <div
                className={`p-2 border text-[11px] flex items-center gap-2 leading-snug ${
                  penHirCleared || penHirUnlocked
                    ? 'bg-[#1f2618] border-[#78a863]/75 text-[#d7e8c4]'
                    : 'bg-[#1d1710] border-[#4c3e2b] text-[#ded0b8]'
                }`}
              >
                <Swords className="w-3.5 h-3.5 shrink-0 text-[#c89b4b]" />
                <span>
                  {penHirCleared
                    ? 'Sceau de Pen-Hir brisé ! Les brumes du Yeun Elez frémissent à l’est.'
                    : penHirUnlocked
                      ? 'Passe de Pen-Hir ouverte à votre étrave !'
                      : bossDefeated
                        ? 'Regagnez le Havre de Ker-Ys pour ouvrir la route de Pen-Hir.'
                        : 'Vaincre le Sonneur Englouti pour ouvrir la route de Pen-Hir.'}
                </span>
              </div>
            </section>
          </aside>
        </div>

        <footer className="px-4 py-2 border-t border-[#433625] bg-[#120e0a] flex items-center justify-between text-[10.5px] font-sans text-[#d5c5ab]/80 shrink-0">
          <span>
            Cliquez sur une escale découverte (cyan) pour voyager instantanément, ou suivez le
            losange cyan de votre quête épinglée.
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#1d1710] border border-[#564631] text-[#f2e8d2]">
              {glyph('cancel')}
            </kbd>{' '}
            fermer
          </span>
        </footer>
      </div>
    </div>
  );
};
