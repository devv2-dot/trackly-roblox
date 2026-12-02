# Lancer Trackly (guide pas à pas)

Compte environ 20 minutes la première fois. Tu as besoin de :
- **Node.js 22** (https://nodejs.org, version LTS)
- **Python 3.11 ou plus** (https://python.org, coche « Add to PATH » sous Windows)
- Un compte **Supabase** gratuit (https://supabase.com)

Les commandes sont données pour **Windows (PowerShell)** et pour macOS/Linux quand elles diffèrent.

---

## 1. Créer la base de données (Supabase)

1. Sur supabase.com → **New project**. Région : *West EU (Paris)*. Note bien le **mot de passe de la base**.
2. Menu **SQL Editor** → **New query**. Copie-colle **dans l'ordre** le contenu de ces 3 fichiers, puis clique **Run** à chaque fois :
   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_analytics.sql`
   - `supabase/migrations/0003_updates_quotas.sql`

   Chaque exécution doit afficher « Success ».
3. Menu **Authentication → URL Configuration** :
   - *Site URL* : `http://localhost:3000`
   - *Redirect URLs* : ajoute `http://localhost:3000/auth/callback`
4. Menu **Authentication → Providers → Email** : laisse **Confirm email** activé. Dans **Authentication → Policies / Passwords** (selon l'interface), mets la longueur minimale à **10** et active la protection contre les mots de passe compromis si ton offre la propose.
5. Récupère tes clés :
   - **Project Settings → API Keys** : la clé *publishable* (`sb_publishable_…`) et la clé *secret* (`sb_secret_…`). Si ton projet affiche les anciennes clés, prends `anon` et `service_role`.
   - **Project URL** : `https://xxxx.supabase.co`
   - Bouton **Connect** (en haut) → **Session pooler** → copie l'URI `postgresql://…` et remplace `[YOUR-PASSWORD]` par le mot de passe de l'étape 1.

> ⚠️ La clé *secret* et l'URI de la base donnent un accès total. Ne les mets jamais dans un fichier qui commence par `NEXT_PUBLIC_`, ne les envoie à personne, ne les publie pas sur GitHub.

---

## 2. Lancer le site

```powershell
cd apps/web
copy .env.example .env.local        # macOS/Linux : cp .env.example .env.local
```

Ouvre `apps/web/.env.local` et remplis au minimum :
```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Puis :
```powershell
npm install
npm run dev
```

Ouvre **http://localhost:3000** → **Créer un compte** → clique sur le lien reçu par e-mail.

> Le service e-mail intégré de Supabase n'envoie qu'à quelques adresses par heure, et seulement à celles des membres de ton projet Supabase. Ton adresse marche donc pour tester. Pour de vrais utilisateurs, configure un SMTP (Resend par exemple) dans **Authentication → Emails → SMTP Settings**.

---

## 3. Activer un abonnement de test

Sans abonnement, les pages de données sont verrouillées. C'est voulu : la base vérifie les droits elle-même. Pour tester sans payer :

1. Ouvre `supabase/dev/activer_un_plan.sql`.
2. Remplace `ton@email.com` par ton adresse.
3. Copie-colle le script dans le **SQL Editor** de Supabase, puis **Run**.

Recharge Trackly : le badge **MAX** apparaît en bas de la barre latérale.
Pour tester le **Studio**, décommente le bloc 2 du même fichier (et supprime d'abord l'abonnement Max avec la dernière ligne du fichier).

---

## 4. Lancer la collecte de données (Roblox + Steam)

> **Sur ton projet actuel, c'est déjà fait** : la collecte tourne directement dans Supabase toutes les 30 minutes (fonction `collect` + tâche planifiée `trackly-collect`). Le collecteur Python ci-dessous est seulement une alternative, par exemple pour héberger la collecte ailleurs.

Dans un **deuxième terminal** :

```powershell
cd collectors
py -m venv .venv                     # macOS/Linux : python3 -m venv .venv
.venv\Scripts\activate               # macOS/Linux : source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env               # macOS/Linux : cp .env.example .env
```

Dans `collectors/.env`, mets ton URI à la ligne `DATABASE_URL=` (étape 1.5), puis :

```powershell
python run.py          # une collecte (2 à 10 minutes la première fois)
python run.py --loop   # collecte en continu toutes les 30 min (laisse ce terminal ouvert)
```

**Ce qu'il faut savoir :**
- Après la 1re collecte : les jeux, joueurs actuels, visites et fiches apparaissent.
- Après **~12 h** (6 relevés ou plus) : les premiers statuts Breakout / Rising / Watching.
- Après **24 h / 3 j / 7 j** : les colonnes de croissance correspondantes se remplissent.

Avant ces délais, Trackly affiche « — ». C'est normal : rien n'est inventé.

---

## 5. Connecter Claude (MCP), optionnel

Dans un **troisième terminal** :
```powershell
cd apps/mcp
copy .env.example .env               # mets la même DATABASE_URL que les collecteurs
npm install
npm run dev                          # → http://localhost:8787/mcp
```
Puis dans Trackly : **Settings → Claude MCP → Connect Claude**. Copie les instructions affichées.

- **Claude Code** (sur ton PC) : la commande `claude mcp add …` fonctionne directement avec `localhost`.
- **Claude (web, desktop, mobile)** : Claude se connecte depuis Internet, donc `localhost` ne marche pas. Il faut que le serveur MCP soit en ligne (voir §8), puis renseigner son adresse publique dans `NEXT_PUBLIC_MCP_URL` (fichier `apps/web/.env.local`).

---

## 6. Paiements Stripe, optionnel pour tester

1. Sur dashboard.stripe.com, en **mode test**, crée 3 produits à prix récurrent mensuel : Pro 12 €, Max 29 €, Studio 99 €. Pour les sièges Studio en plus, crée aussi un produit à 8 €.
2. Copie les identifiants `price_…` dans `apps/web/.env.local` (`STRIPE_PRICE_PRO`, etc.), ainsi que `STRIPE_SECRET_KEY` (`sk_test_…`).
3. Webhook en local avec la Stripe CLI :
   `stripe listen --forward-to localhost:3000/api/stripe/webhook`
   Copie le `whsec_…` affiché dans `STRIPE_WEBHOOK_SECRET`.
4. Active le **Customer portal** dans Stripe (Settings → Billing → Customer portal).
5. Carte de test : `4242 4242 4242 4242`, n'importe quelle date future, n'importe quel CVC.

---

## 7. E-mails (invitations Studio et alertes), optionnel

Crée un compte sur resend.com, vérifie ton domaine, puis renseigne `RESEND_API_KEY` et `EMAIL_FROM` :
- dans `apps/web/.env.local` pour les invitations ;
- dans `collectors/.env` pour les alertes.

Sans Resend, le lien d'invitation s'affiche à l'écran pour que tu le transmettes toi-même.

---

## 8. Mettre en ligne

Suis le guide complet : **`DEPLOYER_VERCEL.md`** (Vercel, e-mails à ton nom, réglages de sécurité).

### Résumé

| Partie | Hébergement conseillé |
|---|---|
| `apps/web` | Vercel (importer le dossier, ajouter les variables d'environnement) |
| `collectors` | Railway / Fly.io / un petit VPS avec `python run.py --loop`, ou un cron toutes les 30 min |
| `apps/mcp` | Railway / Fly.io (`npm run build && npm start`), derrière HTTPS |

En ligne, remplace `localhost:3000` par ton domaine dans `NEXT_PUBLIC_SITE_URL` et dans **Supabase → Authentication → URL Configuration**.

---

## Problèmes fréquents

| Symptôme | Solution |
|---|---|
| Page « Trackly n'est pas encore configuré » | `.env.local` absent ou mal nommé, ou `npm run dev` pas relancé après modification |
| « Lien invalide ou expiré » après l'e-mail | Vérifie la *Redirect URL* (§1.3) et ouvre le lien dans le même navigateur |
| Pages verrouillées alors que tu es connecté | Abonnement de test non activé (§3), ou e-mail différent dans le script SQL |
| Collecteur : `DATABASE_URL manquante` | Fichier `collectors/.env` absent, ou terminal pas dans le dossier `collectors` |
| Collecteur : erreur de connexion | Utilise l'URI **Session pooler** (port 5432) et vérifie le mot de passe |
| Tout affiche « — » | Normal pendant les premières heures : il faut de l'historique (§4) |

## Vérifier la sécurité de la base (pour développeurs)
Avec un PostgreSQL local : `PGHOST=… PGUSER=postgres ./supabase/tests/run.sh` lance les tests d'intrusion (45) et de calcul (14).
