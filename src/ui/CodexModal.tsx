import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Compass,
  Eye,
  Flame,
  Flower2,
  Lock,
  MapPin,
  MessageSquareQuote,
  ScrollText,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Swords,
  Users,
  X,
} from 'lucide-react';
import {
  CODEX_BESTIARY,
  CODEX_HERBARIUM,
  CODEX_LORE,
  CODEX_NPCS,
  COMBAT_DOMAIN_META,
  type CodexLoreKind,
  type CodexState,
  type HerbariumUsageKind,
  getCodexStats,
  recordHerbDiscovery,
  recordLoreAndLinkedClue,
  recordNpcClue,
} from '../config/codex';
import { FORAGE_MATERIAL_IDS } from '../config/foraging';
import type { RoastAngle } from '../config/npcProfiles';
import { FACTIONS_CATALOG } from '../config/quests';
import { ZONES } from '../config/worldContract';
import { soundEngine } from '../engine/audio/soundEngine';
import { resolveAssetUrl } from '../engine/world/assetCache';
import { useGameStore } from '../state/gameStore';
import type { CodexTabId } from '../state/slices/types';

const CODEX_TABS: ReadonlyArray<{
  id: CodexTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'bestiary', label: 'Bestiaire', icon: Skull },
  { id: 'herbarium', label: 'Herbier', icon: Flower2 },
  { id: 'lore', label: 'Lore & Stèles', icon: ScrollText },
  { id: 'npcs', label: 'Carnet Social (PNJ)', icon: Users },
];

const ROAST_ANGLE_META: Record<RoastAngle, { label: string; cls: string }> = {
  orgueil: { label: 'Orgueil', cls: 'bg-[#2a1c0d] border-[#e5bc5c]/70 text-[#f5da8e]' },
  mer: { label: 'Mer & Houle', cls: 'bg-[#0e242a] border-[#48c6d8]/70 text-[#9cecf5]' },
  superstition: { label: 'Superstition', cls: 'bg-[#21162c] border-[#a78bfa]/70 text-[#ddd0ff]' },
  radinerie: { label: 'Radinerie', cls: 'bg-[#281e0c] border-[#d99a4e]/70 text-[#f3ce96]' },
  courage: { label: 'Courage', cls: 'bg-[#2d1316] border-[#e06262]/70 text-[#fcb6b6]' },
};

const USAGE_LABELS_FR: Record<HerbariumUsageKind, { label: string; cls: string }> = {
  cuisine: { label: 'Cuisine', cls: 'bg-[#271b0d] border-[#e5a93c]/70 text-[#f6d99a]' },
  alchimie: { label: 'Alchimie', cls: 'bg-[#10241d] border-[#4ec9a0]/70 text-[#9ef0d2]' },
  forge: { label: 'Forge', cls: 'bg-[#281711] border-[#e07a3b]/70 text-[#f7be97]' },
  combat: { label: 'Combat', cls: 'bg-[#13222b] border-[#68b8f8]/70 text-[#b4dfff]' },
};

const LORE_KIND_LABELS: Record<CodexLoreKind, string> = {
  stele: 'Stèle',
  place: 'Lieu',
  faction: 'Faction',
};

const BESTIARY_TIER_META = {
  common: { label: 'Commun', cls: 'bg-[#171d22] border-[#4b5861] text-[#cbd5dc]' },
  elite: { label: 'Élite', cls: 'bg-[#261a0e] border-[#e5a93c] text-[#f7d894]' },
  boss: { label: 'Boss', cls: 'bg-[#331115] border-[#e05252] text-[#feb2b2]' },
} as const;

