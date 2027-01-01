import React from 'react';
import {
  Anchor,
  Compass,
  Lock,
  MapPin,
  Sparkles,
  Swords,
  Waves,
  X,
} from 'lucide-react';
import {
  ENCOUNTER_SITES,
  FAST_TRAVEL_POINTS,
  LORE_STELES,
  ZONES,
  type ZoneId,
  worldToParchmentUV,
} from '../config/worldContract';
import { SEA_SALVAGE_NODES } from '../config/seaEvents';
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

const SECRET_PIN_COORDS: Record<string, { label: string; u: number; v: number }> = {
  compas_amers_reef_hint: { label: 'Amers des Récifs (Yann)', u: 0.42, v: 0.49 },
  salvage_fog_chest: { label: 'Coffre de Brume Est (Gwenole)', u: 0.42, v: 0.57 },
  wreck_iroise: { label: "Épave d'Iroise (Soazig)", u: 0.45, v: 0.61 },
  spectral_cache_chapel: { label: 'Cache de la Chapelle (Gwenola)', u: 0.44, v: 0.47 },
  salvage_pen_hir_abyss: { label: 'Épave des Abysses (Malo)', u: 0.145, v: 0.615 },
  spectral_cache_pen_hir: { label: 'Cache de la Vigie (Nolwenn)', u: 0.195, v: 0.515 },
  pen_hir_seal_clue: { label: 'Sceau de Pen-Hir (Nolwenn)', u: 0.11, v: 0.55 },
};

