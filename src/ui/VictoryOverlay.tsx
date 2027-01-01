import React from 'react';
import {
  Award,
  Bell,
  CheckCircle2,
  Circle,
  Compass,
  Gem,
  Lock,
  MapPin,
  RefreshCw,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { countFinistereSeals } from '../config/bounties';
import { CHARACTER_CLASSES } from '../config/classes';
import {
  ENCOUNTER_SITES,
  LORE_STELES,
  WORLD_REGIONS,
  type WorldRegionId,
} from '../config/worldContract';
import { DifficultyId, getDifficultyConfig } from '../config/difficulty';
import { RELIC_LIST, RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { runtimeState, useGameStore } from '../state/gameStore';

const ALL_REGION_IDS = Object.keys(WORLD_REGIONS) as WorldRegionId[];

function getDifficultyCrestClass(id: DifficultyId): string {
  switch (id) {
    case 'annwn':
      return 'bg-[#361114]/95 border-[#e06666] text-[#fca5a5] shadow-[0_0_14px_rgba(220,38,38,0.35)]';
    case 'recit':
      return 'bg-[#102226]/95 border-[#5ccbc2]/70 text-[#9ce3dc]';
    case 'veilleur':
    default:
      return 'bg-[#261c0d]/95 border-[#e6c47c]/80 text-[#f2d68d]';
  }
}

export const VictoryOverlay: React.FC = () => {
  const classId = useGameStore((s) => s.classId);
  const rank = useGameStore((s) => s.rank);
  const purifiedWaysides = useGameStore((s) => s.purifiedWaysides);
  const lowestDifficultyUsed = useGameStore((s) => s.lowestDifficultyUsed);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);
  const trueEndingArmed = useGameStore((s) => s.trueEndingArmed);
  const discoveredRegions = useGameStore((s) => s.discoveredRegions);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);
  const yannState = useGameStore((s) => s.npcs.yann);
  const revealedPortolanSecrets = useGameStore((s) => s.revealedPortolanSecrets);
  const setMode = useGameStore((s) => s.setMode);
  const returnToTitle = useGameStore((s) => s.returnToTitle);

  const cls = CHARACTER_CLASSES[classId];
  const earnedDifficulty = getDifficultyConfig(lowestDifficultyUsed);
  const yann = {
    trust: yannState?.reputation ?? 0,
    secrets: revealedPortolanSecrets.map((id) => ({ id, title: id, status: 'revealed' as const })),
  };
  const WAYSIDE_SITES = ENCOUNTER_SITES;
  const revealedSecrets = yann.secrets;
  const sealsCount = countFinistereSeals({
    penHirCleared,
    yeunElezCleared,
    rochRuzCleared,
  });

  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const artUrl = `${normalizedBase}art/cove-boat.webp`;

  const handleContinueExplore = () => {
    soundEngine.playUiClick();
    const boat = runtimeState.boat as { z: number; vx: number; vz: number };
    boat.z = 54.0;
    boat.vx = 0;
    boat.vz = 0;
    setMode('EXPLORATION_BOAT');
  };

  const handleReturnTitle = () => {
    soundEngine.playUiClick();
    returnToTitle();
  };

  const remainingForTrueEnding = [
    { done: penHirCleared, label: 'Pointe de Pen-Hir' },
    { done: yeunElezCleared, label: 'Gouffre du Youdig (Yeun Elez)' },
    { done: rochRuzCleared, label: "Vigie de Roc'h Ruz (Monts d'Arrée)" },
    { done: braspartsBellRung, label: 'Cloche de Brasparts (Mont Saint-Michel)' },
  ];

  const isTrueEnding = braspartsBellRung || trueEndingArmed;

  if (isTrueEnding) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#040709]/90 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
        <div
          className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-25"
          style={{ backgroundImage: `url('${artUrl}')` }}
        />

        <div className="bd-panel-parchment w-full max-w-4xl max-h-[96vh] flex flex-col overflow-hidden border-[#e6c47c] ring-1 ring-[#5ccbc2]/45 shadow-[0_0_50px_rgba(92,203,194,0.2),0_0_24px_rgba(200,155,75,0.28)]">
          {/* Elevated True Ending Banner */}
          <div className="relative h-28 sm:h-32 w-full border-b border-[#c89b4b]/55 overflow-hidden shrink-0">
            <img
              src={artUrl}
              alt="Le Voile Déchiré"
              className="w-full h-full object-cover object-center opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090c0e] via-[#0d191c]/55 to-transparent" />
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#c89b4b] via-[#5ccbc2] to-[#c89b4b]" />

            <div className="absolute top-2.5 left-4 right-4 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#090c0e]/90 border border-[#e6c47c]/80 text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#f2d68d] shadow-[0_0_16px_rgba(200,155,75,0.35)]">
                <Bell className="w-3 h-3 text-[#5ccbc2]" />
                <span>Fin Véritable · Le Glas de Brasparts</span>
              </div>

              <div
                title={`Mode minimal utilisé sur l'expédition : ${earnedDifficulty.label}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 border text-[10px] font-sans font-extrabold uppercase tracking-[0.18em] ${getDifficultyCrestClass(
                  earnedDifficulty.id
                )}`}
              >
                <Shield className="w-3 h-3" />
                <span>Mode {earnedDifficulty.label}</span>
              </div>
            </div>

            <div className="absolute bottom-2 left-4 right-4">
              <h1 className="font-serif text-xl sm:text-2xl font-extrabold text-[#f5ebd4] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] leading-tight">
                Fin Véritable : Le Voile Déchiré
              </h1>
              <p className="text-xs italic text-[#9ce3dc] mt-0.5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] leading-tight">
                De Pen-Hir jusqu&apos;aux cimes de Roc&apos;h Ruz, l&apos;airain de Saint-Michel a
                couvert le glas d&apos;Ys : la brume d&apos;Iroise s&apos;ouvre devant votre étrave.
              </p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-2.5">
            {/* Poetic Breton Chronicle */}
            <div className="px-3.5 py-2 bg-[#0c1416]/85 border-l-2 border-[#5ccbc2] border-y border-r border-r-[#c89b4b]/30 border-y-[#c89b4b]/30 font-body italic text-[12.5px] leading-snug text-[#e6dcc8]/90">
              «&nbsp;Lorsque les trois sceaux cédèrent — le grès de Pen-Hir, la tourbe noire du
              Youdig et le quartz glacé de Roc&apos;h Ruz — Frère Ronan tendit la corde de chanvre.
              Trois coups d&apos;airain fendirent les nuages d&apos;Arrée, répondant aux flèches
              englouties d&apos;Ys. Les veilleurs de Crozon se souviendront longtemps du{' '}
              <span className="text-[#e6c47c] not-italic font-semibold">{cls.name}</span> qui
              rendit la mer d&apos;Iroise aux vivants.&nbsp;»
            </div>

            {/* Run Summary Strip (8 cols: Lignée + Rang + Pierres + Sceaux + Reliques + Stèles + Régions) */}
            <div className="grid grid-cols-2 sm:grid-cols-8 gap-1.5 text-center">
              <div className="sm:col-span-2 p-1.5 bg-[#090c0e]/90 border border-[#c89b4b]/40">
                <div className="text-[9px] font-sans uppercase tracking-wider text-parchment/60">
                  Lignée
                </div>
                <div className="font-serif text-xs font-bold text-[#e6dcc8] mt-0.5 leading-tight">
                  {cls.name}
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#c89b4b]/60">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Rang</div>
                <div className="font-serif text-sm font-bold text-[#f2d68d] tabular-nums leading-tight mt-0.5">
                  {rank}
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#a78bfa]/50">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Pierres</div>
                <div className="font-serif text-sm font-bold text-[#c4b5fd] tabular-nums leading-tight mt-0.5">
                  {purifiedWaysides.length}/{WAYSIDE_SITES.length}
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#c89b4b]/55">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Sceaux</div>
                <div className="font-serif text-sm font-bold text-[#e6c47c] tabular-nums leading-tight mt-0.5">
                  {sealsCount}/3
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#c89b4b]/45">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Reliques</div>
                <div className="font-serif text-sm font-bold text-[#e6c47c] tabular-nums leading-tight mt-0.5">
                  {relics.length}/{RELIC_LIST.length}
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#5ccbc2]/45">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Stèles</div>
                <div className="font-serif text-sm font-bold text-[#7de0d8] tabular-nums leading-tight mt-0.5">
                  {readSteles.length}/{LORE_STELES.length}
                </div>
              </div>
              <div className="p-1.5 bg-[#090c0e]/90 border border-[#5ccbc2]/45">
                <div className="text-[9px] font-sans uppercase text-parchment/60">Régions</div>
                <div className="font-serif text-sm font-bold text-[#7de0d8] tabular-nums leading-tight mt-0.5">
                  {discoveredRegions.length}/{ALL_REGION_IDS.length}
                </div>
              </div>
            </div>

            {/* Full 9-Relic & 9-Region Chronicle Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {/* 9 Relics */}
              <div className="p-2.5 bg-[#090c0e]/85 border border-[#c89b4b]/40 space-y-1.5">
                <div className="text-[10px] font-sans uppercase tracking-[0.18em] text-[#c89b4b] font-bold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Gem className="w-3.5 h-3.5" />
                    Reliques d&apos;Ys
                  </span>
                  <span className="tabular-nums">
                    {relics.length}/{RELIC_LIST.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-[3px]">
                  {RELIC_LIST.map((def) => {
                    const owned = relics.includes(def.id);
                    return (
                      <div
                        key={def.id}
                        className={`px-2 py-[3px] border text-[11px] font-body leading-tight flex items-center justify-between gap-2 ${
                          owned
                            ? 'bg-[#1e170d]/90 border-[#c89b4b]/55 text-[#f0dca8]'
                            : 'bg-[#0b0e10]/70 border-[#262d31] text-parchment/45 italic'
                        }`}
                      >
                        <span className="truncate">{owned ? def.name : 'Relique voilée'}</span>
                        {owned ? (
                          <CheckCircle2 className="w-3 h-3 text-[#c89b4b] shrink-0" />
                        ) : (
                          <Lock className="w-3 h-3 text-parchment/35 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 9 Regions */}
              <div className="p-2.5 bg-[#090c0e]/85 border border-[#5ccbc2]/40 space-y-1.5">
                <div className="text-[10px] font-sans uppercase tracking-[0.18em] text-[#5ccbc2] font-bold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    Chronique du Finistère
                  </span>
                  <span className="tabular-nums">
                    {discoveredRegions.length}/{ALL_REGION_IDS.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-[3px]">
                  {ALL_REGION_IDS.map((rid) => {
                    const visited = discoveredRegions.includes(rid);
                    const reg = WORLD_REGIONS[rid];
                    return (
                      <div
                        key={rid}
                        className={`px-2 py-[3px] border text-[11px] font-body leading-tight flex items-center justify-between gap-2 ${
                          visited
                            ? 'bg-[#0e2226]/85 border-[#5ccbc2]/45 text-[#a8e9e2]'
                            : 'bg-[#0b0e10]/70 border-[#262d31] text-parchment/45 italic'
                        }`}
                      >
                        <span className="truncate" title={reg.title}>
                          {reg.title}
                        </span>
                        {visited ? (
                          <Sparkles className="w-3 h-3 text-[#5ccbc2] shrink-0" />
                        ) : (
                          <Circle className="w-3 h-3 text-parchment/30 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleContinueExplore}
                className="bd-button flex-1 py-2.5 px-4 bg-[#121d20] hover:bg-[#1a2b2f] border-[#5ccbc2]/60 text-[#e6dcc8] font-serif font-bold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <Compass className="w-4 h-4 text-[#5ccbc2]" />
                <span>Continuer à explorer le Finistère</span>
              </button>
              <button
                type="button"
                onClick={handleReturnTitle}
                className="bd-button flex-1 py-2.5 px-4 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retour au titre</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080a]/85 backdrop-blur-sm p-4 overflow-y-auto">
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-20 mix-blend-luminosity"
        style={{ backgroundImage: `url('${artUrl}')` }}
      />

      <div className="bd-panel-parchment w-full max-w-2xl max-h-[94vh] flex flex-col overflow-hidden border-[#c89b4b]/65">
        {/* Hero BD Artwork Banner */}
        <div className="relative h-40 sm:h-44 w-full border-b border-[#384044] overflow-hidden shrink-0">
          <img
            src={artUrl}
            alt="La Passe du Large"
            className="w-full h-full object-cover object-center opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#100f0d] via-[#100f0d]/45 to-transparent" />
          <div className="absolute top-3 left-4 right-4 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#090c0e]/90 border border-[#c89b4b]/55 text-[10.5px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
              <Trophy className="w-3.5 h-3.5" />
              <span>Traversée Accomplie</span>
            </div>
            <div
              title={`Mode minimal utilisé sur l'expédition : ${earnedDifficulty.label}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 border text-[10.5px] font-sans font-extrabold uppercase tracking-[0.18em] ${getDifficultyCrestClass(
                earnedDifficulty.id
              )}`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Mode {earnedDifficulty.label}</span>
            </div>
          </div>
          <div className="absolute bottom-3 left-5 right-5">
            <h1 className="font-serif text-2xl md:text-3xl font-extrabold text-[#ece3d0] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
              Au-Delà de la Passe du Large
            </h1>
            <p className="text-sm italic text-parchment/80">
              Votre étrave fend la houle d&apos;Iroise ; les balises de Crozon s&apos;effacent dans
              le crachin, cap vers les Flèches englouties d&apos;Ys.
            </p>
          </div>
        </div>

        {/* Run Summary */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Shield className="w-3 h-3 text-[#c89b4b]" />
                Lignée
              </div>
              <div className="font-serif text-xs sm:text-sm font-bold text-[#e6dcc8] mt-0.5 truncate">
                {cls.name}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#c89b4b]/45">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Award className="w-3 h-3 text-[#e6c47c]" />
                Rang
              </div>
              <div className="font-serif text-sm font-bold text-[#f2d68d] mt-0.5 tabular-nums">
                Rang {rank}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#a78bfa]/40">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-[#a78bfa]" />
                Pierres &amp; Dolmens
              </div>
              <div className="font-serif text-sm font-bold text-[#c4b5fd] mt-0.5 tabular-nums">
                {purifiedWaysides.length} / {WAYSIDE_SITES.length} purifiés
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Gem className="w-3 h-3 text-[#c89b4b]" />
                Reliques d&apos;Ys
              </div>
              <div className="font-serif text-sm font-bold text-[#e6c47c] mt-0.5 tabular-nums">
                {relics.length} / {RELIC_LIST.length}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Skull className="w-3 h-3 text-[#cf6969]" />
                Sonneur &amp; Menhir
              </div>
              <div className="font-serif text-xs font-bold text-[#7de0d8] mt-0.5 truncate">
                {bossDefeated
                  ? 'Sonneur vaincu'
                  : banishedWraiths
                  ? 'Spectres bannis'
                  : menhirActivated
                  ? 'Menhir éveillé'
                  : 'Intact'}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Compass className="w-3 h-3 text-[#86d4a8]" />
                Yann le Veilleur
              </div>
              <div className="font-serif text-xs sm:text-sm font-bold text-[#86d4a8] mt-0.5 tabular-nums">
                Confiance {yann.trust >= 0 ? `+${yann.trust}` : yann.trust}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <ScrollText className="w-3 h-3 text-[#5ccbc2]" />
                Stèles
              </div>
              <div className="font-serif text-sm font-bold text-[#7de0d8] mt-0.5 tabular-nums">
                {readSteles.length} / {LORE_STELES.length}
              </div>
            </div>

            <div className="p-2 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#c89b4b]" />
                Régions
              </div>
              <div className="font-serif text-sm font-bold text-[#c89b4b] mt-0.5 tabular-nums">
                {discoveredRegions.length} / {ALL_REGION_IDS.length}
              </div>
            </div>
          </div>

          {/* Antique-gold hint panel for True Ending */}
          <div className="p-3 bg-[#1c150b]/90 border border-[#c89b4b]/55 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-sans font-bold uppercase tracking-[0.18em] text-[#e6c47c] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#c89b4b]" />
                Pour débloquer la Fin Véritable
              </span>
              <span className="text-[10.5px] font-sans text-[#c89b4b] tabular-nums">
                {sealsCount}/3 sceaux brisés
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {remainingForTrueEnding.map((item) => (
                <div
                  key={item.label}
                  className={`px-2 py-1 border text-xs font-body flex items-center gap-1.5 ${
                    item.done
                      ? 'bg-[#0e2326]/70 border-[#5ccbc2]/45 text-[#9ce3dc]'
                      : 'bg-[#0b0e10]/80 border-[#383126] text-parchment/75'
                  }`}
                >
                  {item.done ? (
                    <CheckCircle2 className="w-3 h-3 text-[#5ccbc2] shrink-0" />
                  ) : (
                    <Circle className="w-3 h-3 text-[#c89b4b]/65 shrink-0" />
                  )}
                  <span className={item.done ? 'line-through decoration-[#5ccbc2]/50' : ''}>
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {(relics.length > 0 || revealedSecrets.length > 0) && (
            <div className="p-3 bg-[#090c0e]/80 border border-[#2f373b] space-y-1.5">
              <div className="text-[10.5px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#c89b4b]" />
                <span>Reliques &amp; Révélations emportées en mer :</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {relics.map((rid) => (
                  <span
                    key={rid}
                    className="px-2 py-0.5 bg-[#241b0e]/90 border border-[#c89b4b]/55 text-[#e6c47c] text-xs font-body"
                  >
                    {RELICS_CATALOG[rid].name}
                  </span>
                ))}
                {revealedSecrets.map((s) => (
                  <span
                    key={s.id}
                    className="px-2 py-0.5 bg-[#0d2224]/85 border border-[#5ccbc2]/45 text-[#7de0d8] text-xs font-body"
                  >
                    {s.title}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Action CTAs */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleContinueExplore}
              className="bd-button flex-1 py-2.5 px-4 bg-[#141a1e] hover:bg-[#1f282e] text-[#e6dcc8] font-serif font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Compass className="w-4 h-4 text-[#5ccbc2]" />
              <span>Continuer à explorer le Finistère</span>
            </button>
            <button
              type="button"
              onClick={handleReturnTitle}
              className="bd-button flex-1 py-2.5 px-4 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retour au titre</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
