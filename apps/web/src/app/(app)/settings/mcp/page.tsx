import { ShieldCheck } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Badge, ButtonLink, Card, CardHeader, Empty, Note } from "@/components/ui";
import { McpConnect } from "@/components/SettingsForms";
import { revokeMcpToken } from "../actions";
import { hasPlan } from "@/lib/plans";
import { ago, date } from "@/lib/format";

export const metadata = { title: "Claude MCP" };

const TOOLS = [
  ["search_games", "Rechercher des jeux selon des critères"], ["search_niches", "Rechercher des niches et leurs statistiques"],
  ["get_niche_stats", "Détails d'une niche"], ["get_game_stats", "Statistiques d'un jeu"], ["compare_games", "Comparer jusqu'à 5 jeux"],
  ["get_growth_history", "Historique réellement collecté d'un jeu"], ["find_new_trends", "Jeux émergents détectés"],
  ["get_opportunities", "Opportunités (niches ouvertes / en formation)"], ["steam_to_roblox", "Concepts Steam sans équivalent Roblox"],
];

export default async function McpPage() {
  const { supabase: db, plan } = await requireSession();
  const mcpUrl = process.env.NEXT_PUBLIC_MCP_URL ?? "http://localhost:8787/mcp";
  const { data: tokens } = await db.from("mcp_tokens").select("id, label, token_prefix, scopes, created_at, last_used_at, expires_at, revoked_at").order("created_at", { ascending: false });
  const activeTokens = (tokens ?? []).filter((t) => !t.revoked_at && new Date(t.expires_at) > new Date());
  const lastUse = activeTokens.map((t) => t.last_used_at).filter(Boolean).sort().at(-1);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Connecter Claude à Trackly" sub="Utilise ton propre abonnement Claude : Trackly ne fournit que l'accès sécurisé à ses données, via le protocole MCP."
          action={<Badge tone={activeTokens.length ? "up" : "default"}>{activeTokens.length ? "Connecté" : "Non connecté"}</Badge>} />
        <div className="space-y-4 p-4">
          <p className="text-sm text-muted">Une fois connecté, demande par exemple à Claude : « Trouve-moi les niches Roblox qui commencent à monter » ou « Compare ces trois jeux et dis-moi lequel a la meilleure croissance ». Claude répond à partir des données renvoyées par Trackly, et indique quand une donnée est indisponible.</p>
          {!hasPlan(plan, "max") ? <Empty title="Inclus dans Max et Studio" action={<ButtonLink href="/settings/billing" variant="accent">Voir les offres</ButtonLink>} /> : <McpConnect mcpUrl={mcpUrl} />}
          {lastUse && <p className="text-xs text-faint">Dernière utilisation par Claude : {ago(lastUse)}</p>}
        </div>
      </Card>

      <Card>
        <CardHeader title="Connexions" />
        {(tokens ?? []).length === 0 ? <Empty title="Aucune connexion" /> : (
          <ul>{(tokens ?? []).map((t) => {
            const expired = new Date(t.expires_at) < new Date();
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-3 text-sm last:border-0">
                <div className="flex-1"><div>{t.label} <code className="text-xs text-faint">{t.token_prefix}…</code></div>
                  <div className="text-xs text-faint">créée le {date(t.created_at)} · expire le {date(t.expires_at)} · utilisée {ago(t.last_used_at)}</div></div>
                {t.revoked_at ? <Badge>Révoquée</Badge> : expired ? <Badge tone="warn">Expirée</Badge> : (
                  <form action={revokeMcpToken}><input type="hidden" name="id" value={t.id} /><button className="rounded-md border border-down/40 px-2.5 py-1 text-xs text-down hover:bg-down/10">Disconnect</button></form>
                )}
              </li>
            );
          })}</ul>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Permissions accordées" icon={<ShieldCheck className="size-4 text-up" />} />
          <ul className="space-y-1.5 p-4 text-sm text-muted">
            <li>• Lecture seule des données de marché (jeux, niches, signaux, historique).</li>
            <li>• Aucun accès à ton Workspace, à tes notes ni à ton Studio.</li>
            <li>• Aucun accès aux données des autres utilisateurs.</li>
            <li>• 60 requêtes / minute et 2 000 / jour par connexion.</li>
            <li>• Expiration automatique après 90 jours, révocable à tout moment.</li>
          </ul>
        </Card>
        <Card>
          <CardHeader title="Outils disponibles" />
          <ul className="space-y-1.5 p-4 text-sm">{TOOLS.map(([n, d]) => <li key={n}><code className="text-accent-2">{n}</code> <span className="text-muted">— {d}</span></li>)}</ul>
        </Card>
      </div>
      <Note>Compatibilité : connecteurs personnalisés « remote MCP » de Claude (web, desktop ; utilisables ensuite sur mobile) et Claude Code. Chaque membre d&apos;un Studio crée sa propre connexion. Le token est stocké uniquement sous forme hachée : en cas de perte, révoque-le et crée-en un nouveau.</Note>
    </div>
  );
}
