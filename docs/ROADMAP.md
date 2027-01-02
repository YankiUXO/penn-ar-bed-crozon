# PENN-AR-BED : LE VOILE D'YS — Plan Directeur de Développement (Phases 0 → 6)

> **Document compagnon :** [`docs/GAME_DESIGN_BIBLE.md`](./GAME_DESIGN_BIBLE.md)
> **Stratégie retenue :** *Cœur ludique & finition sur la zone actuelle (Crozon / Pen-Hir) d'abord*, puis *expansion vers le Grand Finistère, la Mer d'Iroise et les 5 Actes*.
> **Cible technique :** Web prioritaire (navigateur, itch.io, GitHub Pages) avec architecture compatible packaging Desktop (Electron / Tauri).

---

## 1. Vue d'Ensemble & Dépendances des Phases

```mermaid
flowchart TD
    P0["Phase 0 · Stabilisation, Refacto & Outillage Data-Driven"]
    P1["Phase 1 · Refonte Combats (Mécaniques, Anims, VFX, Mer 2.5D)"]
    P2["Phase 2 · Leveling 1-30+, Talents, Économie Écus, Équipement & UX"]
    P3["Phase 3 · Refonte Joutes Verbales, Side Missions & Gemini Étendu"]
    P4["Phase 4 · Refonte Visuelle HD-2D, Audio/Voix & Acte I Complet (Crozon)"]
    P5["Phase 5 · Grand Finistère, Mer d'Iroise, Navire, Marées & Actes II-IV"]
    P6["Phase 6 · Acte V (Ruines d'Ys), Fins Multiples, Endgame & Release"]

    P0 --> P1
    P0 --> P2
    P1 --> P3
    P2 --> P3
    P1 --> P4
    P2 --> P4
    P3 --> P4
    P4 --> P5
    P5 --> P6
```