export const WorldMapModal: React.FC = () => {
  const worldMapOpen = useGameStore((s) => s.worldMapOpen);
  const toggleWorldMap = useGameStore((s) => s.toggleWorldMap);
  const mode = useGameStore((s) => s.mode);
  const zoneId = useGameStore((s) => s.zoneId);
  const unlockedSeaLanes = useGameStore((s) => s.unlockedSeaLanes);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const readSteles = useGameStore((s) => s.readSteles);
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

  const unlockedLandings = FAST_TRAVEL_POINTS.filter(
    (pt) => pt.playableInSlice && isZoneUnlocked(pt.zoneId)
  );
  const crozonLandings = unlockedLandings.filter((pt) => pt.zoneId === 'crozon_rade');
  const penHirLandings = unlockedLandings.filter((pt) => pt.zoneId === 'pen_hir');

  const unlockedEncounterTotal = ENCOUNTER_SITES.filter(
    (s) => s.playableInSlice && isZoneUnlocked(s.zoneId)
  ).length;
  const unlockedSteleTotal = LORE_STELES.filter((s) => isZoneUnlocked(s.zoneId)).length;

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/85 backdrop-blur-[2px] p-2.5 sm:p-4 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[94vh] flex flex-col border-[#c89b4b]/65 overflow-hidden">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-[#3a3328] bg-[#0e0c09]/95 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#c89b4b]" />
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] leading-tight">
                Portulan de la Rade &amp; du Finistère
              </h2>
              <p className="text-[11px] font-body italic text-parchment/65">
                Penn-ar-Bed V2 · Passes maritimes, escales &amp; secrets de joute
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
            aria-label="Fermer le portulan"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Body: Parchment Map + Sidebar */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Living Parchment Portolan */}
          <div className="lg:col-span-8 relative bg-[#12100d] border-b lg:border-b-0 lg:border-r border-[#343c40] overflow-hidden min-h-[340px]">
            <img
              src={mapImgUrl}
              alt="Portulan du Finistère"
              className="w-full h-full object-cover opacity-90"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090c0e]/70 via-transparent to-[#090c0e]/45" />

            {/* Zone Rectangles & Status Badges */}
            {ZONE_ORDER.map((zid) => {
              const z = ZONES[zid];
              const isActive = zid === zoneId;
              const laneUnlocked = unlockedSeaLanes.includes(zid);
              const canTravel = isZoneUnlocked(zid);
              const { u0, v0, u1, v1 } = z.parchmentRect;
              const rectClass = isActive
                ? 'border-[#5ccbc2] bg-[#5ccbc2]/10 shadow-[inset_0_0_20px_rgba(92,203,194,0.2)]'
                : canTravel
                  ? 'border-[#e6c47c] bg-[#e6c47c]/15 hover:bg-[#e6c47c]/25 hover:border-[#f2d68d] cursor-pointer'
                  : laneUnlocked
                    ? 'border-[#e6c47c]/75 bg-[#e6c47c]/10'
                    : 'border-parchment/25 bg-[#090c0e]/55';
              const rectStyle = {
                left: `${u0 * 100}%`,
                top: `${v0 * 100}%`,
                width: `${(u1 - u0) * 100}%`,
                height: `${(v1 - v0) * 100}%`,
              };
              const titlePillClass = `px-1.5 py-0.5 text-[8.5px] sm:text-[9px] font-sans font-extrabold uppercase tracking-wide leading-tight ${
                isActive
                  ? 'bg-[#0c2226]/95 text-[#9ce3dc] border border-[#5ccbc2]/70'
                  : canTravel || laneUnlocked
                    ? 'bg-[#261c0a]/95 text-[#f2d68d] border border-[#e6c47c]'
                    : 'bg-[#090c0e]/90 text-parchment/75 border border-parchment/25'
              }`;
              const statusPill = isActive ? (
                <span className="px-1.5 py-[1px] bg-[#0c2226]/95 border border-[#5ccbc2]/60 text-[8px] sm:text-[8.5px] font-sans font-bold uppercase text-[#9ce3dc] leading-tight whitespace-nowrap">
                  Zone active
                </span>
              ) : (
                <span className="px-1.5 py-[1px] bg-[#090c0e]/90 text-[8px] sm:text-[8.5px] font-sans uppercase text-parchment/80 leading-tight whitespace-normal">
                  {canTravel
                    ? zid === 'pen_hir'
                      ? 'Appareiller'
                      : 'Retourner'
                    : laneUnlocked
                      ? 'Aperçu Post-Slice'
                      : zid === 'pen_hir'
                        ? 'Après Sonneur + Banque'
                        : 'Extension Post-Slice'}
                </span>
              );

              if (canTravel) {
                return (
                  <button
                    key={zid}
                    type="button"
                    onClick={() => handleTravelZone(zid)}
                    title={
                      isActive
                        ? `${z.title} (zone active)`
                        : zid === 'pen_hir'
                          ? 'Appareiller vers Pointe de Pen-Hir'
                          : 'Retourner à la Rade de Crozon'
                    }
                    className={`absolute z-0 border transition-all text-left ${rectClass}`}
                    style={rectStyle}
                  >
                    <span
                      className={`pointer-events-none absolute bottom-full left-0 mb-1 z-20 whitespace-nowrap ${titlePillClass}`}
                    >
                      {z.title}
                    </span>
                    <span className="pointer-events-none absolute top-full left-0 mt-1 z-20">
                      {statusPill}
                    </span>
                  </button>
                );
              }

              return (
                <div
                  key={zid}
                  className={`absolute z-0 border transition-all flex flex-col justify-between p-1.5 ${rectClass}`}
                  style={rectStyle}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className={`whitespace-normal break-words ${titlePillClass}`}>
                      {z.title}
                    </span>
                    {!laneUnlocked && (
                      <Lock className="w-3 h-3 text-parchment/65 shrink-0 mt-0.5" />
                    )}
                  </div>
                  <div className="self-start">{statusPill}</div>
                </div>
              );
            })}

            {/* Roast-Revealed Secret Pins */}
            {revealedPortolanSecrets.map((pinId) => {
              const pin = SECRET_PIN_COORDS[pinId];
              if (!pin) return null;
              return (
                <div
                  key={pinId}
                  title={pin.label}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center pointer-events-auto"
                  style={{ left: `${pin.u * 100}%`, top: `${pin.v * 100}%` }}
                >
                  <span className="w-4 h-4 rounded-full bg-[#f2c86e] border-2 border-[#090c0e] shadow-[0_0_12px_rgba(242,200,110,0.85)] flex items-center justify-center">
                    <Sparkles className="w-2.5 h-2.5 text-[#090c0e]" />
                  </span>
                </div>
              );
            })}

            {/* Fast Travel Pins in Active / Unlocked Zones */}
            {unlockedLandings.map((pt) => (
              <button
                key={pt.id}
                type="button"
                onClick={() => {
                  soundEngine.playUiClick();
                  fastTravelTo(pt.id);
                }}
                title={`Voyage rapide : ${pt.title}`}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 group"
                style={{ left: `${pt.mapU * 100}%`, top: `${pt.mapV * 100}%` }}
              >
                <span
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.9)] ${
                    pt.zoneId === 'pen_hir'
                      ? 'bg-[#261c0a] border-[#e6c47c] group-hover:bg-[#e6c47c]'
                      : 'bg-[#0c1b1e] border-[#5ccbc2] group-hover:bg-[#5ccbc2]'
                  }`}
                >
                  <Anchor
                    className={`w-2.5 h-2.5 ${
                      pt.zoneId === 'pen_hir'
                        ? 'text-[#f2d68d] group-hover:text-[#090c0e]'
                        : 'text-[#9ce3dc] group-hover:text-[#090c0e]'
                    }`}
                  />
                </span>
              </button>
            ))}

            {/* Player Live Position */}
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30"
              style={{ left: `${playerU * 100}%`, top: `${playerV * 100}%` }}
              title="Votre position"
            >
              <span className="block w-3.5 h-3.5 rotate-45 bg-[#f2a93b] border-2 border-[#090c0e] shadow-[0_0_12px_#f2a93b]" />
            </div>
          </div>

          {/* Right: Traversée, Escales, Rencontres, Passes & Secrets */}
          <aside className="lg:col-span-4 p-3.5 space-y-3.5 bg-[#0c0f12]/95">
            {/* Cross-Zone Sea Lane Action Button */}
            {penHirUnlocked && (
              <section className="space-y-1.5">
                {zoneId === 'crozon_rade' ? (
                  <button
                    type="button"
                    onClick={() => handleTravelZone('pen_hir')}
                    className="bd-button w-full px-2.5 py-2 bg-[#c89b4b] hover:bg-[#d8ac5e] border-[#f2d68d] text-[#090c0e] font-serif text-[10.5px] font-extrabold uppercase tracking-[0.04em] leading-snug flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0" />
                    <span>Appareiller vers Pointe{'\u00A0'}de{'\u00A0'}Pen{'\u2011'}Hir</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTravelZone('crozon_rade')}
                    className="bd-button w-full px-2.5 py-2 bg-[#5ccbc2] hover:bg-[#77dcd4] border-[#9ce3dc] text-[#090c0e] font-serif text-[10.5px] font-extrabold uppercase tracking-[0.04em] leading-snug flex items-center justify-center gap-1.5"
                  >
                    <Anchor className="w-3.5 h-3.5 shrink-0" />
                    <span>Retourner à la Rade{'\u00A0'}de{'\u00A0'}Crozon</span>
                  </button>
                )}
              </section>
            )}

            {/* Fast Travel List */}
            <section className="space-y-2">
              <div className="space-y-1">
                <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#5ccbc2] font-bold flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Escales · Rade de Crozon</span>
                </div>
                {crozonLandings.map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      fastTravelTo(pt.id);
                    }}
                    className="bd-button w-full px-2.5 py-1.5 bg-[#12181c] hover:bg-[#19252b] border-[#354248] text-left flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-serif text-xs font-bold text-[#ece3d0] truncate">
                        {pt.title}
                      </div>
                      <div className="text-[10px] font-sans text-parchment/60 truncate">
                        {pt.subtitle}
                      </div>
                    </div>
                    <span className="text-[9.5px] font-sans uppercase text-[#5ccbc2] shrink-0">
                      Aller
                    </span>
                  </button>
                ))}
              </div>

              {penHirUnlocked && penHirLandings.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-parchment/10">
                  <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Escales · Pointe de Pen-Hir</span>
                  </div>
                  {penHirLandings.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        fastTravelTo(pt.id);
                      }}
                      className="bd-button w-full px-2.5 py-1.5 bg-[#18140d] hover:bg-[#241c10] border-[#c89b4b]/45 text-left flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-serif text-xs font-bold text-[#f2e8d2] truncate">
                          {pt.title}
                        </div>
                        <div className="text-[10px] font-sans text-parchment/65 truncate">
                          {pt.subtitle}
                        </div>
                      </div>
                      <span className="text-[9.5px] font-sans uppercase text-[#e6c47c] shrink-0">
                        Aller
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Roast-Revealed Secret Pins */}
            <section className="space-y-1.5 pt-2 border-t border-parchment/15">
              <div className="text-[10.5px] font-sans uppercase tracking-[0.18em] text-[#e6c47c] font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Secrets révélés par joute ({revealedPortolanSecrets.length})</span>
              </div>
              {revealedPortolanSecrets.length === 0 ? (
                <p className="text-[11px] font-body italic text-parchment/60">
                  Menez des joutes verbales avec Yann, Gwenole, Soazig, Gwenola, Malo et Nolwenn pour révéler des épaves et caches sur la carte.
                </p>
              ) : (
                <div className="space-y-1">
                  {revealedPortolanSecrets.map((pinId) => {
                    const meta = SECRET_PIN_COORDS[pinId];
                    const salvage = SEA_SALVAGE_NODES.find((n) => n.id === pinId);
                    return (
                      <div
                        key={pinId}
                        className="px-2.5 py-1.5 bg-[#1e170b] border border-[#c89b4b]/55 text-xs font-body text-[#f2d68d]"
                      >
                        <div className="font-serif font-bold text-[#f5e6c0]">
                          {meta?.label ?? salvage?.title ?? pinId}
                        </div>
                        {salvage && (
                          <div className="text-[10px] font-sans text-parchment/70">
                            {salvage.subtitle}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Sea Lane Progress */}
            <section className="space-y-1.5 pt-2 border-t border-parchment/15 text-[11px] font-sans">
              <div className="text-[10.5px] uppercase tracking-[0.18em] text-[#9ce3dc] font-bold flex items-center gap-1.5">
                <Waves className="w-3.5 h-3.5" />
                <span>État de la Traversée</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-center">
                <div className="p-1.5 bg-[#101519] border border-[#2f393e]">
                  <div className="text-[9.5px] text-parchment/60 uppercase">Épreuves</div>
                  <div className="font-bold text-[#e6c47c] tabular-nums">
                    {purifiedWaysides.length}/{unlockedEncounterTotal}
                  </div>
                </div>
                <div className="p-1.5 bg-[#101519] border border-[#2f393e]">
                  <div className="text-[9.5px] text-parchment/60 uppercase">Stèles</div>
                  <div className="font-bold text-[#7de0d8] tabular-nums">
                    {readSteles.length}/{unlockedSteleTotal}
                  </div>
                </div>
              </div>
              <div
                className={`p-2 border text-[10.5px] flex items-center gap-2 ${
                  penHirCleared || penHirUnlocked
                    ? 'bg-[#0e241f] border-[#4ec9a0]/70 text-[#86f2c7]'
                    : 'bg-[#121619] border-[#333c41] text-parchment/70'
                }`}
              >
                <Swords className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {penHirCleared
                    ? 'Sceau de Pen-Hir brisé ! Yeun Elez inscrit (Post-Slice).'
                    : penHirUnlocked
                      ? 'Passe de Pen-Hir déverrouillée !'
                      : bossDefeated
                        ? 'Rentrez banquer au Havre pour ouvrir Pen-Hir.'
                        : 'Battez le Sonneur Englouti pour ouvrir Pen-Hir.'}
                </span>
              </div>
            </section>
          </aside>
        </div>

        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/95 flex items-center justify-between text-[10.5px] font-sans text-parchment/60 shrink-0">
          <span>
            {penHirUnlocked
              ? 'Cliquez sur une passe ouverte ou une ancre pour naviguer entre Crozon et Pen-Hir.'
              : 'Cliquez sur une ancre pour voyager rapidement dans la Rade de Crozon.'}
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-parchment/25 text-parchment/85">
              {glyph('cancel')}
            </kbd>{' '}
            fermer
          </span>
        </footer>
      </div>
    </div>
  );
};
