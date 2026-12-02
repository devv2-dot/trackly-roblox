# Trackly — Analyse, architecture et plan (v1.0 — 2 déc. 2026)

> **v1.1 (2 déc. 2026)** : TikTok Radar retiré, Roblox et Steam séparés partout, niches Roblox classées par nom, analyse de jeu + brief IA, collecte exécutée dans Supabase.

> Document de référence. Pour lancer le projet : voir `LANCER.md`.

**Prix retenus** : Pro 12 €/mois · Max 29 €/mois · Studio 99 €/mois (10 membres) + 8 €/membre supplémentaire. Limites appliquées côté serveur : voir `apps/web/src/lib/plans.ts`.

---

## 1. Analyse des références (Wieldr, pages non connectées)

| Élément observé | Ce qui marche | Ce que Trackly fait différemment |
|---|---|---|
| **Hero** « See which Steam games take off first » + mini-radar dans une fausse fenêtre navigateur | Promesse en une phrase, preuve visuelle immédiate (3 jeux + sparkline + multiplicateur ×6.7) | Même logique « preuve immédiate », mais avec **un vrai widget alimenté par la base** (pas une image figée) et une identité propre (accent ambre/cyan au lieu du vert, typo différente) |
| **Bandeau de compteurs** (34 667 Steam, 9 904 Roblox, 569 rising…) + note « Tracked means indexed » | Chiffres crédibles car **définis** en petit texte | On garde l'idée **et la définition** de chaque compteur, avec la date de dernière collecte. Aucun compteur sans requête SQL derrière |
| **Ticker « TAKING OFF »** | Donne une impression de vivant | Optionnel. Risque d'« animation inutile » selon ton brief → version statique défilable plutôt qu'un carrousel automatique |
| **Cartes « Signals of the week »** (plateforme, date, valeur clé, sparkline, 2 actions) | Format carte très lisible : 1 chiffre géant + 1 ligne d'explication + 1 graphe | Réutilisé pour Dashboard et Explorer. Actions = « Ajouter au Workspace » / « Ouvrir la fiche » (pas de bouton gadget) |
| **Page signal** : « breakout not confirmed yet (3 hourly readings) », « point-to-point (less reliable) », « market −5 % » | **C'est le meilleur point de Wieldr** : honnêteté sur la fiabilité, nb de mesures, croissance relative au marché | On en fait une règle système : chaque statut affiche *nb de snapshots*, *heures d'historique réel*, *croissance vs marché*. Déjà prévu dans `game_signals.data_points` / `history_hours` |
| **Bloc « Find your own angle » / Copy angle brief** (prompt pour Claude/Cursor) | Bon pont vers l'IA sans chatbot intégré | Remplacé par le **connecteur MCP** (plus puissant) + un bouton « Copier le résumé » sur les fiches |
| **Pricing** : Free $0 / Pro $19 ; Team $49 et Studio $99 en liste d'attente ; tableau de limites par ligne | Comparatif ligne à ligne très clair, mentions paiement/remboursement | Même structure de tableau. Voir §8 sur ton positionnement prix |
| Style général | Fond quasi noir, cartes à bordure 1 px, texte blanc/gris, un seul accent, aucun néon | Conforme à ton brief, on garde cette sobriété |

**À ne pas reprendre** : logo à trait vert, slogan, formulations, couleur d'accent verte, « Signals of the week » mot pour mot, ticker.

---

## 2. Vérification des sources de données (le point critique)

Légende : ✅ accessible et fiable · ⚠️ accessible mais non officiel / non garanti · ❌ non accessible légalement

