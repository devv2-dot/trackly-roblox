import Link from "next/link";
import { Users, CheckCircle2, Circle, Clock, MessageSquare, Trash2 } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Badge, Button, ButtonLink, Card, CardHeader, Empty, PageHeader, cn } from "@/components/ui";
import { Tabs } from "@/components/Tabs";
import { InviteForm } from "@/components/InviteForm";
import { addComment, changeRole, createTask, deleteTask, removeMember, renameStudio, revokeInvite, updateTask } from "./actions";
import { ago, date } from "@/lib/format";

export const metadata = { title: "Studio" };

const ROLE_LABEL = { owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer" } as const;
const PRIO = { urgent: { l: "Urgente", t: "down" }, high: { l: "Haute", t: "warn" }, medium: { l: "Moyenne", t: "accent" }, low: { l: "Basse", t: "default" } } as const;

export default async function Studio({ searchParams }: { searchParams: Promise<{ tab?: string; task?: string }> }) {
  const sp = await searchParams;
  const { supabase: db, studioWorkspace, user, plan } = await requireSession();

  if (!studioWorkspace) {
    return (<>
      <PageHeader title="Studio" description="La version collaborative de Trackly." />
      <Card><Empty icon={<Users className="size-6" />} title="Tu ne fais partie d'aucun Studio"
        action={<ButtonLink href="/settings/billing?plan=studio" variant="accent">{plan === "studio" ? "Gérer l'abonnement" : "Passer à Studio — 99 €/mois"}</ButtonLink>}>
        L&apos;offre Studio inclut toutes les fonctionnalités Max pour 10 membres, un workspace partagé, des rôles, des tâches et l&apos;historique d&apos;activité. Si quelqu&apos;un t&apos;invite, ouvre simplement le lien reçu par e-mail.
      </Empty></Card>
    </>);
  }

  const studioId = studioWorkspace.studio_id;
  const tab = ["members", "activity", "settings"].includes(sp.tab ?? "") ? sp.tab! : "tasks";
  const [{ data: studio }, { data: members }, { data: me }] = await Promise.all([
    db.from("studios").select("id, name, owner_id, seats_included, seats_extra, created_at").eq("id", studioId).single(),
    db.from("studio_members").select("user_id, role, joined_at").eq("studio_id", studioId).order("joined_at"),
    db.from("studio_members").select("role").eq("studio_id", studioId).eq("user_id", user.id).single(),
  ]);
  const { data: profiles } = await db.from("profiles").select("id, display_name").in("id", (members ?? []).map((m) => m.user_id));
  const nameOf = (id: string | null) => (id ? profiles?.find((p) => p.id === id)?.display_name ?? "Membre" : "—");
  const role = me?.role as keyof typeof ROLE_LABEL;
  const canManage = role === "owner" || role === "admin";
  const canWrite = role !== "viewer";

  return (
    <>
      <PageHeader title={studio?.name ?? "Studio"} description={`${members?.length ?? 0} / ${(studio?.seats_included ?? 0) + (studio?.seats_extra ?? 0)} sièges · ton rôle : ${ROLE_LABEL[role]}`}
        actions={<ButtonLink href="/workspace?ws=studio">Notes partagées</ButtonLink>} />
      <Tabs active={tab} tabs={[
        { key: "tasks", label: "Tâches", href: "/studio" }, { key: "members", label: "Membres", href: "/studio?tab=members" },
        { key: "activity", label: "Activité", href: "/studio?tab=activity" }, ...(canManage ? [{ key: "settings", label: "Paramètres", href: "/studio?tab=settings" }] : []),
      ]} />

      {tab === "tasks" && <TasksTab db={db} wsId={studioWorkspace.id} members={(members ?? []).map((m) => ({ id: m.user_id, name: nameOf(m.user_id) }))} canWrite={canWrite} openTask={sp.task} nameOf={nameOf} />}

      {tab === "members" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
          <Card>
            <CardHeader title="Membres" />
            <ul>{(members ?? []).map((m) => (
              <li key={m.user_id} className="flex flex-wrap items-center gap-3 border-b border-line/60 px-4 py-3 last:border-0">
                <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent-2">{nameOf(m.user_id).slice(0, 1).toUpperCase()}</span>
                <div className="flex-1"><div className="text-sm">{nameOf(m.user_id)}{m.user_id === user.id && <span className="text-faint"> (toi)</span>}</div><div className="text-xs text-faint">depuis {date(m.joined_at)}</div></div>
                {canManage && m.user_id !== user.id && !(role === "admin" && (m.role === "owner" || m.role === "admin")) ? (
                  <form action={changeRole} className="flex gap-1"><input type="hidden" name="user_id" value={m.user_id} />
                    <select name="role" defaultValue={m.role} className="rounded-md border border-line bg-panel px-2 py-1 text-xs">
                      {(role === "owner" ? ["owner", "admin", "editor", "viewer"] : ["editor", "viewer"]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r as keyof typeof ROLE_LABEL]}</option>)}
                    </select><button className="rounded-md border border-line px-2 text-xs hover:bg-card-2">OK</button></form>
                ) : <Badge>{ROLE_LABEL[m.role as keyof typeof ROLE_LABEL]}</Badge>}
                {((canManage && m.user_id !== user.id && !(role === "admin" && (m.role === "owner" || m.role === "admin"))) || (m.user_id === user.id && role !== "owner")) && (
                  <form action={removeMember}><input type="hidden" name="user_id" value={m.user_id} /><button className="rounded-md p-1.5 text-faint hover:bg-down/10 hover:text-down" title={m.user_id === user.id ? "Quitter le Studio" : "Retirer"}><Trash2 className="size-3.5" /></button></form>
                )}
              </li>
            ))}</ul>
          </Card>
          {canManage && <Invitations db={db} studioId={studioId} canInviteAdmin={role === "owner"} />}
        </div>
      )}

      {tab === "activity" && <Activity db={db} wsId={studioWorkspace.id} nameOf={nameOf} />}

      {tab === "settings" && canManage && (
        <Card className="max-w-lg p-5">
          <form action={renameStudio} className="space-y-3">
            <label className="label">Nom du Studio</label><input name="name" defaultValue={studio?.name} maxLength={60} className="input" />
            <Button variant="accent">Renommer</Button>
          </form>
          <p className="mt-6 text-sm text-muted">Sièges : {studio?.seats_included} inclus + {studio?.seats_extra} supplémentaires. Pour en ajouter : <Link href="/settings/billing" className="underline">Abonnement</Link>.</p>
        </Card>
      )}
    </>
  );
}

