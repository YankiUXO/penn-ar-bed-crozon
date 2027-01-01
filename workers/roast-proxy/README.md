# Penn-ar-Bed — Proxy Cloudflare Worker pour Roast IA

Proxy léger (zéro dépendance npm) qui garde `GEMINI_API_KEY` côté serveur pour les builds statiques (GitHub Pages, itch.io).  
Lightweight zero-dependency Cloudflare Worker proxy that keeps `GEMINI_API_KEY` server-side for static builds (GitHub Pages, itch.io).

## Routes

- `GET /health` — Vérification de disponibilité (`ok`, `model`, `configured`, `rateLimit`).
- `POST /api/roast-batch` — Génère un lot `{ items: Record<string, BanterBatchItem> }` via Gemini (`x-goog-api-key`, timeout `8000 ms`, corps `<= 12 Ko`, validation JSON stricte).

## Déploiement / Deployment

Depuis `workers/roast-proxy/` (avec `npx wrangler` ou `npm i -g wrangler`) :

```bash
# 1. Connexion au compte Cloudflare / Login
npx wrangler login

# 2. Enregistrer la clé Gemini en secret (jamais dans wrangler.toml !)
#    Store your Gemini key as a secret (never commit it)
npx wrangler secret put GEMINI_API_KEY

# 3. Déployer le Worker / Deploy
npx wrangler deploy
```

Wrangler affiche l'URL publique (ex. `https://penn-ar-bed-roast-proxy.<compte>.workers.dev`).

## Connexion dans le jeu / Connecting in-game

1. Ouvrir **Paramètres → Roast IA**.
2. Choisir le fournisseur **Proxy (Cloudflare Worker)**.
3. Coller l'URL du Worker (la racine `https://...workers.dev` ou l'endpoint complet `https://...workers.dev/api/roast-batch` sont tous deux acceptés).
4. Cliquer sur **Tester la connexion** : aucune clé API n'est stockée côté client.

## Test local / Local smoke test

```bash
# Créer un fichier .dev.vars (non versionné) avec :
# GEMINI_API_KEY=votre_cle_ici
npx wrangler dev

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
- **Plafond de requête & validation** : corps JSON limité à `12 Ko` (mesure du flux réel), timeout amont `8000 ms`, nettoyage des balises de contrôle (`[SUCCÈS_SANG_FROID]`, XML) et validation stricte des champs `RoastAngle` / `weakSpotTag` / longueurs.
- **Rate limiter en mémoire** : par défaut `20 requêtes / heure / IP` via une `Map` par isolate Cloudflare. Pour une persistance stricte et globale entre tous les PoP / redémarrages à froid, remplacez ce stockage en mémoire par **Cloudflare KV**, un **Durable Object**, ou une **règle Cloudflare Rate Limiting**.
