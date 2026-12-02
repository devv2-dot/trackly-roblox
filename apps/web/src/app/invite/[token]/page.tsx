import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { sha256 } from "@/lib/crypto";
import { Logo } from "@/components/ui/Logo";
import { Button, ButtonLink } from "@/components/ui";

export const metadata = { title: "Invitation" };

async function accept(token: string) {
  if (!/^inv_[A-Za-z0-9_-]{30,60}$/.test(token)) return { error: "Lien d'invitation invalide." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_hash: sha256(token) });
  if (error) return { error: "Impossible de rejoindre le Studio pour le moment." };
  const r = String(data);
  if (r === "OK") return { ok: true };
  if (r === "EXPIRED") return { error: "Cette invitation a expiré. Demande un nouveau lien." };
  if (r.startsWith("WRONG_EMAIL:")) return { error: `Cette invitation est destinée à ${r.slice(12)}. Connecte-toi avec cette adresse.` };
  if (r === "ALREADY_IN_STUDIO") return { error: "Tu fais déjà partie d'un Studio. Quitte-le avant d'en rejoindre un autre." };
  if (r === "SEAT_LIMIT") return { error: "Le Studio n'a plus de siège disponible." };
  return { error: "Cette invitation n'est plus valable." };
}

async function acceptAction(form: FormData) {
  "use server";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const token = String(form.get("token") ?? "");
  const res = await accept(token);
  if ("ok" in res) redirect("/studio");
  redirect(`/invite/${encodeURIComponent(token)}?error=${encodeURIComponent(res.error)}`);
}

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  // Confirmation explicite (POST) : un simple clic sur un lien ne fait rejoindre aucun Studio.
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4">
      <Link href="/" className="mb-8"><Logo /></Link>
      <div className="max-w-sm rounded-xl border border-line bg-card p-6 text-center">
        {error ? <p className="text-sm text-down">{error.slice(0, 200)}</p> : <p className="text-sm">Tu as été invité à rejoindre un Studio sur Trackly avec l&apos;adresse <b>{user.email}</b>.</p>}
        <form action={acceptAction} className="mt-4"><input type="hidden" name="token" value={token} /><Button variant="accent" className="w-full">Accepter l&apos;invitation</Button></form>
        <ButtonLink href="/dashboard" className="mt-2 w-full">Retour à Trackly</ButtonLink>
      </div>
    </div>
  );
}