### Roblox
| Métrique | Source | Statut | Remarques |
|---|---|---|---|
| Joueurs actuels, visites, favoris, date création, dernière MAJ, créateur, genre | `GET games.roblox.com/v1/games?universeIds=…` (lot d'IDs) | ⚠️ | API web « legacy » (celle qu'utilise roblox.com), lisible sans connexion mais **non contractuelle** : peut changer sans préavis. Limites par IP, à lire dans les en-têtes `x-ratelimit-*` |
| Likes / dislikes | `GET games.roblox.com/v1/games/votes?universeIds=…` | ⚠️ | Bugs ponctuels de valeurs nulles signalés sur le forum dev → stocker NULL, jamais 0 |
| placeId → universeId | `multiget-place-details` / `apis.roblox.com/universes/v1/places/{id}/universe` | ⚠️ | |
| Miniatures | `thumbnails.roblox.com` | ⚠️ | |
| **Découverte de nouveaux jeux** | Endpoints « explore/sorts » de la page Discover | ⚠️⚠️ | **Le point le plus fragile.** Non documentés. Alternative robuste : graines (liste de départ) + recommandations par jeu + recherche par mots-clés + ajout manuel par les utilisateurs |
| Joueurs répartis sur plusieurs places d'un univers | — | à vérifier | Un ancien signalement indiquait que `playing` ne comptait que la place racine ; à tester sur des jeux multi-places avant d'en faire une métrique |
| Revenus, rétention, DAU | Creator Analytics | ❌ | Uniquement pour le propriétaire du jeu. Ne jamais l'afficher pour des tiers |

**Conditions d'utilisation** : pas d'interdiction explicite trouvée pour la lecture d'API publiques, mais aucune autorisation non plus. Règles internes : débit modéré, User-Agent identifiable, cache, aucun compte Roblox utilisé, aucune donnée personnelle de joueurs. **À faire relire juridiquement avant la mise en vente.**

### Steam
| Métrique | Source | Statut |
|---|---|---|
| Joueurs actuels | `ISteamUserStats/GetNumberOfCurrentPlayers` (Web API officielle, sans clé) | ✅ |
| Avis (totaux, positifs, rythme) | `IUserReviewsService/GetAppReviews` — remplace `store.steampowered.com/appreviews`, coupé le 22 oct. 2026 | ✅ (sans clé = débit partagé réduit, erreurs 429) |
| Nom, date de sortie, genres, tags, prix, image | `store.steampowered.com/api/appdetails` | ⚠️ non documenté, limité (~200 req / 5 min rapportés) → cache 24 h |
| Liste des apps | `IStoreService/GetAppList` (clé Web API) | ✅ à confirmer |
| Ventes / revenus | — | ❌ Uniquement des **estimations** (ex. méthode Boxleiter). Si un jour affichées : étiquette « Estimation » obligatoire |
| Pic de joueurs | Calculé par Trackly à partir de ses propres snapshots | ✅ (« pic observé par Trackly », pas pic historique) |

### TikTok — la limite la plus importante
- **Research API** : réservée aux chercheurs académiques **à but non lucratif**. Trackly n'y a pas droit.
- **Display / Login Kit** : ne donne accès qu'aux vidéos du compte connecté.
- **oEmbed / Embed Player** : permet d'**afficher** une vidéo publique à partir de son URL (pas de recherche, pas de comptage fiable des vues).
- Aucune API commerciale officielle pour chercher des vidéos par sujet.

