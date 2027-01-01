import React from 'react';
import {
  CheckCircle2,
  Gem,
  Lock,
  Pin,
  ScrollText,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BOUNTY_LIST,
  BountyDef,
  BountyStatus,
  countFinistereSeals,
  getBountyStatus,
} from '../config/bounties';
import { WORLD_REGIONS } from '../config/worldContract';
import { RELICS_CATALOG } from '../config/relics';
import { soundEngine } from '../engine/audio/soundEngine';
import { useGameStore } from '../state/gameStore';

const STATUS_BADGE: Record<
  BountyStatus,
  { label: string; className: string }
> = {
  available: {
    label: 'Disponible',
    className: 'bg-[#171c1f]/90 border-[#5b6468] text-[#dfd6c3]',
  },
  active: {
    label: 'Accepté',
    className: 'bg-[#0e2326]/90 border-[#5ccbc2]/60 text-[#7de0d8]',
  },
  ready: {
    label: 'Prêt',
    className:
      'bg-[#2b200d]/95 border-[#e6c47c] text-[#f2d68d] animate-pulse shadow-[0_0_12px_rgba(230,196,124,0.35)]',
  },
  completed: {
    label: 'Purifié',
    className: 'bg-[#211a0e]/90 border-[#c89b4b]/65 text-[#e6c47c]',
  },
  locked: {
    label: 'Verrouillé',
    className: 'bg-[#0e1113]/85 border-parchment/15 text-parchment/50',
  },
};

