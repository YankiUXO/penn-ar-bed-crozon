# Penn-ar-Bed — Proxy Cloudflare Worker pour Roast IA

Proxy léger (zéro dépendance npm) qui garde `GEMINI_API_KEY` côté serveur pour les builds statiques (GitHub Pages, itch.io).  
Lightweight zero-dependency Cloudflare Worker proxy that keeps `GEMINI_API_KEY` server-side for static builds (GitHub Pages, itch.io).

## Routes

- `GET /health` — Vérification de disponibilité (`ok`, `model`, `configured`, `rateLimit`).
- `POST /api/roast-batch` — Génère un lot `{ items: Record<string, BanterBatchItem> }` jusqu'à **12 PNJ** (dont les **11 PNJ jouables** : `yann`, `katell`, `gwenole`, `erwan`, `soazig`, `loic`, `rozenn`, `corentin`, `gwenola`, `malo`, `nolwenn`) via Gemini (`x-goog-api-key`, timeout `8000 ms`, corps `<= 16 Ko` / `16 384` octets pour laisser une marge confortable en UTF-8 accentué + 60 titres de cartes, `maxOutputTokens <= 3200`, validation JSON stricte).
  - Un lot réaliste de 11 PNJ avec 45 titres de cartes pèse ~`4,6 Ko` (~`6,6 Ko` avec 60 titres longs accentués, ~`11,5 Ko` au pire cas multi-octets). Le plafond a été relevé de `12 Ko` à `16 Ko` afin d'éviter tout `413` sur des profils français accentués longs.

## Scripts (`workers/roast-proxy/package.json`)

Ce dossier n'a **aucune dépendance npm** (le `package.json` racine reste intact). Depuis `workers/roast-proxy/` :

- `npm run check` — Vérification TypeScript stricte (`tsc --noEmit --strict ... src/index.ts`).
- `npm run dev` — Lancer le Worker localement via `npx wrangler dev`.
- `npm run deploy:dry-run` — Valider le bundle Cloudflare sans déployer (`npx wrangler deploy --dry-run`).
- `npm run secret:gemini` — Enregistrer `GEMINI_API_KEY` en secret Cloudflare (`npx wrangler secret put GEMINI_API_KEY`).
- `npm run deploy` — Déployer le Worker (`npx wrangler deploy`).

## Déploiement / Deployment

Depuis `workers/roast-proxy/` (avec `npx wrangler` ou `npm i -g wrangler`) :

### Option A — Interactif (local) / Interactive

```bash
# 1. Vérification TypeScript & dry-run / Type-check & dry-run
npm run check
npm run deploy:dry-run

# 2. Connexion au compte Cloudflare / Login
npx wrangler login

# 3. Enregistrer la clé Gemini en secret (jamais dans wrangler.toml !)
#    Store your Gemini key as a secret (never commit it)
npm run secret:gemini

# 4. Déployer le Worker / Deploy
npm run deploy
```

### Option B — CI / Jeton API (`CLOUDFLARE_API_TOKEN`)

```bash
export CLOUDFLARE_API_TOKEN="<token-avec-permission-Workers-Scripts-Edit>"
export CLOUDFLARE_ACCOUNT_ID="<compte-id-si-multi-comptes>" # optionnel / optional

npm run check
npm run deploy:dry-run

# Injection non-interactive du secret / Non-interactive secret upload
printf '%s' "$GEMINI_API_KEY" | npx wrangler secret put GEMINI_API_KEY

npm run deploy
```

Wrangler affiche l'URL publique (ex. `https://penn-ar-bed-roast-proxy.<compte>.workers.dev`).

## Connexion dans le jeu / Connecting in-game

1. **(Optionnel au build / Optional build-time default)** : définir `VITE_ROAST_PROXY_URL` lors du build statique (ex. `VITE_ROAST_PROXY_URL=https://penn-ar-bed-roast-proxy.<compte>.workers.dev npm run build`). Le jeu démarre toujours en mode **`offline`** par défaut (aucune requête externe), mais le champ Proxy est pré-rempli pour une activation en 1 clic.
2. Ouvrir **Paramètres → Roast IA**.
3. Choisir le fournisseur **Proxy (Cloudflare Worker)**.
4. Vérifier ou coller l'URL du Worker (la racine `https://...workers.dev` ou l'endpoint complet `https://...workers.dev/api/roast-batch` sont tous deux acceptés).
5. Cliquer sur **Tester la connexion** : aucune clé API n'est stockée côté client.

## Test local / Local smoke test

```bash
# Créer un fichier .dev.vars (non versionné) avec :
# GEMINI_API_KEY=votre_cle_ici
npm run dev

curl http://127.0.0.1:8787/health
curl -X POST http://127.0.0.1:8787/api/roast-batch \
  -H "Content-Type: application/json" \
  -d '{
    "summary": {
      "expeditionCycle": 1,
      "classId": "garde-menhir",
      "shipwrecked": false,
      "bossDefeated": false,
      "maxVeilTier": "crachin",
      "unbankedEssenceSaved": 12,
      "unbankedEssenceLost": 0
    },
    "collectedCardTitles": [],
    "npcs": [{
      "id": "yann",
      "name": "Yann le Veilleur",
      "role": "Pilote",
      "voice": "Vieux loup de mer bourru",
      "angles": ["mer", "orgueil"],
      "weakSpots": ["tanguy_peur_large"],
      "roastWins": 0,
      "roastLosses": 0,
      "mood": "gruff"
    }]
  }'
```

## Sécurité & Limite de débit / Security & Rate limiting

- **Clé API** : transmise uniquement via l'en-tête HTTP `x-goog-api-key` côté serveur (jamais en paramètre d'URL, jamais renvoyée au client).
- **CORS strict** : défini dans `ALLOWED_ORIGINS` (`wrangler.toml`) :
  `https://yankiuxo.github.io`, `https://*.itch.io`, `https://*.hwcdn.net`, `http://localhost:5173`, `http://localhost:4173`.
  Adaptez cette liste (et redéployez) si vous hébergez le jeu sur un domaine personnalisé.
- **Plafond de requête & validation** : corps JSON limité à `16 Ko` (`16 384` octets, mesure du flux réel — couvre les 11 PNJ dont `malo` et `nolwenn` + 60 titres de cartes avec marge UTF-8), timeout amont `8000 ms`, `maxOutputTokens` plafonné à `3200`, nettoyage des balises de contrôle (`[SUCCÈS_SANG_FROID]`, XML) et validation stricte des champs `RoastAngle` / `weakSpotTag` / longueurs.
- **Rate limiter en mémoire** : par défaut `20 requêtes / heure / IP` via une `Map` par isolate Cloudflare. Pour une persistance stricte et globale entre tous les PoP / redémarrages à froid, remplacez ce stockage en mémoire par **Cloudflare KV**, un **Durable Object**, ou une **règle Cloudflare Rate Limiting**.