**Conséquence pour TikTok Radar** : on ne peut pas affirmer « vues TikTok » à grande échelle par nos propres moyens. Alternatives réalistes :
1. **V1 : curation** : les URLs de vidéos sont ajoutées (admin + utilisateurs Max), liées à un jeu, affichées via l'Embed officiel. La page indique clairement « N vidéos suivies, ajoutées manuellement ».
2. **V2 : fournisseur tiers sous licence** (si un fournisseur dont les CGU autorisent l'usage commercial est retenu). Coût et légalité à valider.
3. La partie « TikTok vs joueurs Roblox » reste pertinente : on compare les dates de publication des vidéos avec **nos** snapshots Roblox.

Le scraping de TikTok n'est **pas** proposé (CGU + risque juridique).

---

## 3. Architecture technique

```
                    ┌──────────────────────────────┐
  Navigateur ─────► │  Next.js 15 (App Router, TS) │  Vercel
                    │  - pages privées (SSR)        │
                    │  - Route Handlers / Actions   │──► Stripe (webhooks signés)
                    │  - middleware auth            │──► Resend (e-mails)
                    └──────────────┬───────────────┘
                                   │ supabase-js (JWT utilisateur → RLS)
                    ┌──────────────▼───────────────┐
                    │  Supabase                     │
                    │  Postgres + RLS + Auth        │◄── service_role (serveur uniquement)
                    └──────▲──────────────▲────────┘
                           │              │
        ┌──────────────────┴───┐   ┌──────┴────────────────────┐
        │ Collecteurs Python    │   │ Serveur MCP (TypeScript)  │
        │ - roblox_games  /15min│   │ Streamable HTTP + OAuth   │
        │ - steam_players /1h   │   │ outils en lecture seule   │
        │ - steam_reviews /6h   │   │ quotas par utilisateur    │
        │ - signals / niches    │   └───────────────────────────┘
        │ - alerts → e-mails    │        ▲
        └───────────────────────┘        │ Claude (web/desktop/mobile) de chaque utilisateur
          worker sur Railway/Fly.io (cron)
```

**Choix et justifications**
- **Next.js + Supabase** : conformes à ton brief, adaptés au SaaS. Les permissions sont appliquées **dans la base (RLS)**, donc même un bug d'interface ne fuit pas de données.
- **Collecteurs Python dans un worker séparé** (pas Vercel) : les tâches longues et planifiées n'ont pas leur place sur des fonctions serverless.
- **Serveur MCP séparé** : déployé indépendamment, il parle à Postgres avec un rôle dédié en lecture seule sur les vues de marché, plus les vérifications de plan.
- **Stripe** plutôt que Whop : le prix est en euros, il gère la TVA européenne (Stripe Tax), et on a déjà le modèle `subscriptions`.
- **Resend** pour les e-mails transactionnels (Supabase Auth peut aussi l'utiliser en SMTP).
- **Recharts** pour les graphiques, **lucide-react** pour les icônes (toutes celles de ta sidebar existent).

**Arborescence du dépôt (monorepo)**
```
trackly/
├─ apps/web/            Next.js (UI + routes serveur)
├─ apps/mcp/            serveur MCP
├─ collectors/          Python (collecte, signaux, alertes)
├─ packages/shared/     types TS générés depuis la base, règles de verdict partagées
├─ supabase/migrations/ schéma SQL versionné
├─ supabase/tests/      tests d'intrusion SQL
└─ docs/
```

---

## 4. Sécurité (« sans faille » : ce que ça veut dire concrètement)

Aucun système n'est garanti sans faille. L'objectif est la **défense en profondeur** : chaque couche suppose que la précédente peut céder.

**Base de données (fait et testé, voir `supabase/tests/01_security_tests.sql` : 45/45 OK)**
- RLS activée **et forcée** sur 100 % des tables ; rôle `anon` sans aucun accès.
- Données de marché en lecture seule pour les abonnés actifs ; écriture réservée aux collecteurs.
- Abonnements, quotas, journal d'activité, verdicts Idea Checker : **impossibles à modifier depuis le client**.
- Workspace perso strictement invisible pour les membres d'un studio.
- Rôles Studio protégés : pas d'auto-promotion ; un admin ne touche pas aux owners/admins ; le dernier owner ne peut pas partir ; limite de sièges appliquée par la base.
- `created_by` forcé à l'utilisateur réel (anti-usurpation), aucune ligne déplaçable entre workspaces.
- Tokens MCP et invitations stockés **hachés** (SHA-256), le token clair n'est montré qu'une fois.
- Fonctions sensibles dans un schéma `private` non exposé, `search_path` vide.

**Application**
- La clé `service_role` n'existe que côté serveur (variables d'environnement, jamais `NEXT_PUBLIC_`).
- Session via cookies `httpOnly`, `Secure`, `SameSite=Lax` (@supabase/ssr) ; `getUser()` côté serveur (jamais confiance au JWT non vérifié).
- Validation de toutes les entrées avec **Zod**, côté serveur.
- En-têtes : CSP stricte (nonce), HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- Webhooks Stripe : vérification de signature + idempotence.
- Limitation de débit : connexion, inscription, mot de passe oublié, Idea Checker, MCP (Upstash Redis ou table `usage_counters`).
- Contenu riche des notes : rendu via éditeur structuré (TipTap JSON), jamais de HTML brut injecté ; liens externes en `rel="noopener noreferrer"`.
- Images utilisateurs : bucket Supabase Storage privé, URLs signées, types/taille contrôlés.
- Auth : vérification e-mail obligatoire, mots de passe compromis refusés (option Supabase), 2FA TOTP proposée.
- Dépendances : Dependabot + `npm audit` en CI ; secrets scannés.
- Logs : aucune donnée sensible (tokens, e-mails complets) dans les journaux.

**Avant lancement** : audit externe ou pentest léger recommandé, et relecture juridique (CGU des sources, RGPD : registre, mentions, suppression de compte).

---

## 5. Claude MCP

**Ce qui est vérifié** : Claude accepte les connecteurs personnalisés « remote MCP » en Streamable HTTP, avec ou sans OAuth, sur claude.ai, Desktop et mobile (ajout depuis le web uniquement). Le serveur doit être public et Claude s'y connecte depuis l'infrastructure d'Anthropic. Les connecteurs personnalisés sont disponibles sur tous les plans Claude (le plan gratuit est limité à un connecteur).

**Flux retenu (le plus simple pour l'utilisateur)** :
1. Settings › Claude MCP → bouton **« Connect Claude »** → Trackly affiche l'URL `https://mcp.trackly.app/mcp` + les 4 étapes (Paramètres › Connecteurs › Ajouter un connecteur personnalisé › coller l'URL).
2. Claude lance l'**OAuth 2.1** (avec enregistrement dynamique de client) → page de consentement Trackly (« Claude pourra lire : marché, tes jeux suivis ») → token lié à **cet** utilisateur.
3. Repli pour Claude Code et les clients sans OAuth : **token personnel** `trk_…` généré dans Settings (table `mcp_tokens`, haché, révocable, 90 jours).

**Outils (lecture seule, réponses avec `source`, `last_updated`, `history_hours`)** :
`search_games`, `search_niches`, `get_niche_stats`, `get_game_stats`, `compare_games` (max 5), `get_growth_history` (refuse de dépasser l'historique réel), `find_new_trends`, `get_opportunities`, `steam_to_roblox`.

**Garde-fous** : MCP réservé à Max/Studio (vérifié à chaque appel), quotas par minute et par jour, aucun accès au Workspace par défaut (scope optionnel `read:workspace` plus tard), journal des appels, déconnexion = révocation immédiate.

À tester avant de promettre : le flux OAuth sur claude.ai web (plusieurs bugs ouverts côté connecteurs personnalisés en 2026), Desktop, mobile et Claude Code.

---

## 6. Algorithmes (transparents)

**Statut d'un jeu** (calculé seulement si ≥ 6 snapshots sur ≥ 12 h, sinon « Données insuffisantes ») :
- Croissance relative = croissance du jeu − croissance médiane de sa plateforme (corrige l'effet heure/week-end).
- Facteur âge : bonus si `source_created_at` < 60 jours ; aucun bonus si > 1 an.
- Facteur taille : un jeu à 200 k joueurs stable n'est **pas** une opportunité (score plafonné).
- **Breakout** : croissance relative 24 h ≥ +50 % ET 3 j ≥ +100 % ET ≥ 500 joueurs.
- **Rising** : croissance relative 3 j ≥ +25 % sur ≥ 3 mesures consécutives en hausse.
- **Watching** : signal faible ou historique court.
Seuils stockés en config, affichés dans une page « Méthodologie ».

**Verdict de marché (niche / Idea Checker)** — calculé sur les jeux de la niche avec ≥ 50 joueurs :
- **OPEN** : < 3 concurrents actifs.
- **FORMING** : 3–10 concurrents, ≥ 1 jeu créé il y a < 60 j dans le top 5, joueurs totaux en hausse.
- **HEATING** : croissance 7 j de la niche ≥ +20 % ET ≥ 3 nouveaux jeux en 30 j.
- **DOMINATED** : part du n°1 ≥ 60 %.
- **CROWDED** : > 30 concurrents actifs et HHI bas (marché fragmenté).
- **ESTABLISHED** : stable (±10 %), leaders âgés > 1 an.
Le `rule_trace` enregistre les règles déclenchées → affiché tel quel sous le verdict.

**Idea Checker** : mots-clés + synonymes (« steal a car » → steal, car, heist, thief) + **similarité sémantique** via embeddings (pgvector) sur nom + description, pour trouver les jeux aux mécaniques proches même sans nom similaire. Le score de proximité est affiché.

---

## 7. Faisabilité par page

| Page | Immédiat (données réelles) | Nécessite du temps / recherche |
|---|---|---|
| Dashboard | Compteurs, derniers jeux, activité, alertes | Tendances fiables : il faut ~7 j de collecte |
| Explorer | Liste des jeux + snapshots | Niches : taxonomie initiale à créer (≈30 niches) + classification ; statuts après historique suffisant |
| Idea Checker | Recherche mots-clés | Embeddings (pgvector) |
| TikTok Radar | Curation + embed officiel | Données à grande échelle : fournisseur tiers ou rien |
| Cross-Platform | Joueurs/avis Steam | Correspondance de concepts Steam ↔ Roblox (embeddings) |
| Game Tracker | Fiche, graphes 24 h/7 j/13 j/30 j (selon historique réel) | Creator / Update Tracker : `source_updated_at` disponible, la détection de MAJ est donc faisable |
| Workspace / Studio | Tout (pas de dépendance externe) | — |
| Alertes | In-app + e-mail | — |
| MCP | Token perso | OAuth complet |

---

## 8. Points à valider

1. **Prix** : Wieldr vend son unique plan Pro à 19 $/mois. Trackly Pro à 6,99 € est très bas (marge faible avec les coûts de collecte) ; Max à 39,99 € coûte deux fois plus que l'offre complète du concurrent, MCP inclus. Pistes : Pro ~12 €, Max ~29 €, Studio ~99 € pour 10 sièges + ~8 €/siège supplémentaire.
2. **Plan gratuit** ? Wieldr en a un (vitrine + acquisition). Proposition : pas de plan gratuit, mais des pages publiques (« jeu à surveiller cette semaine ») alimentées par de vraies données.
3. **TikTok Radar en V1 = curation** : OK ?
4. **Nom de domaine** et **compte Supabase** (je ne crée rien sur tes comptes sans toi).
5. **Où mettre le code** : dossier sur ton PC (via l'app Claude Desktop) ou dépôt GitHub.

---

## 9. Plan de développement

Tout est codé (v1). Points restant à faire après tes premiers tests :
- OAuth 2.1 complet pour le serveur MCP (aujourd'hui : token personnel révocable, dans l'URL ou en en-tête).
- Recherche sémantique (pgvector) pour l'Idea Checker. Aujourd'hui : mots-clés, synonymes et niches.
- Éditeur de notes WYSIWYG. Aujourd'hui : Markdown avec aperçu, liens et images en https.
- 2FA TOTP, relecture juridique des CGU des sources, pentest externe avant la mise en vente.


| Phase | Contenu | Critère de fin |
|---|---|---|
| **0 — Fondation** ✅ | Schéma SQL + RLS + tests d'intrusion | 45/45 tests OK |
| **1 — Socle** ✅ codé | Monorepo, design system (tokens, composants), sidebar complète (repliable, mobile, badges), auth complète (inscription, vérif e-mail, reset, profil), en-têtes de sécurité | Navigation sur toutes les pages (états vides honnêtes), auth testée |
| **2 — Première collecte réelle** ✅ codé | Collecteur Roblox (graines + lots de 100) et Steam (joueurs + avis), `collector_runs`, monitoring | Snapshots horaires réels en base pendant 48 h |
| **3 — Dashboard + Game Tracker** ✅ codé | Compteurs réels, fiche jeu, graphes sur l'historique disponible, suivis | Chiffres vérifiés à la main vs Roblox/Steam |
| **4 — Abonnements** ✅ codé | Stripe Checkout + portail, webhooks, page Pricing | Paiement test → accès débloqué par la base |
| **5 — Explorer + signaux** ✅ codé | Niches, statuts, page Méthodologie | Après ≥ 7 j de données |
| **6 — Workspace + Studio** ✅ codé | Notes riches, dossiers, tags, invitations e-mail, tâches, rôles | Tests de permissions UI + SQL |
| **7 — Idea Checker + Cross-Platform** ✅ codé | pgvector, verdicts | |
| **8 — Alertes + MCP** ✅ codé | Moteur d'alertes, e-mails, serveur MCP, docs de connexion | Connexion testée depuis claude.ai |
| **9 — TikTok Radar** ✅ codé | Curation + embed | |
