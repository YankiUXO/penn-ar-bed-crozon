import React from 'react';
import {
  Anchor,
  Compass,
  Gem,
  RefreshCw,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { LORE_STELES } from '../config/crozonWorld';
import { RELIC_LIST, RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { runtimeState, useGameStore } from '../state/gameStore';

export const VictoryOverlay: React.FC = () => {
  const classId = useGameStore((s) => s.classId);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const bossDefeated = useGameStore((s) => s.bossDefeated);
  const relics = useGameStore((s) => s.relics);
  const readSteles = useGameStore((s) => s.readSteles);
  const yann = useGameStore((s) => s.yann);
  const setMode = useGameStore((s) => s.setMode);
  const resetSlice = useGameStore((s) => s.resetSlice);

  const cls = CHARACTER_CLASSES[classId];
  const revealedSecrets = yann.secrets.filter((s) => s.status === 'revealed');

  const handleContinueExplore = () => {
    soundEngine.playUiClick();
    const boat = runtimeState.boat as { z: number; vx: number; vz: number };
    boat.z = -31.0;
    boat.vx = 0;
    boat.vz = 0;
    setMode('BOAT');
  };

  const handleRestart = () => {
    soundEngine.playUiClick();
    resetSlice();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080a]/85 backdrop-blur-sm p-4">
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-20 mix-blend-luminosity"
        style={{ backgroundImage: `url('${import.meta.env.BASE_URL}art/cove-boat.jpeg')` }}
      />

      <div className="bd-panel-parchment w-full max-w-2xl overflow-hidden border-[#c89b4b]/65">
        {/* Hero BD Artwork Banner */}
        <div className="relative h-48 w-full border-b border-[#384044] overflow-hidden">
          <img
            src={`${import.meta.env.BASE_URL}art/cove-boat.jpeg`}
            alt="La Passe du Large"
            className="w-full h-full object-cover object-center opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#100f0d] via-[#100f0d]/45 to-transparent" />
          <div className="absolute top-3 left-4 inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#090c0e]/90 border border-[#c89b4b]/55 text-[10.5px] font-sans uppercase tracking-[0.22em] text-[#c89b4b]">
            <Trophy className="w-3.5 h-3.5" />
            <span>Vertical Slice Accompli</span>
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
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Shield className="w-3 h-3 text-[#c89b4b]" />
                Lignée
              </div>
              <div className="font-serif text-sm font-bold text-[#e6dcc8] mt-0.5">{cls.name}</div>
            </div>

            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Skull className="w-3 h-3 text-[#cf6969]" />
                Sonneur &amp; Menhir
              </div>
              <div className="font-serif text-sm font-bold text-[#7de0d8] mt-0.5">
                {bossDefeated
                  ? 'Sonneur Englouti vaincu'
                  : banishedWraiths
                  ? 'Spectres bannis'
                  : menhirActivated
                  ? 'Menhir éveillé'
                  : 'Intact'}
              </div>
            </div>

            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Compass className="w-3 h-3 text-[#86d4a8]" />
                Yann le Veilleur
              </div>
              <div className="font-serif text-sm font-bold text-[#86d4a8] mt-0.5">
                Confiance {yann.trust >= 0 ? `+${yann.trust}` : yann.trust}
              </div>
            </div>

            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Gem className="w-3 h-3 text-[#c89b4b]" />
                Reliques d&apos;Ys
              </div>
              <div className="font-serif text-sm font-bold text-[#e6c47c] mt-0.5">
                {relics.length} / {RELIC_LIST.length} obtenues
              </div>
            </div>

            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <ScrollText className="w-3 h-3 text-[#5ccbc2]" />
                Stèles Anciennes
              </div>
              <div className="font-serif text-sm font-bold text-[#7de0d8] mt-0.5">
                {readSteles.length} / {LORE_STELES.length} déchiffrées
              </div>
            </div>

            <div className="p-2.5 bg-[#090c0e]/85 border border-[#2f373b]">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Anchor className="w-3 h-3 text-[#c89b4b]" />
                Secrets d&apos;Ys
              </div>
              <div className="font-serif text-sm font-bold text-[#c89b4b] mt-0.5">
                {revealedSecrets.length} / {yann.secrets.length} révélés
              </div>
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
              className="bd-button flex-1 py-3 px-4 bg-[#141a1e] hover:bg-[#1f282e] text-[#e6dcc8] font-serif font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Compass className="w-4 h-4 text-[#5ccbc2]" />
              <span>Continuer à explorer la crique</span>
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="bd-button flex-1 py-3 px-4 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-serif font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Recommencer avec une autre classe</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
