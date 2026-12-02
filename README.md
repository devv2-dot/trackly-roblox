# Trackly — Radar for Game Makers

Plateforme d'intelligence de marché Roblox & Steam.

| Dossier | Rôle |
|---|---|
| `apps/web` | Site Next.js (interface, auth, paiements, API serveur) |
| `apps/mcp` | Serveur MCP pour connecter Claude aux données Trackly |
| `collectors` | Collecteurs Python (Roblox, Steam) + calculs + e-mails d'alerte |
| `supabase/migrations` | Schéma de base de données + sécurité (RLS) |
| `supabase/tests` | Tests d'intrusion et de calcul (SQL) |
| `docs/ARCHITECTURE.md` | Architecture, sources de données, limites |

**Pour lancer le site en local : `LANCER.md`.  Pour le mettre en ligne : `DEPLOYER_VERCEL.md`.**

| `supabase/functions/collect` | Collecte Roblox + Steam exécutée dans Supabase toutes les 30 min, + e-mails d'alerte |
| `supabase/templates` | E-mails de connexion à ton nom (à coller dans Supabase) |
