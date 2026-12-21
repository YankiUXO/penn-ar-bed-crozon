import React from 'react';
import { Anchor, Compass, RefreshCw, Shield, Sparkles, Trophy } from 'lucide-react';
import { CHARACTER_CLASSES } from '../config/classes';
import { soundEngine } from '../engine/audio/soundEngine';
import { runtimeState, useGameStore } from '../state/gameStore';

export const VictoryOverlay: React.FC = () => {
  const classId = useGameStore((s) => s.classId);
  const menhirActivated = useGameStore((s) => s.menhirActivated);
  const banishedWraiths = useGameStore((s) => s.banishedWraiths);
  const yann = useGameStore((s) => s.yann);
  const setMode = useGameStore((s) => s.setMode);
  const resetSlice = useGameStore((s) => s.resetSlice);

  const cls = CHARACTER_CLASSES[classId];
  const revealedSecrets = yann.secrets.filter((s) => s.status === 'revealed');

  const handleContinueExplore = () => {
    soundEngine.playUiClick();
    // Place boat safely back inside the open channel so victory does not re-trigger immediately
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-granite-950/85 backdrop-blur-sm p-4">
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center opacity-25"
        style={{ backgroundImage: `url('${import.meta.env.BASE_URL}art/cove-boat.jpeg')` }}
      />

      <div className="bd-panel-parchment w-full max-w-2xl overflow-hidden">
        {/* Hero BD Artwork Banner */}
        <div className="relative h-52 w-full border-b-2 border-black overflow-hidden">
          <img
            src={`${import.meta.env.BASE_URL}art/cove-boat.jpeg`}
            alt="La Passe du Large"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151310] via-[#151310]/40 to-transparent" />
          <div className="absolute top-3 left-4 inline-flex items-center gap-1.5 px-2.5 py-1 bg-granite-950/90 border border-amberLantern/50 text-[11px] font-sans uppercase tracking-[0.2em] text-amberLantern">
            <Trophy className="w-3.5 h-3.5" />
            <span>Vertical Slice Accompli</span>
          </div>
          <div className="absolute bottom-3 left-5 right-5">
            <h1 className="font-serif text-2xl md:text-3xl font-extrabold text-parchment drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
              Au-Delà de la Passe du Large
            </h1>
            <p className="text-sm italic text-parchment/85">
              Votre étrave fend la houle d&apos;Iroise ; les balises de Crozon s&apos;effacent dans
              le crachin, cap vers les vestiges d&apos;Ys.
            </p>
          </div>
        </div>

        {/* Run Summary */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-2.5 bg-granite-950/75 border border-parchment/15">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Shield className="w-3 h-3 text-amberLantern" />
                Lignée
              </div>
              <div className="font-serif text-sm font-bold text-parchment mt-0.5">{cls.name}</div>
            </div>

            <div className="p-2.5 bg-granite-950/75 border border-parchment/15">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-annwnCyan" />
                Menhir &amp; Voile
              </div>
              <div className="font-serif text-sm font-bold text-annwnCyan mt-0.5">
                {banishedWraiths
                  ? 'Spectres bannis'
                  : menhirActivated
                  ? 'Menhir éveillé'
                  : 'Intact'}
              </div>
            </div>

            <div className="p-2.5 bg-granite-950/75 border border-parchment/15">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Compass className="w-3 h-3 text-emerald-300" />
                Yann le Veilleur
              </div>
              <div className="font-serif text-sm font-bold text-emerald-300 mt-0.5">
                Confiance {yann.trust >= 0 ? `+${yann.trust}` : yann.trust}
              </div>
            </div>

            <div className="p-2.5 bg-granite-950/75 border border-parchment/15">
              <div className="text-[10px] font-sans uppercase tracking-wider text-parchment/60 flex items-center gap-1">
                <Anchor className="w-3 h-3 text-amberLantern" />
                Secrets d&apos;Ys
              </div>
              <div className="font-serif text-sm font-bold text-amberLantern mt-0.5">
                {revealedSecrets.length} / {yann.secrets.length} révélés
              </div>
            </div>
          </div>

          {revealedSecrets.length > 0 && (
            <div className="p-3 bg-granite-950/60 border border-parchment/15 space-y-1">
              <div className="text-[11px] font-sans uppercase tracking-wider text-parchment/60">
                Révélations emportées en mer :
              </div>
              <div className="flex flex-wrap gap-1.5">
                {revealedSecrets.map((s) => (
                  <span
                    key={s.id}
                    className="px-2 py-0.5 bg-annwnCyan/15 border border-annwnCyan/40 text-annwnCyan text-xs font-body"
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
              className="bd-button flex-1 py-3 px-4 bg-granite-800 hover:bg-granite-700 text-parchment font-serif font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Compass className="w-4 h-4 text-annwnCyan" />
              <span>Continuer à explorer la crique</span>
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="bd-button flex-1 py-3 px-4 bg-amberLantern hover:bg-amber-400 text-granite-950 font-serif font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2"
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