type DB = Awaited<ReturnType<typeof requireSession>>["supabase"];

async function Invitations({ db, studioId, canInviteAdmin }: { db: DB; studioId: string; canInviteAdmin: boolean }) {
  const { data } = await db.from("studio_invitations").select("id, email, role, expires_at, created_at").eq("studio_id", studioId)
    .is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
  return (
    <Card className="h-fit">
      <CardHeader title="Inviter par e-mail" sub="La personne devra se connecter avec cette adresse pour accepter." />
      <InviteForm canInviteAdmin={canInviteAdmin} />
      {(data ?? []).length > 0 && (
        <ul className="border-t border-line">{(data ?? []).map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-2 text-sm last:border-0">
            <div className="min-w-0"><div className="truncate">{i.email}</div><div className="text-xs text-faint">{i.role} · expire {date(i.expires_at)}</div></div>
            <form action={revokeInvite}><input type="hidden" name="id" value={i.id} /><button className="text-xs text-muted hover:text-down">Annuler</button></form>
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

async function Activity({ db, wsId, nameOf }: { db: DB; wsId: string; nameOf: (id: string | null) => string }) {
  const { data } = await db.from("activity_log").select("id, actor_id, action, entity_type, created_at").eq("workspace_id", wsId).order("created_at", { ascending: false }).limit(100);
  const verb = { insert: "a créé", update: "a modifié", delete: "a supprimé" } as Record<string, string>;
  return (
    <Card>
      {(data ?? []).length === 0 ? <Empty title="Aucune activité" /> : (
        <ul>{(data ?? []).map((a) => (
          <li key={a.id} className="flex justify-between gap-3 border-b border-line/60 px-4 py-2.5 text-sm last:border-0">
            <span><span className="font-medium">{nameOf(a.actor_id)}</span> <span className="text-muted">{verb[a.action] ?? a.action} {a.entity_type === "notes" ? "une note" : "une tâche"}</span></span>
            <span className="shrink-0 text-xs text-faint">{ago(a.created_at)}</span>
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

async function TasksTab({ db, wsId, members, canWrite, openTask, nameOf }: { db: DB; wsId: string; members: { id: string; name: string }[]; canWrite: boolean; openTask?: string; nameOf: (id: string | null) => string }) {
  const { data: tasks } = await db.from("tasks").select("id, title, description, status, priority, assignee_id, due_date, created_by, created_at, task_comments(count)").eq("workspace_id", wsId).order("created_at", { ascending: false });
  const cols = [{ k: "todo", l: "To Do", i: Circle }, { k: "in_progress", l: "In Progress", i: Clock }, { k: "done", l: "Done", i: CheckCircle2 }] as const;
  const open = openTask ? tasks?.find((t) => t.id === openTask) : null;
  const { data: comments } = open ? await db.from("task_comments").select("id, author_id, body, created_at").eq("task_id", open.id).order("created_at") : { data: null };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {canWrite && (
        <Card className="p-4">
          <form action={createTask} className="grid gap-2 sm:grid-cols-[1fr_140px_160px_150px_auto]">
            <input name="title" required maxLength={200} placeholder="Nouvelle tâche…" className="input" />
            <select name="priority" defaultValue="medium" className="input">{Object.entries(PRIO).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}</select>
            <select name="assignee_id" className="input"><option value="">Non assignée</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            <input name="due_date" type="date" className="input" />
            <Button variant="accent">Ajouter</Button>
          </form>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {cols.map(({ k, l, i: I }) => {
          const list = (tasks ?? []).filter((t) => t.status === k);
          return (
            <div key={k}>
              <div className="mb-2 flex items-center gap-2 px-1 text-sm font-medium"><I className="size-4 text-muted" />{l}<span className="text-xs text-faint">{list.length}</span></div>
              <div className="space-y-2">
                {list.length === 0 && <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-faint">Vide</div>}
                {list.map((t) => (
                  <Card key={t.id} className={cn("p-3", openTask === t.id && "border-accent/50")}>
                    <Link href={`/studio?task=${t.id}`} className="block text-sm font-medium hover:underline">{t.title}</Link>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Badge tone={PRIO[t.priority as keyof typeof PRIO].t}>{PRIO[t.priority as keyof typeof PRIO].l}</Badge>
                      <span>{nameOf(t.assignee_id)}</span>
                      {t.due_date && <span className={t.due_date < today && t.status !== "done" ? "text-down" : ""}>· {date(t.due_date)}</span>}
                      {(t.task_comments as unknown as { count: number }[])[0]?.count > 0 && <span className="flex items-center gap-1">· <MessageSquare className="size-3" />{(t.task_comments as unknown as { count: number }[])[0].count}</span>}
                    </div>
                    {canWrite && (
                      <div className="mt-2 flex gap-1">
                        {cols.filter((c) => c.k !== k).map((c) => (
                          <form key={c.k} action={updateTask}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value={c.k} />
                            <button className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted hover:text-fg">→ {c.l}</button></form>
                        ))}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {open && (
        <Card>
          <CardHeader title={open.title} sub={`Créée par ${nameOf(open.created_by)} ${ago(open.created_at)}`} action={canWrite && (
            <form action={deleteTask}><input type="hidden" name="id" value={open.id} /><Button variant="danger" className="px-2 py-1 text-xs"><Trash2 className="size-3.5" />Supprimer</Button></form>)} />
          <div className="grid gap-6 p-4 lg:grid-cols-[1fr_260px]">
            <div>
              {open.description && <p className="mb-4 whitespace-pre-wrap text-sm text-muted">{open.description}</p>}
              <div className="mb-2 text-xs font-medium text-muted">Commentaires</div>
              <ul className="space-y-3">{(comments ?? []).map((c) => (
                <li key={c.id} className="text-sm"><span className="font-medium">{nameOf(c.author_id)}</span> <span className="text-xs text-faint">{ago(c.created_at)}</span><p className="mt-0.5 whitespace-pre-wrap text-muted">{c.body}</p></li>
              ))}</ul>
              <form action={addComment} className="mt-3 flex gap-2"><input type="hidden" name="task_id" value={open.id} />
                <input name="body" required maxLength={5000} placeholder="Écrire un commentaire…" className="input" /><Button>Envoyer</Button></form>
            </div>
            {canWrite && (
              <form action={updateTask} className="space-y-2"><input type="hidden" name="id" value={open.id} />
                <label className="label">Priorité</label><select name="priority" defaultValue={open.priority} className="input">{Object.entries(PRIO).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}</select>
                <label className="label">Assignée à</label><select name="assignee_id" defaultValue={open.assignee_id ?? ""} className="input"><option value="">Personne</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                <label className="label">Échéance</label><input name="due_date" type="date" defaultValue={open.due_date ?? ""} className="input" />
                <Button variant="accent" className="w-full">Mettre à jour</Button>
              </form>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