### Jalons Jouables Majeurs
- **Jalon Alpha Technique (fin Phase 0)** : Base de code saine, zéro dérive map/contrat, sauvegarde multi-slots, tests automatisés verts.
- **Jalon Cœur Ludique (fin Phase 3)** : Combats BD cinématiques + Leveling/Économie/Auberges + Joutes verbales/Side missions/Gemini pleinement fonctionnels et fun sur Crozon & Pen-Hir.
- **Jalon Vertical Slice / Démo Chapitre 1 (fin Phase 4)** : Acte I complet (2–3h), Presqu'île de Crozon visuellement et musicalement au niveau final, 1ers donjons à marée basse, routines jour/nuit, voix PNJ — *publiable en démo jouable itch.io*.
- **Jalon Contenu Complet / Beta (fin Phase 5)** : Grand Finistère & Mer d'Iroise navigables, évolution barque→chaloupe→cotre, 4 Actes jouables (10–15h).
- **Jalon Release 1.0 (fin Phase 6)** : Acte V (Ruines d'Ys), 4 fins multiples, Endgame complet, équilibrage global et packaging Web + Desktop prêt.

---

## 2. Invariants Techniques Transversaux (Toutes Phases)

1. **Budget Web & Mémoire** :
   - Plateau VRAM maîtrisé (`<= 128 MB` sur Low/Medium, `<= 192 MB` sur High) via streaming LRU par région dans `src/engine/world/assetCache.ts` avec `.dispose()` systématique au changement de zone.
   - Chargement initial léger (`< 15 MB` critiques pour écran titre + zone de départ) ; chargement paresseux (lazy) des autres régions, planches 2.5D et pistes audio.
   - Assets WebP compressés + audio OGG/MP3 calibrés (stems 96–128 kbps, voix PNJ courtes < 15 KB/clip).
2. **Séparation stricte État / Rendu / Données** :
   - Contenu (quêtes, talents, équipements, ennemis, dialogues, recettes, cartes Tiled) **100 % data-driven** et validé par script CI avant build.
   - Boucle 60 fps dans `runtimeState` (zéro re-render React par frame), état persistant & UI dans Zustand (`src/state/`).
   - Compatibilité Desktop : aucune API serveur obligatoire côté client (le Worker Cloudflare Gemini reste optionnel/résilient avec bascule offline).
3. **Qualité continue** :
   - `npx tsc --noEmit`, suite de tests unitaires/contrat (`vitest`) et validateur de cartes (`npm run validate:content`) verts à la fin de chaque chantier.

---

## PHASE 0 — Stabilisation, Refacto Modulaire & Outillage Data-Driven

### Objectif
Assainir complètement la base de code issue du prototypage V2/V15, corriger toutes les dérives détectées lors de l'audit, mettre en place les garde-fous automatisés et préparer l'architecture modulaire nécessaire à un RPG de 10–20h.

### Chantiers & Tickets Concrets

#### 0.1 Réconciliation des bugs & dérives d'audit
- **Synchronisation `crozon_rade.tmj` / `pen_hir.tmj` ↔ `worldContract.ts` / `seaEvents.ts`** :
  - Injecter dans `scripts/generate_crozon_map.py` (et régénérer `public/maps/crozon_rade.tmj`) les 4 stèles de lore manquantes (`stele_ker_ys_quay`, `stele_chapel_bell`, `stele_menhir_align`, `stele_dolmen_veil`), les 3 nœuds de dragage (`salvage_cove_drift`, `wreck_iroise`, `salvage_east_approach`), les 3 points de récolte (`fg_creek_apples`, `fg_chapel_salt`, `fg_chapel_heather`), `ws_crozon_moor`, `secret_stones_crozon` et une bouée `exit_zone` vers `pen_hir`.
  - Unifier les coordonnées des dangers maritimes (`whirlpool_central`, `fog_bank_east`, `salvage_fog_chest`, `sea_guardian_buoy`) depuis une **source de vérité unique** consommée à la fois par TypeScript et les scripts Python (JSON partagé `data/world/`).
- **Corrections gameplay & état critiques** :
  - Sérialiser `unbankedHold` dans `src/state/saveSystem.ts` pour ne plus perdre la cargaison au rechargement.
  - Aligner le déblocage des maîtrises de classe (`gameStore.ts` vs `battleController.ts`, Rang 3 vs Rang 5).
  - Corriger la sortie de `src/ui/MenhirQteOverlay.tsx` (`handleQuit` doit nettoyer `activePlateId` et `runtimeState.activePlateId`).
  - Câbler les déclencheurs manquants (`HIDDEN_COVES`, `standing_stones`) et corriger l'application de `veilNotePct` dans `finishRoastDuel()`.
  - Supprimer le code mort hérité de la V15 (`hermitDialogue.ts`, `katellDialogue.ts`, `yannDialogue.ts`, drapeaux store obsolètes, constantes `40×40×4m` de `worldContract.ts`).

#### 0.2 Découpage modulaire des monolithes
- **Combat** : éclater `src/engine/battle/battleController.ts` (~4 038 LOC) en modules clairs :
  - `src/engine/battle/battleStateMachine.ts` (transitions de phases)
  - `src/engine/battle/battleMath.ts` (formules de dégâts, Brisure, affinités, statuts — fonctions pures testables)
  - `src/engine/battle/enemyAi.ts` (patterns, synergies, phases de boss)
  - `src/engine/battle/qteTiming.ts` (fenêtres, feintes, modes d'accessibilité)
  - `src/engine/battle/battleChoreographer.ts` (événements caméra, hitstop, VFX, SFX)
- **Audio** : éclater `src/engine/audio/soundEngine.ts` (~3 143 LOC) en :
  - `src/engine/audio/audioContextBus.ts` (bus master/music/ambient/sfx/voices)
  - `src/engine/audio/ambientBedEngine.ts` (pluie, houle, foyer, marais, vent)
  - `src/engine/audio/sfxLibrary.ts` (samples + synthétiseurs ciblés)
  - `src/engine/audio/voiceBlipEngine.ts` (préparation voix courtes PNJ)
- **État** : découper `src/state/gameStore.ts` en **slices Zustand** (`worldSlice`, `heroSlice`, `economySlice`, `questSlice`, `roastSlice`, `battleSlice`, `seaSlice`, `uiSlice`).

#### 0.3 Sauvegarde Multi-Slots & Export/Import
- Refaire `src/state/saveSystem.ts` pour supporter :
  - **3 emplacements manuels + 1 emplacement Auto-Save** avec vignettes de résumé (Acte, zone, niveau, classe, temps de jeu, écus).
  - **Migration versionnée** (`migrateSave(raw)`) pour ne jamais casser les sauvegardes entre phases.
  - **Export / Import JSON** (bouton dans les paramètres pour sauvegarder ou transférer sa partie entre navigateurs/machines).

#### 0.4 Suite de Tests & Validateurs Data-Driven
- Ajouter `vitest` dans `package.json` (`npm test`, `npm run validate:content`).
- Écrire les premiers tests automatisés :
  - **Validateur de contrats de cartes** : vérifie que chaque stèle, récolte, secret, rencontre, quai et PNJ déclaré pour une zone jouable existe bien dans le `.tmj` correspondant avec une case marchable/navigable valide.
  - **Tests unitaires purs** : formules de combat, règles de joute, persistance/migration de sauvegarde, sanitaire JSON du moteur LLM.

### Definition of Done (Phase 0)
- [ ] `npm run validate:content` passe avec **0 avertissement** sur `crozon_rade` et `pen_hir`.
- [ ] `npm test` et `npx tsc --noEmit && npm run build` passent à 100 %.
- [ ] Sauvegarde multi-slots (3 slots + auto) + export/import vérifiés sans perte de cargaison.
- [ ] Aucun fichier moteur ne dépasse ~800–1 000 LOC sans responsabilité unique clairement isolée.
- [ ] Tous les bugs listés dans l'audit initial sont résolus et vérifiés.

---

## PHASE 1 — Refonte du Cœur Combat (Mécaniques, Animations, VFX & Mer 2.5D)

### Objectif
Transformer le combat en une véritable vitrine spectaculaire et tactique : profond pour un héros solo, nerveux dans le timing, lisible dans ses télégraphes et impressionnant visuellement (animations + VFX uniques par pouvoir).

### Chantiers & Tickets Concrets

#### 1.1 Mécaniques Tactiques : 5 Domaines, 3 Postures & Statuts
- Implémenter les **5 Domaines Bretons** (`granit`, `ecume`, `tempete`, `foyer`, `voile`) dans `battleMath.ts` et les fiches ennemis (faiblesses, résistances, immunités).
- Implémenter les **Réactions Élémentaires** (*Fracassement*, *Arc d'Iroise*, *Purification*, détonation de *Marque de l'Annwn*) et étendre le catalogue de statuts (Fissuré, Trempé, Étourdi, Brûlure du Foyer, Effroi, Silence).
- Implémenter le système de **3 Postures Commutables par classe** (changement 1×/tour, bonus passifs, modificateurs de compétences et indicateur visuel autour du héros sur la scène 2.5D + HUD).
- Enrichir l'**IA ennemie** : comportements de groupe (protection, soin, buff, préparation d'attaque chargée interruptible, phases de boss avec changements d'arène/météo).
- Ajouter les **4 modes d'accessibilité QTE** dans `SettingsModal.tsx` et `qteTiming.ts` (`Standard`, `Fenêtres Larges`, `Assisté`, `Tactique Pur / Auto`).

#### 1.2 Combats en Mer sur Scène 2.5D BD
- Enrichir la scène `sea_battle` avec le **pont dynamique du navire** (tangage synchronisé à la houle, embruns, variation visuelle selon Barque / Chaloupe / Cotre).
- Ajouter la barre d'**Actions de Navire** dans `BattleHud.tsx` (`Harpon / Pierrier`, `Fanal Anti-Voile`, `Manœuvre de Barre`, `Parlementer / Joute de Pont` contre adversaires intelligents).

#### 1.3 Refonte Visuelle 2.5D : Animations, VFX & Caméra Cinématique
- **Système d'animation 2.5D multi-frames / riggé** (`src/engine/render/CombatActorRig.ts`) :
  - Support de séquences d'animation nommées (`idle_breath`, `dash_in`, `windup`, `strike_1`, `strike_2`, `cast_channel`, `cast_release`, `parry_block`, `dodge_ghost`, `hurt_recoil`, `stagger_loop`, `defeat_dissolve`) avec courbes d'easing, ombres au sol dynamiques et rémanence d'esquive.
- **Moteur VFX de Combat dédié** (`src/engine/render/CombatVfxSystem.ts`) :
  - Bibliothèque de primitives VFX BD encrées : arcs de lame colorés par domaine, piliers/éclats de granit, vagues d'écume, éclairs ramifiés, colonnes de feu d'airain, sceaux runiques tournants au sol, ondes de choc, particules directionnelles et bulles d'onomatopées BD optionnelles.
  - **1 signature VFX unique par compétence** (pour les 4 classes et les attaques de boss).
- **Caméra BD & Impact Feel** (`Plate25dScene.ts`, `bdPostPass.ts`) :
  - Travellings d'approche sur l'attaquant, zoom dramatique sur Contre-Attaque / Compétence Ultime, hitstop calibré, flash d'impact BD noir/or, et télégraphes visuels codés par couleur + forme + son (`Or`, `Écarlate`, `Cyan`).

### Pipeline d'Assets (Phase 1)
- Mettre à jour `scripts/build_sprite_sheets.py` pour produire des planches animées multi-frames propres (4 classes + ennemis de Crozon/Pen-Hir + Boss Sonneur) avec alignement pivot au pixel près.
- Générer un atlas dédié `public/fx/combat_vfx_atlas.webp` (traits d'encre, runes, éclats, éclairs, fumées, ondes, impacts BD) normalisé via script Python.
- Créer 2 variantes de planches d'arènes supplémentaires pour Crozon/Pen-Hir (dont pont de barque en mer agitée).

### Risques & Mitigations
- *Surcharge visuelle pendant les QTE* → Séparer strictement la couche VFX (derrière/autour du personnage) et la couche Télégraphe/QTE (au premier plan avec contraste élevé et audio synchrone).
- *Coût de production des sprites animés* → Utiliser une base hybride : sprites clés multi-frames + animation procédurale des membres/armes/capes et effets d'encre superposés.

### Definition of Done (Phase 1)
- [ ] Les 4 classes disposent chacune de leurs 3 postures fonctionnelles, affinités de domaines et compétences dotées de VFX uniques.
- [ ] Les 4 modes d'accessibilité QTE sont testés et équilibrés.
- [ ] Les combats terrestres et navals sur Crozon/Pen-Hir tournent à **60 FPS stables** avec animations fluides, caméra dynamique et télégraphes limpides.
- [ ] Tests unitaires `battleMath.ts` (domaines, réactions, postures, Brisure) verts à 100 %.

---

## PHASE 2 — Leveling (1→30+), Arbres de Talents, Économie Écus, Équipement & UX RPG

### Objectif
Remplacer le système minimaliste actuel (Rang 1→6 sans monnaie ni équipement) par une **vraie boucle RPG de 10–20h** : montée de niveau gratifiante, builds différenciés, économie en Écus + Essence d'Ys, auberges, équipement complet et outils d'orientation indispensables.

### Chantiers & Tickets Concrets

#### 2.1 Leveling 1→30+, Attributs & Arbres de Talents
- Remplacer `src/config/progression.ts` par une courbe **Niveaux 1→30+** (`level`, `xp`, `statPoints`, `talentPoints`).
- Introduire les **5 attributs** (`vigueur`, `trempe`, `vivacite`, `arcane`, `verve`) reliés directement aux formules de combat, de navigation et de joutes verbales.
- Créer `src/config/talentTrees.ts` (3 branches × 6–7 nœuds par classe = 18–21 talents par classe) + écran dédié `src/ui/CharacterSheetModal.tsx` (stats, arbre interactif BD, aperçu des postures, bouton **Respec** en auberge).

#### 2.2 Économie Hybride, Auberges, Équipement & Artisanat
- Introduire la monnaie **Écus** (`ecus`) aux côtés de l'**Essence d'Ys** dans `economySlice`.
- Refondre la boucle d'extraction :
  - **À terre** : RPG classique (butin, récompenses de quêtes/joutes, achats/ventes, repos payant à l'auberge qui restaure PV/PA/états et permet d'avancer l'heure ou la marée).
  - **En mer & îles maudites** : conservation de la tension Coque / Fanal / Voile pour les trésors maritimes et dragages, mais les **objets de quête, l'équipement, l'XP et la majorité des Écus ne sont jamais perdus** en cas de naufrage doux.
- Créer le système d'**Équipement complet** (`src/config/equipment.ts`) :
  - Slots : `weapon`, `armor`, `accessory1`, `accessory2` (intégrant les 9 reliques existantes — toutes enfin obtenables ! — plus de nouveaux équipements/reliques).
  - Écran d'inventaire, comparaison d'objets et marchands (`src/ui/InventoryShopModal.tsx`).
- Étendre l'artisanat (`SanctuaryCraftModal.tsx` scindé par lieu) :
  - **Auberge / Cuisine bretonne** (`src/config/cooking.ts`) : repas donnant des buffs durables (ex. `+15% PV`, `+1 Verve`, résistance Froid/Sel).
  - **Alchimie / Herboristerie** : potions, baumes, huiles, bombes élémentaires.
  - **Forge Runique** : paliers +1→+5 pour armes/armures + gravure d'une **rune de Domaine**.

#### 2.3 Qualité de Vie RPG : Journal de Quêtes, Mini-Carte & Codex
- **Moteur de Quêtes data-driven** (`src/config/quests.ts`, `src/state/questSlice.ts`) : états `locked / available / active / step_n / completed / failed`, suivi d'objectifs multiples, récompenses (XP, Écus, Essence, objets, réputation de faction, déblocage de zone).
- **UI de Navigation & Suivi** :
  - `src/ui/QuestJournalModal.tsx` (onglets Principale / Classe / Factions / Side Missions & Contrats + épinglage d'une quête active sur le HUD).
  - **Mini-carte / Compas diégétique** dans `DiegeticHud.tsx` (direction de l'objectif suivi, quais, auberges, marée actuelle).
  - **Bestiaire, Herbier & Codex du Lore illustrés** (`src/ui/CodexModal.tsx`) : mise à jour automatique en combattant/explorant, affichant faiblesses élémentaires et indices de joutes.
  - **Voyage Rapide** clarifié sur le Portulan (entre ports, phares et points découverts).

### Definition of Done (Phase 2)
- [ ] Un joueur peut monter de niveau, répartir ses 5 attributs, investir dans les 3 branches de sa classe et respec à l'auberge.
- [ ] Boucle économique complète jouable sur Crozon : gagner des Écus → dormir/manger à l'auberge → acheter/équiper arme & armure → forger une rune → explorer.
- [ ] Toutes les reliques de la zone Crozon/Pen-Hir ont une vraie source d'obtention.
- [ ] Journal de quêtes, suivi HUD, mini-carte/compas et Codex (Bestiaire/Herbier/Lore) sont pleinement opérationnels.

---

## PHASE 3 — Refonte des Joutes Verbales, Side Missions & IA Gemini Étendue

### Objectif
Faire des joutes verbales une **mécanique culte, fiable et profondément rentable**, avec des règles tactiques limpides, de vrais enjeux RPG (résolution de conflits + side missions lucratives) et une IA Gemini active par défaut qui rend les tavernes et ports vivants.

### Chantiers & Tickets Concrets

#### 3.1 Nouveau Moteur de Joute Tactique ("Verbe & Gouaille")
- Remplacer la logique actuelle dans `src/config/roastDeck.ts` et créer `src/engine/roast/roastEngine.ts` (pur TypeScript, 100 % testé) :
  - **Vrai Triangle de Postures Rhétoriques** : `Gouaille > Faste > Sang-Froid > Gouaille`, affiché fidèlement dans l'UI et calculé réellement dans `evaluateExchange()`.
  - **Intention annoncée du PNJ** à chaque échange (lisible via indices textuels et icône de posture, influencée par l'attribut **Verve**).
  - **Points Faibles liés au Codex** : chaque découverte sur une stèle, dans un dialogue ou une rumeur s'inscrit dans la fiche PNJ du Codex et surligne les cartes qui l'exploitent en duel.
  - **Deckbuilder léger** : le joueur choisit sa main/deck actif (8–12 cartes) parmi sa collection ; les 51+ cartes ont **100 % de sources d'obtention réelles** (niveau de Verve, quêtes, victoires, livres/stèles, achats de rumeurs).
  - **Jauge de Panache & Réplique Finale** : enchaîner de bons contres charge une botte secrète de classe ou de réputation.
- Refondre `src/ui/NpcDialogueModal.tsx` : mise en scène BD dynamique (phylactères animés, expressions de portraits changeantes, réaction de la foule, lecture immédiate du triangle et des enjeux du duel avant d'accepter).

#### 3.2 Résolution Alternative de Conflits & Side Missions Rentables
- **Résolution alternative** : ajouter un hook `diplomaticResolution` sur les rencontres contre des adversaires intelligents (contrebandiers, gardes, corsaires, certains spectres conscients) permettant de déclencher une joute pour éviter le combat, obtenir un passage/trésor, ou imposer un malus de moral si le combat éclate quand même.
- **Side Missions débloquées par Joutes** : créer **6 à 8 premières quêtes annexes complètes** sur Crozon/Pen-Hir (paris de taverne, livraison de contrebande, récupération d'épave, enquête sur un marchand, défi de pêche) récompensées en **Écus**, équipement et cartes rares.

#### 3.3 Worker Cloudflare Gemini Activé par Défaut & Périmètre Étendu
- Basculer `DEFAULT_LLM_CONFIG.provider` vers `'proxy'` dans `src/ai/roastLlmEngine.ts` (tout en gardant le réglage `offline` accessible en 1 clic).
- Étendre `workers/roast-proxy/src/index.ts` et `roastLlmEngine.ts` :
  - Nouveau endpoint/mode **Rumeurs & Réactions Monde** (`/api/world-banter`) : réagit aux quêtes terminées, à la réputation des 4 factions, à la météo, à l'heure et à la classe du héros.
  - **Cache persistant local (par signature d'état + TTL)** pour limiter les appels réseau et rester très largement dans le quota du Worker.
  - **Fallback offline instantané et silencieux** (zéro écran bloqué, zéro erreur visible joueur).

### Definition of Done (Phase 3)
- [ ] Tests unitaires prouvant que le triangle `Gouaille / Faste / Sang-Froid`, les angles, les points faibles Codex et le Panache correspondent exactement à l'UI.
- [ ] 100 % des cartes du deck de Crozon/Pen-Hir ont une méthode d'obtention réelle en jeu.
- [ ] Au moins 2 rencontres conflictuelles résolubles par joute ET 6+ side missions génératrices d'Écus/loot jouables sur Crozon/Pen-Hir.
- [ ] Worker Gemini actif par défaut avec cache, rumeurs contextuelles et bascule offline transparente vérifiée (mode avion / timeout simulé).

---

## PHASE 4 — Refonte Visuelle HD-2D, Audio/Voix & Acte I Complet (Presqu'île de Crozon)

### Objectif
Élever **la Presqu'île de Crozon et la Pointe de Pen-Hir** au niveau final de qualité visuelle, sonore et narrative pour livrer un **Acte I irréprochable (2–3h de jeu, publiable en Démo Chapitre 1)** servant d'étalon-or pour la suite.

### Chantiers & Tickets Concrets

#### 4.1 Enrichissement Visuel HD-2D, Villes Vivantes & 1ers Donjons
- **Agrandir & densifier la Presqu'île de Crozon** :
  - Refaire **Havre de Ker-Ys** en vrai bourg portuaire vivant (place du marché, taverne/auberge *L'Ancre d'Ys*, forge d'Erwan, chantier naval de Corentin, cale de pêche, maisons variées, enseignes, linges, mouettes, fumées, fanaux).
  - Ajouter de nouveaux bâtiments 3D BD dans `Building3dFactory.ts` (auberge à colombages/granit, halle de marché, fortin côtier, phare, ruines d'arche).
  - **Routines Jour / Nuit PNJ** (`WorldLivingActors.ts`) : horaires de présence (marchands de jour, veillée en taverne le soir, contrebandiers et patrouilles/anomalies de nuit).
- **1ers Donjons HD-2D & Cycle des Marées (v1)** :
  - Implémenter le **Cycle des Marées** (`src/config/tides.ts` + shader niveau d'eau dynamique dans `Hd2dWorldScene.ts` + indicateur HUD).
  - Créer **2 vrais donjons explorables à pied en HD-2D** pour l'Acte I :
    1. **Grottes Marines de Morgat / Crozon** *(accessibles à marée basse, énigme de fanaux/runes, coffres et mini-boss)*.
    2. **Tumulus des Landes / Dolmen Souterrain** *(salles mégalithiques, leviers oghamiques, relique `torc_tumulus`)*.
- **Planches 2.5D BD additionnelles** : intérieur de la Forge d'Erwan, Chambre/Cuisine de l'Auberge, Chantier naval, et **3–4 planches cinématiques BD** pour les moments clés de l'Acte I (ouverture, éveil du Menhir, chute du Sonneur, révélation de Pen-Hir).

#### 4.2 Refonte Audio Complète (Acte I)
- Installer les pistes musicales manquantes dans `public/audio/` (`theme_hamlet.mp3`, `theme_pen_hir.mp3`, `theme_tavern_joust.mp3`, `theme_dungeon_act1.mp3`, `theme_sea_combat.mp3`).
- Remplacer les SFX critiques purement synthétiques par des **samples mixés** (armes, sorts des 5 domaines, parries, mer, taverne, pas, cloches).
- Produire et brancher les **voix courtes / onomatopées expressives** (`voiceBlipEngine.ts`) pour les 11 PNJ de Crozon & Pen-Hir.

#### 4.3 Scénario Complet de l'Acte I & Quêtes de Classe (Chapitre 1)
- Écrire et implémenter la **trame narrative complète de l'Acte I** (*La Veille de Crozon*) : prologue jouable, enquête sur les disparitions, apparition des tensions entre *Veilleurs*, *Ligue d'Iroise* et *Clergé*, choix moral de fin d'Acte I impactant la réputation.
- Implémenter le **Chapitre 1 de la quête personnelle de chacune des 4 classes**.
- Ajouter un **onboarding / tutoriel diégétique fluide** (sans murs de texte : apprentissage par l'action sur les 15 premières minutes).

### Definition of Done (Phase 4 — Jalon Démo Chapitre 1)
- [ ] Acte I jouable de bout en bout (2–3h avec quêtes annexes, 2 donjons HD-2D, marée basse, joutes, forge, cuisine, boss et fin d'Acte I).
- [ ] 100 % des zones de l'Acte I ont leur propre thème musical, SFX hybrides et voix courtes PNJ.
- [ ] Cinématiques BD et routines jour/nuit fonctionnelles.
- [ ] Playtest complet validé : zéro blocage (y compris en cas de montée des marées), VRAM `<= 160 MB`, chargement initial fluide sur navigateur.

---

## PHASE 5 — Grand Finistère, Mer d'Iroise, Évolution du Navire & Actes II–IV

### Objectif
Déployer l'envergure complète du **Grand RPG Finistère (10–15h)** en combinant une grande Mer d'Iroise navigable (~35 %) et de nouvelles régions terrestres contrastées (~65 %), soutenues par l'évolution du navire et les arcs des 4 factions.

### Découpage en 3 Lots Incrémentaux (pour livrer du jouable à chaque jalon)

#### Lot 5A — Acte II : Mer d'Iroise Navigable, Évolution du Navire & Archipel
- **Grande carte maritime `mer_iroise.tmj`** (zone navigable HD-2D avec courants, vents, bancs de brouillard, phares-amers, récifs dynamiques selon la marée et points d'accostage vers les îles/côtes).
- **Évolution du navire** :
  - **Chaloupe à Voile** (mécanique d'orientation de voile au vent + vitesse + harpon + grappin de dragage).
  - **Cotre Armé d'Iroise** (débloqué fin Acte II / début Acte III pour affronter Ouessant/Sein).
- **Activités maritimes** : mini-jeu de **Pêche** (poissons régionaux → cuisine/écus), **Dragage d'épaves**, cartes au trésor et rencontres navales variées (corsaires négociables par joute, créatures marines).
- **Îles explorables HD-2D + villes/ports** : **Archipel de Molène** (repaire de la Ligue d'Iroise), **Île d'Ouessant** (bourg + Grand Phare + donjon *Crypte du Phare*), **Île de Sein** (cité des Veilleuses + récifs).
- **Scénario Acte II** (*Les Feux d'Iroise*) + Chapitre 2 des quêtes de classe + thèmes musicaux Mer/Îles.

#### Lot 5B — Acte III : Forêt & Chaos de Huelgoat + Abbaye de Landévennec
- **2 nouveaux biomes terrestres majeurs** avec palettes, tilesets, props et musiques propres :
  - **Abbaye fortifiée de Landévennec** (portail fluvial, cloître, scriptorium 2.5D, donjon *Catacombes de l'Abbaye*).
  - **Forêt & Chaos de Huelgoat** (blocs granitiques cyclopéens, sous-bois moussus, rivière d'argent, donjon *Grotte du Diable / Gouffre*).
- **Nouveaux ennemis & bestiaire folklorique** (Korrigans, Lavandières de nuit, Chevaliers corrompus, Ombres sylvestres).
- **Scénario Acte III** (*L'Encre et le Granit*) : révélations sur Gradlon, Dahut et les factions ; choix politique majeur modifiant les alliances et accès.

#### Lot 5C — Acte IV : Marais du Yeun Elez & Monts d'Arrée (Brasparts / Roc'h Ruz)
- **3 zones de fin de campagne terrestre** (déverrouillant et étoffant les stubs de `worldContract.ts`) :
  - **Marais du Yeun Elez** : passerelles de bois, tourbières traîtresses, brouillards denses, donjon labyrinthique du **Gouffre du Youdig (2e Sceau)** + relique `tourbe_yeun`.
  - **Monts d'Arrée : Village & Mont Saint-Michel de Brasparts** (auberge des landes, Chapelle de la Cloche d'Airain, Frère Ronan).
  - **Crêtes de Roc'h Ruz** : vents violents, alignements de quartz, **3e Sceau** + relique `quartz_roch_ruz`.
- **Climax Acte IV** : sonner la **Cloche d'Airain de Brasparts** (`echo_saint_michel`) → déclenchement de la Grande Marée d'Équinoxe et émergence des Ruines d'Ys au large !
- **Chapitre 3 (final) des quêtes de classe** + musiques dédiées (`theme_yeun_elez.mp3`, `theme_brasparts.mp3`, `theme_roch_ruz.mp3`).

### Definition of Done (Phase 5)
- [ ] Les 5 premières régions du Finistère + l'Archipel d'Iroise sont intégralement jouables, reliés sans rupture par mer et voyage rapide.
- [ ] Les 3 paliers de bateau, la pêche, le dragage et le cycle des marées sont actifs et rentables.
- [ ] Actes II, III et IV complets avec réputations des 4 factions, bestiaire enrichi (25+ archétypes ennemis) et 25+ quêtes annexes/joutes.
- [ ] Validateur de contenu vert sur toutes les cartes `.tmj` ; budget VRAM respecté lors des transitions inter-régions.

---

## PHASE 6 — Acte Final (Ruines d'Ys), Fins Multiples, Endgame & Release 1.0

### Objectif
Offrir un dénouement mémorable à la hauteur de la légende de Ker-Ys, un vrai contenu Endgame pour les joueurs complétionnistes, un équilibrage complet sur 10–20h+ et un packaging irréprochable.

### Chantiers & Tickets Concrets

#### 6.1 Acte V : Les Ruines Émergées d'Ys & 4 Fins Multiples
- **Zone & Donjon final majeur** : approche navale en Cotre Armé à travers la tempête d'équinoxe → **Parvis de la Digue** → **Cathédrale Engloutie d'Ys** (énigmes combinant marées, runes et postures ; confrontations avec les représentants des factions selon tes choix passés ; options de résolution par joute verbale sur les lieutenants).
- **Boss Final Multi-Phases** (*L'Écho de Dahut / Le Cœur du Glas*) exploitant les 5 domaines, les 3 postures et les reliques récoltées.
- **4 Fins distinctes illustrées en planches BD** (*Le Sceau Éternel*, *La Croisade d'Airain*, *La Couronne des Abysses*, *L'Accord des Deux Mondes*) + épilogue réactif aux choix majeurs (factions, PNJ aidés, quête de classe).

#### 6.2 Contenu Endgame & Rejouabilité
- **Chasses aux Boss Légendaires d'Iroise** (5 contrats de guilde de haut niveau : *Léviathan des Tas de Pois*, *Ankou du Youdig*, *Morgane d'Ouessant*, *Sentinelle de Quartz*, *Amiral Fantôme*).
- **Tournoi des Grandes Gueules** (championnat de joutes verbales à *L'Ancre d'Ys* avec adversaires spéciaux, titres et récompenses uniques).
- **Gouffre Abyssal d'Ys** (donjon optionnel niveau 28–35 à défis).
- **New Game+ (Mode *Annwn+*)** : reprise avec Codex/cosmétiques/deck conservés, nouveaux patterns ennemis et équipements mythiques.

#### 6.3 Équilibrage Global, Optimisation & Distribution
- **Passe complète d'équilibrage** : courbe XP 1→30+, économie en Écus (auberges/navires/équipement sans grind excessif ni inflation), difficulté (`Récit` / `Veilleur` / `Annwn`), taux de victoire des joutes.
- **Audit performance & accessibilité** : profilage GPU/CPU sur machines modestes, vérification AZERTY / QWERTY / Manette / Souris, taille de police et contrastes BD, test complet en mode offline et avec Worker Gemini.
- **Packaging & Release** :
  - Build Web optimisé GitHub Pages + bundle itch.io (`npm run build:itch`).
  - Configuration prête pour un wrapper Desktop (**Tauri** ou **Electron**) si publication Steam/itch Desktop décidée.

### Definition of Done (Phase 6 — Release 1.0)
- [ ] Campagne complète (Actes I → V) + 4 fins multiples vérifiées de bout en bout par playtest intégral.
- [ ] Tout le contenu Endgame (Boss légendaires, Tournoi de joutes, Gouffre Abyssal, NG+) est déblocable et fonctionnel.
- [ ] Zéro erreur console, 100 % des tests unitaires et validateurs de contenu verts, sauvegardes compatibles et exportables.
- [ ] Paquet itch.io et déploiement Web vérifiés de bout en bout.

---

## 3. Ordre d'Exécution Immédiat (Par où commencer demain ?)

Pour maximiser la vélocité sans accumuler de dette, le démarrage suit l'ordre exact de la **Phase 0** :
1. Installer `vitest` et écrire le **script de validation de contrat** (`.tmj` ↔ `worldContract.ts` / `seaEvents.ts`).
2. Corriger d'un bloc les **bugs d'audit** (`crozon_rade.tmj`, `saveSystem.ts`, maîtrise Rang 3/5, `MenhirQteOverlay`, `veilNotePct`, suppression du code mort V15).
3. Mettre en place la **sauvegarde multi-slots + export/import** et découper `gameStore.ts`, `battleController.ts` et `soundEngine.ts` en modules propres.
4. Enchaîner directement sur la **Phase 1 (Refonte Combats + Animations + VFX)** sur cette fondation assainie.
