# Mettre Trackly en ligne (Vercel) — sécurisé

Durée : environ 30 minutes. Il te faut un **nom de domaine** (ex. `trackly.gg`) pour envoyer les e-mails à ton nom.

La base de données et la collecte tournent déjà chez Supabase : il ne reste qu'à publier le site.

---

## 1. Mettre le code sur GitHub (dépôt PRIVÉ)

1. Crée un dépôt **privé** sur github.com (ex. `trackly`).
2. Envoie-y le dossier du projet. Le fichier `.gitignore` empêche déjà l'envoi des fichiers `.env`, `.env.local` et `node_modules`.
3. Vérifie sur GitHub qu'aucun fichier `.env.local` n'apparaît. Ce fichier ne contient que des clés publiques, mais garde la bonne habitude.

## 2. Créer le projet Vercel

1. vercel.com → **Add New → Project** → importe ton dépôt.
2. **Root Directory** : `apps/web`. Framework : Next.js (détecté tout seul).
3. **Environment Variables** :

| Nom | Valeur |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xyayuvuuofgqojkozysu.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_L1REtiEwBX4shpS0KgpQ1A_nvzVpInz` |
| `NEXT_PUBLIC_SITE_URL` | `https://ton-domaine.com` (sans `/` à la fin) |
| `RESEND_API_KEY` | ta clé Resend (étape 4), pour les invitations Studio |
| `EMAIL_FROM` | `Trackly <noreply@ton-domaine.com>` |

Ne mets **pas** `SUPABASE_SECRET_KEY` tant que tu n'actives pas Stripe : le site n'en a pas besoin. Moins il y a de secrets, moins il y a de risques.

4. **Deploy**. Ensuite, **Settings → Domains** : ajoute ton domaine et suis les instructions DNS.

## 3. Régler Supabase pour la production

Dans supabase.com → projet **trackly** :

1. **Authentication → URL Configuration**
   - *Site URL* : `https://ton-domaine.com`
   - *Redirect URLs* : `https://ton-domaine.com/auth/callback` et `https://ton-domaine.com/auth/confirm`. Garde les URL `localhost` seulement si tu développes encore en local.
2. **Authentication → Sign In / Providers → Email**
   - *Confirm email* : **activé**
   - *Secure email change* : **activé**
   - *Minimum password length* : **10**
   - *Leaked password protection* : **activé** (si ton offre Supabase le propose)
3. **Authentication → Rate Limits** : garde les valeurs par défaut.

## 4. E-mails envoyés à TON nom (et non par Supabase)

### 4a. Créer l'expéditeur (Resend)
1. Crée un compte sur resend.com → **Domains → Add Domain** → ton domaine.
2. Ajoute les enregistrements DNS indiqués (SPF, DKIM) chez ton registrar, puis attends le statut **Verified**.
3. **API Keys → Create API Key** (permission *Sending access*). Garde-la de côté.

### 4b. E-mails de connexion (inscription, mot de passe oublié)
Supabase → **Authentication → Emails → SMTP Settings** → *Enable Custom SMTP* :

| Champ | Valeur |
|---|---|
| Sender email | `noreply@ton-domaine.com` |
| Sender name | `Trackly` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | ta clé API Resend |

Puis **Authentication → Emails → Templates**. Pour chaque modèle, colle le contenu du fichier correspondant du dossier `supabase/templates/` :

| Modèle Supabase | Fichier | Sujet conseillé |
|---|---|---|
| Confirm signup | `confirmation.html` | Confirme ton compte Trackly |
| Reset password | `recovery.html` | Réinitialise ton mot de passe Trackly |
| Change email address | `email_change.html` | Confirme ta nouvelle adresse |
| Magic link | `magic_link.html` | Ton lien de connexion Trackly |

Ces modèles utilisent le lien `/auth/confirm?token_hash=…`, qui fonctionne même si l'e-mail est ouvert sur un autre appareil ou un autre navigateur.

### 4c. E-mails d'alerte (envoyés par la collecte)
Supabase → **Edge Functions → collect → Secrets** (ou **Project Settings → Edge Functions → Secrets**), ajoute :
- `RESEND_API_KEY` = ta clé Resend
- `EMAIL_FROM` = `Trackly <noreply@ton-domaine.com>`
- `SITE_URL` = `https://ton-domaine.com`

Tant que ces trois secrets manquent, les alertes restent visibles dans Trackly mais aucun e-mail n'est envoyé.

## 5. Vérifier après la mise en ligne

- [ ] `https://ton-domaine.com` s'ouvre, avec le cadenas HTTPS.
- [ ] Inscription → l'e-mail arrive **depuis ton domaine**, et le lien active bien le compte.
- [ ] « Mot de passe oublié » → l'e-mail arrive et le lien mène à « Nouveau mot de passe ».
- [ ] Sans connexion, `/dashboard` redirige vers `/login`.
- [ ] securityheaders.com sur ton domaine : note A attendue (CSP, HSTS, X-Frame-Options, etc. sont déjà configurés).
- [ ] Supabase → **Advisors → Security** : seuls des avertissements « attendus » restent (voir ci-dessous).

## Ce qui protège déjà le site

- **Droits vérifiés par la base de données (RLS)** sur 100 % des tables. Même un bug dans le site ne peut pas exposer les données d'un autre utilisateur. 45 tests d'intrusion sont fournis (`supabase/tests`).
- **Aucune clé secrète sur Vercel** (hors Stripe). Les actions sensibles passent par des fonctions de la base qui vérifient l'identité, l'abonnement, le rôle et les quotas.
- **Abonnements, rôles, verdicts et quotas** ne peuvent pas être modifiés depuis le navigateur.
- **Tokens d'invitation et de connexion Claude** stockés uniquement sous forme hachée.
- **En-têtes de sécurité** : CSP stricte, HSTS, blocage de l'intégration dans une iframe, pas d'en-tête `X-Powered-By`.
- **Protection contre les redirections ouvertes** sur les liens de connexion. Le Markdown des notes est affiché sans HTML brut.
- **Collecte protégée** par un jeton aléatoire stocké chiffré (Supabase Vault).

### Avertissements Supabase « attendus »
- *RLS Enabled No Policy* sur `collector_runs` et `usage_counters` : tables volontairement réservées au serveur.
- *Signed-In Users Can Execute SECURITY DEFINER Function* : ce sont les fonctions sécurisées de Trackly. Chacune vérifie elle-même l'utilisateur, son offre et ses droits (testé).
- *Public Can Execute… `landing_stats`* : compteurs publics de la page d'accueil (nombres agrégés uniquement).
- *Extension in Public (pg_net)* : emplacement standard de cette extension Supabase.

### Limites honnêtes
Aucun site n'est « sans faille » à 100 %. Avant d'encaisser de vrais paiements, fais relire le projet par une seconde personne (ou un audit), et relis les conditions d'utilisation de Roblox et de Steam.