export const BountyBoardModal: React.FC = () => {
  const bountyBoardOpen = useGameStore((s) => s.bountyBoardOpen);
  const toggleBountyBoard = useGameStore((s) => s.toggleBountyBoard);
  const acceptBounty = useGameStore((s) => s.acceptBounty);
  const acceptAllBounties = useGameStore((s) => s.acceptAllBounties);
  const acceptedBounties = useGameStore((s) => s.acceptedBounties);
  const penHirCleared = useGameStore((s) => s.penHirCleared);
  const yeunElezCleared = useGameStore((s) => s.yeunElezCleared);
  const rochRuzCleared = useGameStore((s) => s.rochRuzCleared);
  const braspartsBellRung = useGameStore((s) => s.braspartsBellRung);

  if (!bountyBoardOpen) return null;

  const progressState = {
    penHirCleared,
    yeunElezCleared,
    rochRuzCleared,
    acceptedBounties,
    braspartsBellRung,
  };

  const sealsCount = countFinistereSeals(progressState);
  const regionalContracts = BOUNTY_LIST.filter((b) => !b.isMainCall);
  const mainCall = BOUNTY_LIST.find((b) => b.isMainCall);

  const hasUnaccepted = BOUNTY_LIST.some((b) => {
    const status = getBountyStatus(b.id, progressState);
    return status !== 'completed' && !acceptedBounties.includes(b.id);
  });

  const handleClose = () => {
    soundEngine.playUiClick();
    toggleBountyBoard(false);
  };

  const handleAccept = (bounty: BountyDef) => {
    soundEngine.playUiClick();
    acceptBounty(bounty.id);
  };

  const handleAcceptAll = () => {
    soundEngine.playUiClick();
    acceptAllBounties();
  };

  const renderWaxSeal = (
    bounty: BountyDef,
    status: BountyStatus,
    regionTitle: string,
    compact: boolean
  ) => (
    <div
      className={`${
        compact ? 'w-7 h-7' : 'w-8 h-8'
      } rounded-full border-2 border-[#090c0e] ring-1 ring-[#e6dcc8]/30 shadow-[0_2px_8px_rgba(0,0,0,0.85)] flex items-center justify-center shrink-0`}
      style={{ backgroundColor: bounty.waxColor }}
      title={`Sceau de cire — ${regionTitle}`}
    >
      {status === 'completed' ? (
        <CheckCircle2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-[#f0e4c8]`} />
      ) : status === 'locked' ? (
        <Lock className="w-3.5 h-3.5 text-[#dfd6c3]/80" />
      ) : (
        <span
          className={`${
            compact ? 'w-2 h-2' : 'w-2.5 h-2.5'
          } rotate-45 border border-[#f0e4c8]/80 bg-[#f0e4c8]/20`}
        />
      )}
    </div>
  );

  const renderAction = (
    bounty: BountyDef,
    status: BountyStatus,
    canAccept: boolean,
    featured: boolean
  ) =>
    canAccept ? (
      <button
        type="button"
        onClick={() => handleAccept(bounty)}
        className={`bd-button px-3 py-1.5 font-sans text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 ${
          featured
            ? 'w-full bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e]'
            : 'bg-[#1a1610] hover:bg-[#2a2217] border-[#c89b4b]/65 text-[#e6c47c]'
        }`}
      >
        <Pin className="w-3 h-3" />
        <span>Accepter l&apos;avis</span>
      </button>
    ) : status === 'completed' ? (
      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-sans uppercase tracking-wider text-[#e6c47c]/85 font-semibold">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Sceau brisé
      </span>
    ) : status === 'ready' ? (
      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-sans uppercase tracking-wider text-[#f2d68d] font-bold">
        <Sparkles className="w-3.5 h-3.5" />
        Cloche prête à Brasparts
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-sans uppercase tracking-wider text-[#7de0d8]/90 font-semibold">
        <Pin className="w-3 h-3" />
        Épinglé au Carnet
      </span>
    );

  const renderFeaturedCall = (bounty: BountyDef) => {
    const status = getBountyStatus(bounty.id, progressState);
    const badge = STATUS_BADGE[status];
    const reward = RELICS_CATALOG[bounty.rewardRelicId];
    const region = WORLD_REGIONS[bounty.regionId];
    const isAccepted = acceptedBounties.includes(bounty.id);
    const canAccept = status !== 'completed' && !isAccepted;

    return (
      <article
        key={bounty.id}
        className={`relative p-3.5 border transition-colors ${
          status === 'ready'
            ? 'bg-[#21180b]/95 border-[#e6c47c] shadow-[0_0_24px_rgba(200,155,75,0.25),4px_6px_18px_rgba(0,0,0,0.9)]'
            : 'bg-[#1c1610]/95 border-[#c89b4b]/60 shadow-[4px_6px_18px_rgba(0,0,0,0.9)]'
        }`}
      >
        <span className="pointer-events-none absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-[#c89b4b]/70 border border-black" />
        <span className="pointer-events-none absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#c89b4b]/70 border border-black" />

        <div className="flex flex-col md:flex-row md:items-stretch gap-3.5">
          {/* Left: Seal + Title + Subtitle + Letter Copy */}
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {renderWaxSeal(bounty, status, region.title, false)}
                <div className="min-w-0">
                  <h3 className="font-serif text-base font-bold text-[#ece3d0] leading-tight">
                    {bounty.title}
                  </h3>
                  <p className="text-[11px] font-sans italic text-[#c89b4b]/90 leading-tight mt-0.5">
                    {bounty.subtitle}
                  </p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 text-[9.5px] font-sans font-bold uppercase tracking-wider border shrink-0 md:hidden ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>

            <p className="font-body text-[12.5px] leading-snug text-[#e2d9c6]/90 border-t border-parchment/15 pt-2">
              « {bounty.posterText} »
            </p>
          </div>

          {/* Right: Status + Reward Box + Accept CTA */}
          <div className="md:w-[270px] shrink-0 flex flex-col justify-between gap-2 md:pl-3.5 md:border-l md:border-parchment/15">
            <div className="hidden md:flex justify-end">
              <span
                className={`px-2 py-0.5 text-[9.5px] font-sans font-bold uppercase tracking-wider border ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>

            <div className="px-2.5 py-1.5 bg-[#0a0d0f]/85 border border-[#c89b4b]/30 flex items-start gap-2">
              <Gem className="w-3.5 h-3.5 text-[#c89b4b] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[9.5px] font-sans uppercase tracking-wider text-[#c89b4b]">
                  Relique promise
                </div>
                <div className="font-serif text-xs font-bold text-[#e6dcc8] leading-tight">
                  {reward.name}
                </div>
                <div className="text-[10.5px] font-body text-[#7de0d8]/90 leading-tight mt-0.5">
                  {reward.shortEffect}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              {renderAction(bounty, status, canAccept, true)}
            </div>
          </div>
        </div>
      </article>
    );
  };

  const renderRegionalCard = (bounty: BountyDef) => {
    const status = getBountyStatus(bounty.id, progressState);
    const badge = STATUS_BADGE[status];
    const reward = RELICS_CATALOG[bounty.rewardRelicId];
    const region = WORLD_REGIONS[bounty.regionId];
    const isAccepted = acceptedBounties.includes(bounty.id);
    const canAccept = status !== 'completed' && !isAccepted;

    return (
      <article
        key={bounty.id}
        className={`relative flex flex-col justify-between p-3 border transition-colors ${
          status === 'completed'
            ? 'bg-[#17130d]/90 border-[#c89b4b]/55 shadow-[3px_4px_12px_rgba(0,0,0,0.85)]'
            : status === 'active'
            ? 'bg-[#121618]/95 border-[#5ccbc2]/50 shadow-[3px_4px_12px_rgba(0,0,0,0.85)]'
            : 'bg-[#16130f]/90 border-[#42382b] shadow-[3px_4px_12px_rgba(0,0,0,0.85)]'
        }`}
      >
        <span className="pointer-events-none absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-[#c89b4b]/70 border border-black" />
        <span className="pointer-events-none absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#c89b4b]/70 border border-black" />

        <div className="space-y-2">
          {/* Header Row: Wax Seal + Title + Status */}
          <div className="flex items-start justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 min-w-0">
              {renderWaxSeal(bounty, status, region.title, true)}
              <h3 className="font-serif text-[14.5px] font-bold text-[#ece3d0] leading-tight">
                {bounty.title}
              </h3>
            </div>
            <span
              className={`px-1.5 py-0.5 text-[9px] font-sans font-bold uppercase tracking-wider border shrink-0 ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>

          {/* Non-truncated Regional Subtitle */}
          <p className="text-[11px] font-sans italic text-[#c89b4b]/85 border-b border-parchment/15 pb-1.5 leading-tight">
            {bounty.subtitle}
          </p>

          {/* Compact Poster Copy */}
          <p className="font-body text-[12px] leading-snug text-[#e2d9c6]/90">
            « {bounty.posterText} »
          </p>
        </div>

        {/* Reward Hint & Action */}
        <div className="mt-2.5 pt-2 border-t border-parchment/15 space-y-2">
          <div className="px-2 py-1.5 bg-[#0a0d0f]/85 border border-[#c89b4b]/30 flex items-start gap-2">
            <Gem className="w-3.5 h-3.5 text-[#c89b4b] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-[9px] font-sans uppercase tracking-wider text-[#c89b4b]">
                  Relique
                </span>
                <span className="font-serif text-xs font-bold text-[#e6dcc8] leading-tight">
                  {reward.name}
                </span>
              </div>
              <div className="text-[10.5px] font-body text-[#7de0d8]/90 leading-tight mt-0.5">
                {reward.shortEffect}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end">
            {renderAction(bounty, status, canAccept, false)}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050709]/80 backdrop-blur-[3px] p-2.5 sm:p-4">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[96vh] flex flex-col border-[#c89b4b]/60 overflow-hidden">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-[#3a3328] bg-[#0e0c09]/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#22190e] border border-[#c89b4b]/65 flex items-center justify-center shadow-[inset_0_0_10px_rgba(200,155,75,0.2)]">
              <ScrollText className="w-4 h-4 text-[#c89b4b]" />
            </div>
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#ece3d0] leading-tight">
                Tableau d&apos;Avis de la Taverne
              </h2>
              <p className="text-[11px] font-body italic text-parchment/65 leading-tight">
                Hameau de Ker-Ys · Contrats du Finistère &amp; Appel du Mont Saint-Michel
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="px-2.5 py-1 bg-[#14100b] border border-[#c89b4b]/55 text-[11px] font-sans flex items-center gap-1.5">
              <span className="uppercase tracking-wider text-parchment/70">Sceaux</span>
              <strong
                className={`tabular-nums font-bold ${
                  sealsCount >= 3 ? 'text-[#5ccbc2]' : 'text-[#e6c47c]'
                }`}
              >
                {sealsCount}/3
              </strong>
            </div>

            {hasUnaccepted && (
              <button
                type="button"
                onClick={handleAcceptAll}
                className="bd-button px-2.5 py-1 bg-[#c89b4b] hover:bg-[#d8ac5e] text-[#090c0e] font-sans font-bold text-[11px] uppercase tracking-wider flex items-center gap-1.5"
              >
                <Pin className="w-3 h-3" />
                <span className="hidden sm:inline">Tout épingler au Carnet</span>
                <span className="sm:hidden">Tout épingler</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="bd-button p-1.5 bg-[#12171a] hover:bg-[#1e262b] text-parchment"
              aria-label="Fermer le tableau d'avis"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Wooden Board Body */}
        <div
          className="flex-1 overflow-y-auto p-3.5 space-y-3"
          style={{
            background:
              'radial-gradient(ellipse at top, rgba(48, 36, 22, 0.35), rgba(12, 10, 8, 0.95) 75%)',
          }}
        >
          {/* Main Call Letter (L'Appel de Brasparts) — compact horizontal card */}
          {mainCall && renderFeaturedCall(mainCall)}

          {/* 3 Finistère Regional Contracts */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] font-sans uppercase tracking-[0.2em] text-[#c89b4b]/85 px-0.5">
              <span>Les Trois Sceaux du Finistère</span>
              <span className="text-parchment/55 normal-case tracking-normal italic font-body text-[11.5px]">
                Les avis acceptés apparaissent sur la Carte [M]
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {regionalContracts.map((bounty) => renderRegionalCard(bounty))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-parchment/15 bg-[#090c0e]/90 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-sans text-parchment/60 shrink-0">
          <span>
            Brisez les 3 sceaux régionaux puis gravissez le Mont Saint-Michel de Brasparts.
          </span>
          <span>
            Appuyez sur{' '}
            <kbd className="px-1.5 py-0.5 bg-[#07090b] border border-parchment/25 text-parchment/80">
              Échap
            </kbd>{' '}
            pour refermer
          </span>
        </footer>
      </div>
    </div>
  );
};