export const CodexModal: React.FC = () => {
  const codexOpen = useGameStore((s) => s.codexOpen);
  const codexTab = useGameStore((s) => s.codexTab);
  const toggleCodex = useGameStore((s) => s.toggleCodex);
  const codex = useGameStore((s) => s.codex);
  const readSteles = useGameStore((s) => s.readSteles);
  const forageMaterials = useGameStore((s) => s.forageMaterials);
  const essenceYs = useGameStore((s) => s.essenceYs);
  const npcs = useGameStore((s) => s.npcs);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loreFilter, setLoreFilter] = useState<'all' | CodexLoreKind>('all');

  // Non-mutating view merging explicit Codex recordings with live store discoveries
  const effectiveCodex = useMemo<CodexState>(() => {
    let merged = codex;
    for (const steleId of readSteles) {
      merged = recordLoreAndLinkedClue(merged, steleId);
    }
    for (const matId of FORAGE_MATERIAL_IDS) {
      if ((forageMaterials[matId] ?? 0) > 0) {
        merged = recordHerbDiscovery(merged, matId);
      }
    }
    if (essenceYs > 0) {
      merged = recordHerbDiscovery(merged, 'essence_ys');
    }
    for (const npc of CODEX_NPCS) {
      const rt = npcs[npc.id];
      if (!rt) continue;
      if (rt.roastWins > 0 || rt.roastLosses > 0 || rt.lastDuelCycle >= 0) {
        merged = recordNpcClue(merged, npc.id);
      }
      for (const wsId of rt.knownWeakSpots) {
        merged = recordNpcClue(merged, npc.id, wsId);
      }
    }
    return merged;
  }, [codex, essenceYs, forageMaterials, npcs, readSteles]);

  const stats = useMemo(() => getCodexStats(effectiveCodex), [effectiveCodex]);

  const filteredLore = useMemo(
    () =>
      loreFilter === 'all'
        ? CODEX_LORE
        : CODEX_LORE.filter((entry) => entry.kind === loreFilter),
    [loreFilter]
  );

  if (!codexOpen) return null;

  const handleClose = () => {
    soundEngine.playUiClick();
    toggleCodex(false);
  };

  const handleTabSwitch = (nextTab: CodexTabId) => {
    soundEngine.playPageTurn();
    setSelectedId(null);
    toggleCodex(true, nextTab);
  };

  const currentBestiary =
    CODEX_BESTIARY.find((b) => b.id === selectedId) ?? CODEX_BESTIARY[0];
  const currentHerb =
    CODEX_HERBARIUM.find((h) => h.id === selectedId) ?? CODEX_HERBARIUM[0];
  const currentLore =
    filteredLore.find((l) => l.id === selectedId) ?? filteredLore[0] ?? null;
  const currentNpc =
    CODEX_NPCS.find((n) => n.id === selectedId) ?? CODEX_NPCS[0];

  const tabStatsMap: Record<CodexTabId, { discovered: number; total: number }> = {
    bestiary: stats.bestiary,
    herbarium: stats.herbarium,
    lore: stats.lore,
    npcs: stats.npcs,
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080b]/82 backdrop-blur-[2px] p-2 sm:p-4 select-none">
      <div className="absolute inset-0" onClick={handleClose} />

      <div className="relative z-10 bd-panel-parchment w-full max-w-5xl max-h-[92vh] flex flex-col border-[#5ccbc2]/70 overflow-hidden bg-[#0d1114] text-[#f0e6d2]">
        {/* Header with Global Completion Bar */}
        <header className="px-4 py-3 border-b border-[#2e383d] bg-gradient-to-r from-[#0e1518] via-[#131b1f] to-[#15120d] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 border-2 border-[#5ccbc2]/80 bg-[#080d10] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-[#4cf2df]" />
            </div>
            <div>
              <h2 className="font-serif text-base sm:text-lg font-extrabold text-[#f5ebd4] leading-tight">
                Codex du Veilleur d&apos;Armorique
              </h2>
              <p className="text-[11px] font-body italic text-[#b9d0d6]/80">
                Bestiaire, Herbier, Stèles du Lore &amp; Carnet Social des 11 habitants
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-40 sm:w-48 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-sans font-bold">
                <span className="uppercase tracking-wider text-[#9ce3dc]">Complétion</span>
                <span className="tabular-nums text-[#f2d68d]">
                  {stats.overall.discovered}/{stats.overall.total} ({stats.overall.percent}%)
                </span>
              </div>
              <div className="h-2 bg-[#07090b] border border-black overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#4cf2df] to-[#e5bc5c] transition-all duration-300"
                  style={{ width: `${stats.overall.percent}%` }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="bd-button p-1.5 bg-[#151b1f] hover:bg-[#222c33] text-[#f2e8d2]"
              aria-label="Fermer le codex"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Navigation Tabs */}
        <nav className="px-4 py-2 border-b border-[#293238] bg-[#101519] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {CODEX_TABS.map((tab) => {
              const Icon = tab.icon;
              const isSelected = codexTab === tab.id;
              const sec = tabStatsMap[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabSwitch(tab.id)}
                  className={`bd-button px-3 py-1.5 text-xs font-sans font-bold inline-flex items-center gap-1.5 transition-colors ${
                    isSelected
                      ? 'bg-[#4cf2df] border-[#a8fff4] text-[#071012]'
                      : 'bg-[#161c21] hover:bg-[#202930] border-[#334048] text-[#e6dcc8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-[1px] text-[10px] tabular-nums rounded-sm ${
                      isSelected
                        ? 'bg-[#071012]/20 text-[#071012]'
                        : 'bg-[#0a0e11] text-[#9ce3dc]'
                    }`}
                  >
                    {sec.discovered}/{sec.total}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="text-[10.5px] font-sans text-[#9db4bc] hidden sm:flex items-center gap-3">
            <span>
              Ennemis vaincus :{' '}
              <strong className="text-[#f2d68d] tabular-nums">{stats.totalDefeated}</strong>
            </span>
            <span>
              Indices sociaux :{' '}
              <strong className="text-[#5ccbc2] tabular-nums">
                {stats.npcClues.discovered}/{stats.npcClues.total}
              </strong>
            </span>
          </div>
        </nav>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* LEFT LIST COLUMN */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-[#293238] bg-[#0e1317] overflow-y-auto p-3 space-y-1.5">
            {codexTab === 'bestiary' &&
              CODEX_BESTIARY.map((entry) => {
                const discovered = effectiveCodex.discoveredBestiaryIds.includes(entry.id);
                const defeated = effectiveCodex.defeatedCounts[entry.id] ?? 0;
                const isSelected = currentBestiary.id === entry.id;
                const tierMeta = BESTIARY_TIER_META[entry.tier];
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setSelectedId(entry.id);
                    }}
                    className={`w-full text-left p-2.5 border transition-all ${
                      isSelected
                        ? 'bg-[#152024] border-[#4cf2df] shadow-[inset_3px_0_0_#4cf2df]'
                        : 'bg-[#12171b] hover:bg-[#192127] border-[#273138]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif text-sm font-bold text-[#f2e8d2] truncate inline-flex items-center gap-1.5">
                        {!discovered && <Lock className="w-3 h-3 text-[#7a8790] shrink-0" />}
                        {discovered ? entry.name : 'Entité inconnue'}
                      </span>
                      <span
                        className={`px-1.5 py-[1px] border text-[9px] font-sans font-extrabold uppercase shrink-0 ${tierMeta.cls}`}
                      >
                        {tierMeta.label}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] font-sans text-[#9db0b8]">
                      <span className="truncate">
                        {discovered
                          ? entry.subtitle
                          : `Zone : ${entry.zoneIds.map((z) => ZONES[z]?.title ?? z).slice(0, 2).join(', ')}`}
                      </span>
                      {discovered && (
                        <span className="tabular-nums text-[#e5bc5c] shrink-0">
                          {defeated} vaincu{defeated > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

            {codexTab === 'herbarium' &&
              CODEX_HERBARIUM.map((entry) => {
                const discovered = effectiveCodex.discoveredHerbIds.includes(entry.id);
                const isSelected = currentHerb.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setSelectedId(entry.id);
                    }}
                    className={`w-full text-left p-2.5 border transition-all ${
                      isSelected
                        ? 'bg-[#16201c] border-[#4ec9a0] shadow-[inset_3px_0_0_#4ec9a0]'
                        : 'bg-[#12171b] hover:bg-[#182124] border-[#273138]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-serif text-sm font-bold truncate inline-flex items-center gap-1.5"
                        style={{ color: discovered ? entry.accentColor : '#8c969c' }}
                      >
                        {!discovered && <Lock className="w-3 h-3 shrink-0" />}
                        {discovered ? entry.name : 'Spécimen non récolté'}
                      </span>
                      <span className="text-[9.5px] font-sans uppercase tracking-wider text-[#9db0b8] shrink-0">
                        {entry.kind === 'material'
                          ? 'Récolte'
                          : entry.kind === 'essence'
                            ? 'Relique'
                            : 'Préparation'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {entry.usages.map((u) => (
                        <span
                          key={u}
                          className={`px-1.5 py-[1px] border text-[9px] font-sans font-bold uppercase ${USAGE_LABELS_FR[u].cls}`}
                        >
                          {USAGE_LABELS_FR[u].label}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}

            {codexTab === 'lore' && (
              <>
                <div className="flex items-center gap-1 pb-2 border-b border-[#252e34]">
                  {(['all', 'stele', 'place', 'faction'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setLoreFilter(f);
                        setSelectedId(null);
                      }}
                      className={`px-2 py-1 text-[10px] font-sans font-bold uppercase border ${
                        loreFilter === f
                          ? 'bg-[#e5bc5c] border-[#f6dfa2] text-[#090c0e]'
                          : 'bg-[#141a1e] border-[#313c44] text-[#c8d2d8]'
                      }`}
                    >
                      {f === 'all' ? 'Tout' : LORE_KIND_LABELS[f]}
                    </button>
                  ))}
                </div>
                {filteredLore.map((entry) => {
                  const discovered = effectiveCodex.discoveredLoreIds.includes(entry.id);
                  const isSelected = currentLore?.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playUiClick();
                        setSelectedId(entry.id);
                      }}
                      className={`w-full text-left p-2.5 border transition-all ${
                        isSelected
                          ? 'bg-[#1d1a14] border-[#e5bc5c] shadow-[inset_3px_0_0_#e5bc5c]'
                          : 'bg-[#12171b] hover:bg-[#192026] border-[#273138]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif text-sm font-bold text-[#f2e8d2] truncate inline-flex items-center gap-1.5">
                          {!discovered && <Lock className="w-3 h-3 text-[#7a8790] shrink-0" />}
                          {discovered || entry.kind === 'faction'
                            ? entry.title
                            : 'Inscription non déchiffrée'}
                        </span>
                        <span className="px-1.5 py-[1px] border border-[#3c474f] bg-[#0c1013] text-[9px] font-sans uppercase text-[#b9c8d0] shrink-0">
                          {LORE_KIND_LABELS[entry.kind]}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-sans text-[#9eb0b8] truncate mt-0.5">
                        {entry.subtitle}
                      </div>
                    </button>
                  );
                })}
              </>
            )}

            {codexTab === 'npcs' &&
              CODEX_NPCS.map((entry) => {
                const discovered = effectiveCodex.discoveredNpcIds.includes(entry.id);
                const knownClues = effectiveCodex.discoveredNpcClues[entry.id] ?? [];
                const isSelected = currentNpc.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playUiClick();
                      setSelectedId(entry.id);
                    }}
                    className={`w-full text-left p-2 border flex items-center gap-2.5 transition-all ${
                      isSelected
                        ? 'bg-[#1d1914] border-[#e5bc5c] shadow-[inset_3px_0_0_#e5bc5c]'
                        : 'bg-[#12171b] hover:bg-[#192127] border-[#273138]'
                    }`}
                  >
                    <div className="w-10 h-10 border border-[#07090b] bg-[#0a0e11] overflow-hidden shrink-0">
                      <img
                        src={resolveAssetUrl(entry.portraitPath)}
                        alt={entry.name}
                        className={`w-full h-full object-cover ${
                          discovered ? '' : 'brightness-50 grayscale'
                        }`}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif text-sm font-bold text-[#f2e8d2] truncate">
                          {entry.name}
                        </span>
                        <span className="text-[10px] font-sans font-bold text-[#5ccbc2] tabular-nums shrink-0">
                          {knownClues.length}/{entry.socialClues.length} indice
                        </span>
                      </div>
                      <div className="text-[10.5px] font-sans text-[#9db0b8] truncate">
                        {entry.locationLabel} · {ZONES[entry.zoneId]?.title ?? entry.zoneId}
                      </div>
                    </div>
                  </button>
                );
              })}
          </div>

          {/* RIGHT DETAIL COLUMN */}
          <div className="md:col-span-7 bg-gradient-to-b from-[#13181d] to-[#0d1114] overflow-y-auto p-4 sm:p-5">
            {/* BESTIARY DETAIL */}
            {codexTab === 'bestiary' && (
              (() => {
                const discovered = effectiveCodex.discoveredBestiaryIds.includes(
                  currentBestiary.id
                );
                const defeated = effectiveCodex.defeatedCounts[currentBestiary.id] ?? 0;
                const tierMeta = BESTIARY_TIER_META[currentBestiary.tier];

                if (!discovered) {
                  return (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-3 p-6">
                      <Lock className="w-9 h-9 text-[#5c6a72]" />
                      <h3 className="font-serif text-lg font-bold text-[#d5ccb8]">
                        Créature non répertoriée
                      </h3>
                      <p className="text-sm font-body italic text-[#9eb0b8] max-w-md">
                        Affrontez cet ennemi sur{' '}
                        {currentBestiary.zoneIds
                          .map((z) => ZONES[z]?.title ?? z)
                          .join(' ou ')}{' '}
                        pour révéler ses faiblesses de Domaines, son rythme de parade et son butin.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    <div className="pb-3 border-b border-[#2c353c] flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 border text-[10px] font-sans font-extrabold uppercase ${tierMeta.cls}`}
                          >
                            {tierMeta.label}
                          </span>
                          <span className="text-[11px] font-sans text-[#9db0b8]">
                            {currentBestiary.subtitle}
                          </span>
                        </div>
                        <h3 className="font-serif text-xl font-extrabold text-[#f7ecd5] mt-1">
                          {currentBestiary.name}
                        </h3>
                      </div>
                      <div className="px-2.5 py-1 bg-[#181e24] border border-[#3a454d] text-xs font-sans">
                        Vaincus :{' '}
                        <strong className="text-[#e5bc5c] tabular-nums">{defeated}</strong>
                      </div>
                    </div>

                    {/* Domain Affinities */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 bg-[#101c1f] border border-[#34656c]/70 space-y-1.5">
                        <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#7beae0] flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5" />
                          <span>Faiblesses de Domaines</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {currentBestiary.weakDomains.map((domId) => {
                            const dom = COMBAT_DOMAIN_META[domId];
                            return (
                              <span
                                key={domId}
                                title={dom.shortEffect}
                                className="px-2 py-0.5 border text-xs font-sans font-bold"
                                style={{
                                  borderColor: dom.accentColor,
                                  color: dom.accentColor,
                                  backgroundColor: `${dom.accentColor}1a`,
                                }}
                              >
                                {dom.name}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-3 bg-[#1d1416] border border-[#6e3a3d]/70 space-y-1.5">
                        <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#fca5a5] flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Résistances</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {currentBestiary.resistDomains.map((domId) => {
                            const dom = COMBAT_DOMAIN_META[domId];
                            return (
                              <span
                                key={domId}
                                title={dom.shortEffect}
                                className="px-2 py-0.5 border text-xs font-sans font-semibold opacity-90"
                                style={{
                                  borderColor: `${dom.accentColor}88`,
                                  color: dom.accentColor,
                                  backgroundColor: '#120d0e',
                                }}
                              >
                                {dom.name}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Tactical Tips */}
                    <div className="space-y-2.5">
                      <div className="p-3 bg-[#161b20] border border-[#32404a]">
                        <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#e5bc5c] flex items-center gap-1.5 mb-1">
                          <Swords className="w-3.5 h-3.5" />
                          <span>Conseil Brisure &amp; Posture</span>
                        </div>
                        <p className="text-xs sm:text-sm font-body text-[#e6dcc8]/90 leading-relaxed">
                          {currentBestiary.breakTip}
                        </p>
                      </div>

                      <div className="p-3 bg-[#161b20] border border-[#32404a]">
                        <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#5ccbc2] flex items-center gap-1.5 mb-1">
                          <Shield className="w-3.5 h-3.5" />
                          <span>Conseil Parade &amp; Esquive</span>
                        </div>
                        <p className="text-xs sm:text-sm font-body text-[#e6dcc8]/90 leading-relaxed">
                          {currentBestiary.parryTip}
                        </p>
                      </div>
                    </div>

                    {/* Drops & Zones */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-sans">
                      <div className="p-2.5 bg-[#111519] border border-[#2a333a]">
                        <div className="text-[10px] uppercase tracking-wider text-[#b5c2ca] font-bold mb-1">
                          Butin connu
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {currentBestiary.drops.map((drop) => (
                            <span
                              key={drop}
                              className="px-2 py-0.5 bg-[#1a2026] border border-[#3b464e] text-[#f2dfae]"
                            >
                              {drop}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="p-2.5 bg-[#111519] border border-[#2a333a]">
                        <div className="text-[10px] uppercase tracking-wider text-[#b5c2ca] font-bold mb-1">
                          Zones d&apos;observation
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {currentBestiary.zoneIds.map((z) => (
                            <span
                              key={z}
                              className="px-2 py-0.5 bg-[#131d21] border border-[#38545c] text-[#a5e3dc] inline-flex items-center gap-1"
                            >
                              <MapPin className="w-3 h-3" />
                              {ZONES[z]?.title ?? z}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <p className="font-body italic text-sm text-[#d4c7b0]/90 pt-2 border-t border-[#293238]">
                      « {currentBestiary.lore} »
                    </p>
                  </div>
                );
              })()
            )}

            {/* HERBARIUM DETAIL */}
            {codexTab === 'herbarium' && (
              (() => {
                const discovered = effectiveCodex.discoveredHerbIds.includes(currentHerb.id);
                return (
                  <div className="space-y-4">
                    <div className="pb-3 border-b border-[#2c353c]">
                      <div className="flex items-center gap-2">
                        {currentHerb.usages.map((u) => (
                          <span
                            key={u}
                            className={`px-2 py-0.5 border text-[10px] font-sans font-extrabold uppercase ${USAGE_LABELS_FR[u].cls}`}
                          >
                            {USAGE_LABELS_FR[u].label}
                          </span>
                        ))}
                      </div>
                      <h3
                        className="font-serif text-xl font-extrabold mt-1.5"
                        style={{ color: discovered ? currentHerb.accentColor : '#d5ccb8' }}
                      >
                        {discovered ? currentHerb.name : `${currentHerb.name} (Non récolté)`}
                      </h3>
                    </div>

                    <p className="font-body text-sm leading-relaxed text-[#ece2ce]">
                      {currentHerb.description}
                    </p>

                    <div className="p-3 bg-[#12191d] border border-[#2d3b42] space-y-1">
                      <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#5ccbc2]">
                        Usages (Cuisine · Alchimie · Forge)
                      </div>
                      <p className="text-xs sm:text-sm font-body text-[#dce5e8]">
                        {currentHerb.usageDetails}
                      </p>
                    </div>

                    <div className="p-3 bg-[#141713] border border-[#3a4a39] space-y-1.5">
                      <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#9ee6b4] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Zones de récolte &amp; Sources</span>
                      </div>
                      <p className="text-xs font-sans text-[#d5e3d8]">{currentHerb.harvestHint}</p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {currentHerb.zoneIds.map((z) => (
                          <span
                            key={z}
                            className="px-2 py-0.5 bg-[#0e1511] border border-[#3b5444] text-[11px] font-sans text-[#b8ebca]"
                          >
                            {ZONES[z]?.title ?? z}
                          </span>
                        ))}
                      </div>
                    </div>

                    <p className="font-body italic text-sm text-[#d4c7b0]/90 pt-2 border-t border-[#293238]">
                      « {currentHerb.lore} »
                    </p>
                  </div>
                );
              })()
            )}

            {/* LORE DETAIL */}
            {codexTab === 'lore' && currentLore && (
              (() => {
                const discovered =
                  effectiveCodex.discoveredLoreIds.includes(currentLore.id) ||
                  currentLore.kind === 'faction';
                if (!discovered) {
                  return (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-3 p-6">
                      <Lock className="w-9 h-9 text-[#5c6a72]" />
                      <h3 className="font-serif text-lg font-bold text-[#d5ccb8]">
                        Chronique non découverte
                      </h3>
                      <p className="text-sm font-body italic text-[#9eb0b8] max-w-md">
                        Explorez {currentLore.subtitle} pour déchiffrer cette stèle ou inscrire ce
                        lieu dans votre Codex.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    <div className="pb-3 border-b border-[#2c353c]">
                      <div className="flex items-center gap-2 text-[10.5px] font-sans uppercase tracking-wider text-[#9db0b8]">
                        <span
                          className="px-2 py-0.5 border font-extrabold"
                          style={{
                            borderColor: currentLore.accentColor,
                            color: currentLore.accentColor,
                          }}
                        >
                          {LORE_KIND_LABELS[currentLore.kind]}
                        </span>
                        <span>{currentLore.subtitle}</span>
                      </div>
                      <h3 className="font-serif text-xl font-extrabold text-[#f7ecd5] mt-1.5">
                        {currentLore.title}
                      </h3>
                    </div>

                    <blockquote className="p-4 bg-[#14120e] border-l-4 border-[#c89b4b] font-body text-sm sm:text-base leading-relaxed text-[#f2e8d2]">
                      {currentLore.body}
                    </blockquote>

                    {currentLore.revealsWeakSpot && (
                      <div className="p-3 bg-[#102024] border border-[#4cf2df]/60 text-xs font-sans text-[#a8f5ec] flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#4cf2df] shrink-0" />
                        <span>
                          Indice social débloqué pour la joute contre{' '}
                          <strong>
                            {CODEX_NPCS.find((n) => n.id === currentLore.revealsWeakSpot!.npcId)
                              ?.name ?? currentLore.revealsWeakSpot.npcId}
                          </strong>
                          .
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()
            )}

            {/* NPC SOCIAL JOURNAL DETAIL */}
            {codexTab === 'npcs' && (
              (() => {
                const knownClues = effectiveCodex.discoveredNpcClues[currentNpc.id] ?? [];
                const rt = npcs[currentNpc.id];
                const faction = currentNpc.factionId
                  ? FACTIONS_CATALOG[currentNpc.factionId]
                  : null;

                return (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3.5 pb-3 border-b border-[#2c353c]">
                      <div className="w-16 h-16 border-2 border-[#c89b4b]/75 bg-[#090c0f] overflow-hidden shrink-0">
                        <img
                          src={resolveAssetUrl(currentNpc.portraitPath)}
                          alt={currentNpc.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-serif text-xl font-extrabold text-[#f7ecd5]">
                            {currentNpc.name}
                          </h3>
                          {faction && (
                            <span
                              className="px-2 py-0.5 border text-[10px] font-sans font-bold uppercase"
                              style={{
                                borderColor: faction.accentColor,
                                color: faction.accentColor,
                              }}
                            >
                              {faction.shortName}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-body italic text-[#d8ccb5]">
                          {currentNpc.role}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-sans text-[#9db0b8]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#c89b4b]" />
                            {currentNpc.locationLabel} ({ZONES[currentNpc.zoneId]?.title})
                          </span>
                          {rt && (
                            <span className="inline-flex items-center gap-1 text-[#e5bc5c]">
                              <MessageSquareQuote className="w-3.5 h-3.5" />
                              Joutes : {rt.roastWins} V / {rt.roastLosses} D
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm font-body italic text-[#d8ccb8]/90">
                      {currentNpc.voiceSummary}
                    </p>

                    {/* Weak Angles */}
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#e5bc5c] flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5" />
                        <span>Angles sensibles en joute verbale</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {currentNpc.weakAngles.map((angle) => (
                          <span
                            key={angle}
                            className={`px-2.5 py-0.5 border text-xs font-sans font-bold ${ROAST_ANGLE_META[angle].cls}`}
                          >
                            {ROAST_ANGLE_META[angle].label}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Social Weak Spots / Clues */}
                    <div className="space-y-2">
                      <div className="text-[10.5px] font-sans font-extrabold uppercase tracking-wider text-[#5ccbc2] flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5" />
                        <span>Points faibles sociaux</span>
                      </div>
                      {currentNpc.socialClues.map((clue) => {
                        const unlocked = knownClues.includes(clue.id);
                        return (
                          <div
                            key={clue.id}
                            className={`p-3 border ${
                              unlocked
                                ? 'bg-[#0f2225] border-[#4cf2df]/75'
                                : 'bg-[#12161a] border-[#2c343b]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-serif text-sm font-bold text-[#f2e8d2] inline-flex items-center gap-1.5">
                                {unlocked ? (
                                  <Sparkles className="w-3.5 h-3.5 text-[#4cf2df]" />
                                ) : (
                                  <Lock className="w-3.5 h-3.5 text-[#7a8790]" />
                                )}
                                {unlocked ? clue.label : 'Point faible non percé'}
                              </span>
                              <span
                                className={`px-1.5 py-[1px] border text-[9.5px] font-sans font-bold ${ROAST_ANGLE_META[clue.angle].cls}`}
                              >
                                {ROAST_ANGLE_META[clue.angle].label}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs sm:text-sm font-body leading-snug text-[#dce5e8]">
                              {unlocked
                                ? clue.clueText
                                : `Piste d'enquête : ${clue.sourceHint}`}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>

        {/* Footer */}
        <footer className="px-4 py-2 border-t border-[#293238] bg-[#0a0d10] flex items-center justify-between text-[11px] font-sans text-[#9da9b0] shrink-0">
          <span>
            Le Codex se complète automatiquement au fil de vos combats, récoltes, lectures de
            stèles et joutes.
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 bg-[#161b20] border border-[#3a444c] text-[#f2e8d2]">
              ESC
            </kbd>{' '}
            fermer
          </span>
        </footer>
      </div>
    </div>
  );
};
