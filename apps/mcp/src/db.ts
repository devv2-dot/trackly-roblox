import pg from "pg";
import { createHash } from "node:crypto";

// numeric et bigint renvoyés en nombres JSON (et non en chaînes)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL manquante (voir apps/mcp/.env.example)");
export const pool = new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000, ssl: url.includes("supabase") ? { rejectUnauthorized: false } : undefined });

/** Exécute une requête dans une transaction EN LECTURE SEULE (défense en profondeur). */
export async function ro<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query("begin read only");
    await c.query("set local statement_timeout = '8s'");
    const r = await c.query(sql, params);
    await c.query("commit");
    return r.rows as T[];
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export type AuthCtx = { userId: string; tokenId: string; plan: string };

/** Vérifie un token MCP (haché), son expiration, la révocation et l'abonnement. */
export async function authenticate(token: string | null): Promise<AuthCtx | null> {
  if (!token || !/^trk_[A-Za-z0-9_-]{30,60}$/.test(token)) return null;
  const hash = createHash("sha256").update(token).digest("hex");
  const { rows } = await pool.query(
    `select t.id, t.user_id, private.active_plan(t.user_id) plan from public.mcp_tokens t
      where t.token_hash = $1 and t.revoked_at is null and t.expires_at > now()`, [hash]);
  const row = rows[0];
  if (!row || !["max", "studio"].includes(row.plan)) return null;
  return { userId: row.user_id, tokenId: row.id, plan: row.plan };
}

/** Quotas par utilisateur : 60 / minute et 2000 / jour. */
export async function allow(ctx: AuthCtx) {
  const { rows } = await pool.query(
    `select private.consume_quota($1, 'mcp_min', interval '1 minute', 60) m, private.consume_quota($1, 'mcp_day', interval '1 day', 2000) d`, [ctx.userId]);
  pool.query("update public.mcp_tokens set last_used_at = now() where id = $1 and (last_used_at is null or last_used_at < now() - interval '1 minute')", [ctx.tokenId]).catch(() => {});
  return rows[0]?.m && rows[0]?.d;
}
