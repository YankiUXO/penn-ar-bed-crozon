import type { CombatAccessibilityMode } from './combatSnapshot';

export type { CombatAccessibilityMode };

// ============================================================================
// COMBAT QTE ACCESSIBILITY PRESETS & PERSISTENCE (Phase 1.1)
// SSR / Node-safe — zero Zustand, Three.js, or audio dependencies.
// ============================================================================

export const COMBAT_ACCESSIBILITY_STORAGE_KEY = 'pab_combat_accessibility';

export interface CombatAccessibilityModeDef {
  id: CombatAccessibilityMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const COMBAT_ACCESSIBILITY_MODES: ReadonlyArray<CombatAccessibilityModeDef> = [
  {
    id: 'standard',
    label: 'Standard',
    shortLabel: 'Standard',
    description:
      'Fenêtres de timing d’origine pour attaques QTE, parades parfaites, esquives et ruptures Cyan.',
  },
  {
    id: 'wide_windows',
    label: 'Fenêtres Larges (+35%)',
    shortLabel: 'Larges +35%',
    description:
      'Élargit de 35 % toutes les zones de timing offensives et défensives et ralentit légèrement le tempo.',
  },
  {
    id: 'assisted',
    label: 'QTE Assistés',
    shortLabel: 'Assisté',
    description:
      'Fenêtres très généreuses (+65 %), tempo ralenti et rattrapage bienveillant si une touche manque.',
  },
  {
    id: 'tactical_auto',
    label: 'Tactique Pur (Auto)',
    shortLabel: 'Tactique Auto',
    description:
      'Résolution automatique équilibrée des QTE et défenses : jouez 100 % stratégie (domaines, postures, PA) sans pénalité narrative.',
  },
];

export function isCombatAccessibilityMode(
  val: unknown
): val is CombatAccessibilityMode {
  return (
    val === 'standard' ||
    val === 'wide_windows' ||
    val === 'assisted' ||
    val === 'tactical_auto'
  );
}

export function loadCombatAccessibilityMode(): CombatAccessibilityMode {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return 'standard';
    }
    const raw = window.localStorage.getItem(COMBAT_ACCESSIBILITY_STORAGE_KEY);
    return isCombatAccessibilityMode(raw) ? raw : 'standard';
  } catch {
    return 'standard';
  }
}

export function saveCombatAccessibilityMode(mode: CombatAccessibilityMode): void {
  if (!isCombatAccessibilityMode(mode)) return;
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return;
    }
    window.localStorage.setItem(COMBAT_ACCESSIBILITY_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (private browsing / quota / SSR)
  }
}
