# PENN-AR-BED : LE VOILE D'YS — Bible de Conception (Game Design Bible)

> **Version :** 1.0 (Vision cible Grand RPG Finistère — Post-V2 HD-2D)
> **Statut :** Document de référence validé — guide l'ensemble des Phases 0 à 6 de [`docs/ROADMAP.md`](./ROADMAP.md).

---

## 1. Identité, Format & Piliers d'Expérience

| Axe | Décision verrouillée |
|---|---|
| **Genre** | RPG d'aventure narratif & tactique en **HD-2D + 2.5D Bande Dessinée franco-belge** |
| **Durée & Format** | Grand RPG complet de **10 à 20+ heures** (5 Actes, nombreuses quêtes annexes, factions, fins multiples, contenu endgame & NG+) |
| **Protagoniste** | **Héros solo pur** (4 classes jouables : *Garde-Menhir*, *Passeur d'Écume*, *Barde-Tisseur*, *Ombrier du Yeun*), dont la profondeur vient des **postures**, **arbres de talents**, **équipements** et **spécialisations** |
| **Équilibre Monde** | **Double échelle ~65 % Terre / ~35 % Mer & Îles** (grandes zones terrestres, villes/ports et donjons à pied + Mer d'Iroise navigable HD-2D vers des archipels et îlots) |
| **Plateforme cible** | **Web prioritaire** (navigateur, itch.io, GitHub Pages — budget VRAM/poids strictement maîtrisé, sauvegardes multi-slots + export/import JSON) avec architecture proprement compatible packaging **Desktop (Electron/Tauri)** ultérieur |
| **Pipeline de prod** | **Hybride renforcé** : génération IA + scripts Python de normalisation BD/pixel + shaders/particules procéduraux + audio mixte (stems musicaux + samples SFX + synthèse WebAudio) |

### Les 4 Piliers d'Expérience
1. **Une Bande Dessinée bretonne vivante** : atmosphère *ligne claire / aquarelle encrée* (granit humide, bruyère, embruns, runes cyan et fanaux ambrés), villes animées, cycle jour/nuit et météo changeante.
2. **Récit mystique, politique & gouaille** : le mythe d'Ys mêlé à la Bretagne médiévale du XIVe siècle — enjeux dramatiques de factions, légendes celtiques, humour sec et joutes verbales pleinement intégrées à la boucle RPG.
3. **Combats réactifs spectaculaires & lisibles** : tour par tour actif (*Clair Obscur × Sea of Stars*) sublimé par des animations BD fluides, des VFX uniques par pouvoir, 5 domaines bretons, 3 postures par classe et une accessibilité QTE complète.
4. **Vraie montée en puissance & liberté d'exploration** : leveling 1→30+, arbres de talents, économie complète (écus, auberges, équipement, forge, cuisine), marées dynamiques et évolution tangible du navire.

---

## 2. Direction Artistique & Environnement Sonore

### 2.1 Direction Artistique (HD-2D + 2.5D BD)
- **Palette signature** : ardoise atlantique, granit moussu, bruyère pourpre/ocre, encrage noir franc (`#0d1114`), accents diégétiques **cyan runique** (magie d'Ys / menhirs) et **ambre chaleureux** (lanternes, foyers d'auberge, phares).
- **Architecture Hybride Intérieurs / Donjons** :
  - **Planches 2.5D BD illustrées et animées** (`Plate25dScene`) pour les **auberges, boutiques, forges, chapelles, panoramas et cinématiques d'Actes** — avec masques FX (feu, pluie sur vitraux, bougies, brume), parallaxe douce et personnages interactifs.
  - **Vrais lieux explorables à pied en HD-2D** (`Hd2dWorldScene`) pour les **villes/ports**, **landes/forêts**, **îles**, **donjons**, **grottes marines**, **abbayes en ruines** et **sanctuaires à énigmes**.
- **Lisibilité & Vie dans l'Overworld** :
  - Bâtiments 3D BD à contours encrés variés (maisons de pêcheurs, tavernes, halles, tours fortifiées, abbayes, phares, moulins, épaves).
  - Animations fluides (sprites directionnels multi-frames pour marche/course/interaction/pêche/sort), faune (mouettes, corbeaux, ombres abyssales, poissons, chats de port) et **routines jour/nuit des PNJ** (marchands le jour, veillées d'auberge le soir, contrebandiers et rencontres occultes la nuit).

### 2.2 Environnement Sonore, Musique & Voix
- **Musiques celtiques/bretonnes dédiées par région, ville et combat** (`public/audio/tracks.json` + moteur adaptatif à crossfade égal-puissance) :
  - Instrumentation identitaire : harpe celtique, violon/fiddle, flûte/tin whistle, bombarde/biniou ponctuels, percussions cadre (bodhrán), nappes vocales sombres pour Ys/Annwn.
  - Stems distincts pour : Menu, Villes/Auberges, Presqu'île de Crozon, Pointe de Pen-Hir, Mer d'Iroise (calme vs tempête), Huelgoat/Landévennec, Marais du Yeun Elez, Monts d'Arrée (Brasparts/Roc'h Ruz), Ruines d'Ys, Combat standard, Combat naval, Boss & Phase II, Joute verbale de taverne.
- **SFX Hybrides (Samples + WebAudio)** :
  - Vrais samples haute définition pour les impacts critiques (acier, marteau de granit, fracas d'eau, cloches de bronze, crépitement de feu, foule de taverne, voix de corne de brume).
  - Couche WebAudio procédurale conservée pour la modulation continue (vent, pluie, houle, réverbération d'intérieur/grotte, filtres de pression du Voile).
- **Voix Expressives Courtes par PNJ** (façon *Hollow Knight / Banjo / Zelda*) :
  - Chaque PNJ majeur possède une banque légère (6–10 micro-clips audio WebM/OGG : salut, rire, grognement, surprise, provocation, agacement) jouée à l'apparition des phylactères et pendant les joutes verbales, donnant immédiatement du caractère sans alourdir le poids Web.

---

## 3. Architecture du Monde : Grand Finistère & Mer d'Iroise

### 3.1 Les 6 Grandes Régions & Biomes (Ratio ~65 % Terre / ~35 % Mer & Îles)

| Région | Type & Biomes | Villes / Lieux Emblématiques | Donjons / Sanctuaires Clés |
|---|---|---|---|
| **1. Presqu'île de Crozon** *(Acte I)* | Côte granitique, landes de bruyère, falaises, criques | **Havre de Ker-Ys** (bourg agrandi : port, taverne *L'Ancre d'Ys*, auberge, forge, marché), **Bourg de Camaret / Morgat**, Pointe de Pen-Hir | Grottes marines de Morgat *(marée basse)*, Dolmen de la Faille, Tumulus des Landes, Fort de la Pointe |
| **2. Mer d'Iroise & Archipels** *(Actes II–V, 35 %)* | Haute mer HD-2D, récifs, courants, brouillards, îlots | **Tas de Pois**, **Archipel de Molène**, **Île d'Ouessant** (Grand Phare & bourg), **Île de Sein** (cité des Veilleuses) | Épave engloutie du *Nef de Gradlon*, Crypte du Phare d'Ouessant, Récif des Morganes |
| **3. Terres Boisées & Abbaye** *(Acte III)* | Forêt profonde, chaos granitique, estuaire boisé | **Abbaye fortifiée de Landévennec** (scriptorium, portail fluvial), **Forêt & Chaos de Huelgoat** | Catacombes de l'Abbaye, Grotte du Diable / Gouffre de Huelgoat |
| **4. Marais du Yeun Elez** *(Acte IV)* | Tourbières noyées, passerelles pourries, brumes denses | Camp des tourbiers, Relais du Passeur | **Gouffre du Youdig** (Porte de l'Annwn) — sanctuaire labyrinthique |
| **5. Monts d'Arrée** *(Acte IV)* | Crêtes de quartzite, landes battues par les vents | **Village de Brasparts**, **Mont Saint-Michel de Brasparts** (Chapelle & Cloche d'Airain), **Crêtes de Roc'h Ruz** | Alignements de Quartz, Sanctuaire de la Vigie de Roc'h Ruz |
| **6. Les Ruines Émergées d'Ys** *(Acte V + Endgame)* | Cité engloutie cyclopéenne, digues brisées, vitraux d'eau | Parvis de la Digue, Palais submergé de Dahut, Beffroi du Glas | **Cathédrale Engloutie d'Ys** *(Donjon final multi-étages)* & **Gouffre Abyssal** *(Endgame)* |

### 3.2 Cycle des Marées Dynamique
En complément du cycle Jour/Nuit (24h) et de la Météo bretonne, un **Cycle des Marées** (2 marées par jour in-game : *Marée Basse*, *Montante*, *Marée Haute*, *Descendante*, affiché sur le Cadran Marin du HUD et prévisible via l'almanach au port) transforme activement le terrain :
- **À Marée Basse** : accès à pied aux **grottes marines** (ex. Morgat), grèves découvertes, **chaussées submersibles** vers des îlots secrets, épaves échouées à fouiller, récolte de sel/algues rares.
- **À Marée Haute** : accès en bateau à des criques surélevées, passage au-dessus de certains hauts-fonds, courants plus vifs ouvrant des routes rapides en Mer d'Iroise.
- **Sécurité anti-blocage** : alerte sonore/visuelle avant la remontée des eaux + sorties de secours/points de rappel vers la berge (jamais de softlock).

### 3.3 Navigation Maritime, Évolution du Navire & Activités en Mer
Le bateau est un pilier de progression tangible en **3 paliers visuels et mécaniques** (modèles riggés distincts en HD-2D et ponts distincts en combat 2.5D) :
1. **Barque Côtière** *(Acte I)* : rames cadencées, cabotage dans la rade de Crozon et jusqu'aux Tas de Pois. Fragile en haute mer.
2. **Chaloupe à Voile Bretonne** *(Acte II, achat/chantier naval)* : voile aurique orientable au vent (vitesse accrue), cale élargie, supporte les courants vers **Molène** et l'estuaire de **Landévennec**, débloque **grappin de dragage** et **harpon de proue**.
3. **Cotre Armé d'Iroise** *(Actes III–V)* : coque renforcée chêne/bronze runique, **fanal anti-Voile** puissant, **pierrier/harpon runique**, cabine de repos sommaire en mer — permet d'affronter les raz de **Ouessant**, **Sein** et les approches des **Ruines d'Ys**.

**Activités rentables en mer** :
- **Pêche côtière & hauturière** (bancs visibles en mer, mini-jeu rapide de ferrage, poissons utilisés en cuisine d'auberge ou vendus en écus).
- **Dragage d'épaves & chasses aux trésors** (cartes au trésor obtenues via joutes, quêtes ou bouteilles à la mer → coffres d'écus, schémas de forge, reliques).
- **Pression du Voile & Météo en mer** : la tension *Dredge* (visibilité, houle, fanal, coque, Voile) reste présente au large et autour des îles maudites pour récompenser la prise de risque (trésors bonus), **sans jamais détruire les objets de quête ni bloquer la progression RPG**.

---

## 4. Scénario Principal (5 Actes), Factions & Lore

### 4.1 Prémisse : Bretagne XIVe × Mythe d'Ys
An de grâce 1358. Tandis que la Bretagne saigne sous la Guerre de Succession entre partisans de Blois et de Montfort, les cloches d'airain de **Ker-Ys** se remettent à sonner sous la Mer d'Iroise. Le **Voile d'Ys** déborde des abysses, corrompant les marées et réveillant les morts de l'Annwn. Mais la catastrophe n'est pas qu'un fléau naturel : plusieurs factions humaines convoitent les reliques, l'or englouti ou la clef des écluses de la princesse **Dahut**.

### 4.2 Les 4 Factions & Réputation
Chaque faction possède une jauge de réputation (`Hostile → Méfiante → Neutre → Alliée → Révérée`), des quêtes dédiées, des marchands exclusifs et une influence directe sur les **fins multiples** :
1. **Les Veilleurs de Crozon** *(Yann, Katell, Gwenola)* — Marins et anciens gardiens des amers qui veulent **sceller à jamais** les passes d'Ys pour protéger les vivants.
2. **La Ligue d'Iroise (Corsaires & Contrebandiers)** *(Soazig, Capitaines de Molène/Sein)* — Pragmatiques, cupides mais libres ; veulent **piller les richesses d'Ys** et briser le monopole seigneurial et clérical.
3. **L'Abbaye de Landévennec & le Clergé** *(Frère Ronan, Abbé de Landévennec)* — Héritiers de Saint Guénolé ; veulent **purifier et consacrer** les sceaux par la foi et la cloche de Brasparts, quitte à écraser les vieilles croyances païennes.
4. **Le Cercle des Pierres (Anciens des Monts d'Arrée)** — Druides/bardes secrets et gardiens mégalithiques ; affirment que le Voile répond à un déséquilibre ancien et cherchent un **Pacte d'Apaisement** avec l'Annwn plutôt qu'une destruction brutale.

### 4.3 Arc en 5 Actes & Quêtes de Classe
- **Acte I — La Veille de Crozon** *(Presqu'île de Crozon & Pen-Hir)* : Arrivée du héros, enquête sur les disparitions au port de Ker-Ys, réveil du Grand Menhir, défaite du *Sonneur Englouti*, ouverture de la Pointe de Pen-Hir et bris du **1er Sceau (Iroise)** ; découverte du complot humain derrière le réveil des écluses.
- **Acte II — Les Feux d'Iroise** *(Mer d'Iroise, Molène, Ouessant, Sein)* : Acquisition de la Chaloupe à Voile, enquête auprès des Veilleuses de Sein et du Phare d'Ouessant, affrontements avec la Ligue d'Iroise et les spectres marins ; récupération de l'Astrolabe des Écluses.
- **Acte III — L'Encre et le Granit** *(Abbaye de Landévennec & Forêt de Huelgoat)* : Remontée vers l'Abbaye pour déchiffrer la Chronique interdite de Gradlon et Dahut ; intrusion dans le Chaos de Huelgoat et choix politique majeur entre Clergé, Contrebandiers et Cercle des Pierres.
- **Acte IV — Les Portes de l'Annwn** *(Marais du Yeun Elez & Monts d'Arrée)* : Traversée des tourbières jusqu'au **Gouffre du Youdig (2e Sceau)**, ascension de **Roc'h Ruz (3e Sceau)** et convocation de la **Cloche d'Airain au Mont Saint-Michel de Brasparts**.
- **Acte V — La Cité Sous le Voile** *(Les Ruines Émergées d'Ys)* : À la grande marée d'équinoxe, les digues d'Ys émergent au large de Crozon. Assaut final en Cotre Armé, traversée de la Cathédrale Engloutie, confrontation dramatique (combat + option rhétorique/narrative sur les lieutenants et choix final face à l'Écho de Dahut / Cœur du Glas).
- **Quêtes dédiées aux 4 Classes** : chaque classe dispose d'un **fil narratif personnel en 3 chapitres** (ex. le *Garde-Menhir* enquête sur l'ordre brisé des Alignements ; le *Passeur d'Écume* retrouve son équipage disparu près d'Ouessant ; le *Barde-Tisseur* reconstitue le Gwerz interdit de Dahut ; l'*Ombrier du Yeun* règle sa dette avec le Passeur du Youdig), ainsi que de répliques et résolutions uniques tout au long du jeu.
- **Fins Multiples (4 dénouements majeurs)** : *Le Sceau Éternel* (Veilleurs), *La Croisade d'Airain* (Abbaye), *La Couronne des Abysses* (Ligue/ambition), *L'Accord des Deux Mondes* (Cercle des Pierres / Fin secrète si conditions réunies).

---

## 5. Système de Combat Réactif 2.5D BD Cinématique

### 5.1 Boucle Tactique & Réactive (*Clair Obscur × Sea of Stars*)
- **Tour par tour rythmé** avec gestion de l'**Élan (PA : 0→8)**, jauge de **Posture / Brisure** sur chaque ennemi (Brisure = étourdissement + vulnérabilité + `+1 PA` Break-Chain), et **défense active** sur les attaques ennemies :
  - **Télégraphe Or (`parryable`)** : Parade parfaite (`+1 PA` + Contre-attaque si toute la séquence est parée) ou Esquive.
  - **Télégraphe Écarlate (`crimson_unblockable`)** : Esquive obligatoire (la parade échoue).
  - **Télégraphe Cyan (`counter_spell` / rupture)** : Interruptible par compétence runique ou posture adaptée.
  - **Tempos variés** : coups directs, feintes, rafales multi-coups et attaques de zone.
- **Accessibilité QTE intégrée** : 4 modes indépendants de la difficulté ennemie (`Standard`, `Fenêtres larges +35%`, `QTE Assistés`, `Automatique / Tactique pur` permettant de jouer 100 % stratégie sans pénalité narrative).

### 5.2 Les 5 Domaines Bretons & Réactions Élémentaires

| Domaine | Couleur VFX | Spécialité & Statut associé | Synergies / Réactions clés |
|---|---|---|---|
| **Granit** *(Physique/Terre)* | Ocre & Gris gravé | Lourds dégâts de **Brisure**, brise *Carapace de Quartz*, applique **Fissuré** (`-20% DEF`) | *Granit* sur cible *Trempée/Gelée* → **Fracassement** (dégâts critiques + onde AoE) |
| **Écume / Sel** *(Eau/Givre)* | Bleu-Vert écume | Applique **Trempé / Brûlure de Sel** (DoT + vulnérabilité Tempête), dissipe les brûlures | Prépare les combos **Tempête** et **Granit** |
| **Tempête / Vent** *(Suroît/Foudre)* | Blanc-Bleu électrique | Haute vitesse, coups multiples, applique **Étourdi / Charge de Suroît**, repousse le tour ennemi | *Tempête* sur cible *Trempée* → **Arc d'Iroise** (dégâts bonus qui rebondissent sur tous les ennemis) |
| **Foyer / Feu** *(Flamme/Airain)* | Ambre & Braise | Purification, applique **Brûlure du Foyer** (DoT élevé), très efficace contre tourbe/morts-vivants | *Foyer* sur cible *Marquée par le Voile* → **Purification** (explosion sacrée + soin léger) |
| **Voile / Runique** *(Annwn/Ombre)* | Cyan spectral & Violet | Perforation d'armure, applique **Marque de l'Annwn** (`+40%` dégâts reçus) ou **Silence/Effroi** | Amplifie les finishers et interagit avec les faiblesses spectrales |

### 5.3 Les 3 Postures Commutables par Classe (Profondeur Héros Solo)
Le héros peut changer de posture **1 fois par tour (action gratuite ou liée à une compétence de transition)**, transformant son style en plein combat :

- **Garde-Menhir** : *Rempart de Granit* (fenêtre parade élargie, bouclier sur parade) · *Masse des Alignements* (`+30%` dégâts/Brisure, moins de défense) · *Veille Oghamique* (contre-attaques chargées d'énergie runique + génération PA).
- **Passeur d'Écume** : *Lame du Suroît* (coups rapides multi-QTE, génération Élan) · *Garde de Caboteur* (esquive étendue + riposte automatique) · *Assaut d'Abordage* (dégâts critiques massifs sur cibles brisées ou mouillées).
- **Barde-Tisseur** : *Accord Solaire* (soins, boucliers, purification Foyer) · *Dissonance d'Ys* (malédictions, Voile/Tempête, altérations d'état) · *Cadence de Gwerz* (les compétences coûtent `-1 PA` en chaîne mais réduisent la garde).
- **Ombrier du Yeun** : *Faucheur de Brume* (pose/détonne *Marque de l'Annwn*, critiques) · *Pas du Marais* (esquive parfaite crée un leurre + poison/Froid) · *Miroir du Voile* (convertit la pression du Voile ou les PV perdus en burst runique).

### 5.4 Combats en Mer (Scène 2.5D BD Pont de Navire)
Les rencontres en mer (monstres marins, spectres de récifs, équipages corsaires) utilisent le **même moteur de combat 2.5D BD**, avec un décor de **pont de navire qui tangue dans la houle** correspondant au palier de bateau actuel, et une rangée dédiée d'**Actions de Navire** (recharge par tours) :
- **Harpon / Pierrier de Proue** : forte Brisure à distance (indispensable contre créatures géantes ou coques adverses).
- **Fanal Anti-Voile** : dissipe le brouillard tactique en combat et révèle les points faibles spectraux.
- **Manœuvre de Barre** : esquive collective d'une vague géante / attaque de zone ennemie.
- **Parlementer / Joute de Pont** *(contre humains/corsaires/esprits conscients)* : bascule vers une résolution par joute verbale en plein affrontement !

### 5.5 Refonte Visuelle, Animations & VFX de Combat
- **Animations fluides** : remplacement des 6 poses statiques par des **planches animées multi-frames / rigs 2.5D découpés** (respiration idle, course d'approche, élan d'arme, frappe multi-temps, incantation runique, parade avec étincelles, esquive avec rémanence, recul d'impact, mort/dissolution).
- **VFX dédiés par pouvoir et par domaine** : système d'effets composables (traînées d'encre courbes, jaillissements d'obélisques de granit, vagues d'écume, arcs électriques, cercles runiques au sol, fumées spectrales, particules directionnelles).
- **Caméra BD cinématique** : travellings latéraux d'approche, zooms dynamiques sur les coups ultimes et contre-attaques, *hitstop* calibré (45–90 ms), **impact frames BD** noir/encre/or avec traits de vitesse, et indicateurs de télégraphe ultra-lisibles (couleurs + formes + signaux sonores distincts).

---

## 6. Leveling (1→30+), Arbres de Talents, Équipement & Économie

### 6.1 Courbe de Niveau & Attributs
- **Niveaux 1 à 30** (jusqu'à 35 en Endgame/NG+), courbe XP lissée sur 10–20h avec paliers ressentis à chaque niveau.
- **5 Attributs principaux** :
  - **Vigueur** (PV max, résistance aux afflictions physiques, récupération en auberge)
  - **Trempe** (dégâts physiques/Granit, puissance de Brisure, solidité de garde)
  - **Vivacité** (dégâts critiques, vitesse de récupération, tolérance esquive/navigation)
  - **Arcane** (puissance des sorts Écume/Tempête/Foyer/Voile, efficacité des reliques)
  - **Verve** (puissance en Joutes Verbales, négociation des prix, bonus de Panache, détection des points faibles)
- À chaque niveau : **+2 points d'attributs** libres + **+1 point de Talent** (respec disponible en auberge contre une somme d'écus modeste).

### 6.2 Arbres de Talents (3 Branches par Classe)
Chaque classe dispose d'un **arbre visuel à 3 branches** (environ 18–21 nœuds par classe : nouvelles compétences actives, améliorations de postures, synergies élémentaires et passifs majeurs de palier 10/20/30) :
- Ex. *Garde-Menhir* : **Bastion** (Parade/Bouclier/Contre) · **Tellurique** (Granit/AoE/Brisure) · **Ogham** (Runes/Postures/Anti-Voile).
- Ex. *Passeur d'Écume* : **Lame-Marée** (Combos Écume/Crit) · **Suroît** (Tempête/Vitesse/Esquive) · **Capitaine** (Bonus navals/Harpon/Cale/Écus).
- Ex. *Barde-Tisseur* : **Cantique** (Foyer/Soins/Soutien) · **Gwerz Maudit** (Voile/Tempête/Débuffs) · **Langue d'Or** (Verve/Joutes/PA tactiques).
- Ex. *Ombrier du Yeun* : **Faucille** (Marques/Exécution) · **Tourbière** (Froid/Poison/Contrôle) · **Passeur d'Âmes** (Risque-récompense Voile/Secrets).

### 6.3 Économie Complète, Auberges, Équipement & Artisanat
- **Double Monnaie claire** :
  - **Écus de Bretagne** *(monnaie courante)* : gagnés via quêtes, side missions de joutes, contrats de guilde, vente de pêche/trésors d'épaves, butin humain. Dépensés en **auberges** (nuitée, restauration complète, changement d'heure/marée, respec), **repas bretons**, **boutiques d'équipement**, **réparations et achats de navires**.
  - **Essence d'Ys** *(ressource mystique rare)* : gagnée via anomalies du Voile, sanctuaires, boss et dragages abyssaux. Utilisée pour la **forge runique**, les **enchantements d'armes/armures** et l'éveil des **reliques**.
- **Équipement complet du Héros** :
  - **Arme principale** (modèles variés par classe + forge +1→+5 + gravure d'une rune élémentaire)
  - **Armure / Manteau** (défense, résistances élémentaires, effets passifs)
  - **2 emplacements d'Accessoires / Reliques** (les 9 reliques existantes étendues à ~25+ reliques et talismans trouvables)
  - **Équipement du Navire** (Coque, Voilure, Fanal, Armement de proue, Outillage de pêche/dragage)
- **Artisanat en 3 métiers utiles** :
  - **Cuisine bretonne d'auberge** (galettes, kig ha farz, cotriade, cidres millésimés → buffs durables avant expédition ou donjon).
  - **Alchimie & Herboristerie** (potions, baumes, huiles de lanterne, bombes élémentaires à partir de la récolte régionale).
  - **Forge & Enchantement Runique** (amélioration d'armes/armures + sertissage de runes de Domaine).

---

## 7. Refonte des Joutes Verbales ("Verbe & Gouaille") & IA Gemini

### 7.1 Triple Intégration dans la Boucle RPG
Les joutes verbales ne sont plus un mini-jeu isolé :
1. **Pilier transversal** : négocier les prix d'auberge/forge/bateau, arracher des indices sur les boss/faiblesses ou des passages secrets, rallier des PNJ, infléchir la réputation de faction.
2. **Résolution alternative de conflits** : face aux adversaires doués de raison (contrebandiers, gardes, corsaires, notables corrompus, certains esprits conscients d'Ys), le joueur peut **éviter le bain de sang ou affaiblir l'ennemi** par un duel verbal (avant ou pendant la rencontre).
3. **Générateur de Side Missions rentables** : vaincre ou impressionner certains personnages en taverne/port débloque des **quêtes annexes dédiées** (livraisons louches, paris de pêche, récupération d'épaves, enquêtes de village) récompensées en **Écus, équipements rares et cartes de répartie**.

### 7.2 Mécanique Tactique Lisible (*Griftlands × Monkey Island*)
Fini le triangle factice de l'UI actuelle ! Le nouveau moteur de joute repose sur des règles transparentes, vérifiées par tests unitaires :
- **Vrai Triangle de Postures Rhétoriques** (visible sur chaque carte et sur l'intention annoncée du PNJ) :
  - **Gouaille** *(ironie, trait d'esprit)* **bat** **Faste / Orgueil** *(dégonfle la prétention)*
  - **Sang-Froid** *(logique sèche, calme, fait précis)* **bat** **Gouaille** *(laisse la blague tomber à plat)*
  - **Faste / Intimidation** *(aplomb, menace, posture)* **bat** **Sang-Froid** *(écrase la retenue sous les acclamations de la foule)*
- **5 Angles Thématiques** conservés (`orgueil`, `mer`, `superstition`, `radinerie`, `courage`) : toucher un angle sensible du PNJ apporte un bonus clair (`+1` impact).
- **Points Faibles d'Enquête** : découverts en lisant les **Stèles**, en fouillant le monde, en écoutant les rumeurs ou dans le **Codex** → jouer une carte qui exploite un Point Faible connu déclenche un **Coup Critique Verbal (`TOUCHÉ !`)** qui brise la garde sociale du PNJ.
- **Deck de Réparties Évolutif** : le joueur constitue sa main active (ex. 8–12 cartes choisies parmi ses cartes débloquées via quêtes, victoires, niveau de **Verve** et classe). Plus aucune des 51+ cartes n'est orpheline : chaque carte a une source d'obtention réelle et documentée.
- **Jauge de Face + Ambiance de la Foule + Panache** : duel dynamique en 3 à 5 échanges selon le rang de l'adversaire (simple marin vs boss social/notable), avec jauge de **Panache** qui se remplit sur les bons contres pour lancer une **Réplique Finale** dévastatrice.

### 7.3 Orchestration Gemini (Worker Cloudflare)
- **Activé par défaut via le proxy Cloudflare Worker** (`workers/roast-proxy`), avec :
  - **Cache intelligent** (clé basée sur le contexte/cycle/étape de quête pour éviter tout appel redondant),
  - **Quota & timeout maîtrisés** (`<= 6.5 s`, aucune attente bloquante sur l'UI),
  - **Bascule offline 100 % transparente** en cas de perte réseau ou de quota dépassé (l'équilibrage et la jouabilité restent strictement identiques).
- **Périmètre étendu** : en plus de générer des répliques contextuelles et des cartes improvisées de joute, le Worker alimente les **rumeurs dynamiques de taverne** et les **réactions des PNJ** aux quêtes accomplies, à la réputation de factions, à la météo et aux exploits en mer — toujours sous contrat JSON strict et sanitisé (le LLM ne mute jamais l'état RPG).

---

## 8. Qualité de Vie, Systèmes RPG & Endgame

- **Journal de Quêtes structuré** : séparation claire *Quête Principale / Quêtes de Classe / Factions / Side Missions & Contrats*, objectifs étape par étape, suivi actif sur le HUD.
- **Mini-carte, Compas diégétique & Portulan** : repères de quêtes, marées, phares découverts et **Voyage Rapide** débloqué de port en port et de phare en phare.
- **Bestiaire, Herbier & Codex du Lore illustrés** : remplis au fil des combats, récoltes et stèles ; affichent explicitement les **affinités/faiblesses de combat** des monstres rencontrés et les **points faibles sociaux** découverts sur les PNJ.
- **Donjons & Énigmes** : grottes marines, catacombes, sanctuaires et ruines explorables en HD-2D avec énigmes de menhirs/runes, leviers, gestion de la lanterne/marée et mini-boss.
- **Endgame & Rejouabilité** :
  - **Contrats de Guilde** renouvelés et **Chasses aux Boss Légendaires d'Iroise** (ex. *Le Léviathan des Tas de Pois*, *L'Ankou du Youdig*, *La Morgane d'Ouessant*).
  - **Tournoi des Grandes Gueules** (championnat de joutes verbales à paliers avec trophées et titres).
  - **Gouffre Abyssal d'Ys** (donjon optionnel haute difficulté).
  - **New Game+** (conservation des cosmétiques/Codex/niveau ou mode *Annwn+* avec nouveaux patterns de boss).
