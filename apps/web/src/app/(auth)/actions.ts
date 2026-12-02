"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { safeNext, type ActionState } from "@/lib/safe";

const email = z.string().trim().toLowerCase().email("Adresse e-mail invalide").max(254);
const password = z.string().min(10, "10 caractères minimum").max(128)
  .regex(/[a-zA-Z]/, "Au moins une lettre").regex(/[0-9]/, "Au moins un chiffre");

function frError(msg: string) {
  if (/invalid login credentials/i.test(msg)) return "E-mail ou mot de passe incorrect.";
  if (/email not confirmed/i.test(msg)) return "Confirme d'abord ton adresse e-mail (lien reçu par e-mail).";
  if (/already registered/i.test(msg)) return "Un compte existe déjà avec cette adresse.";
  if (/rate limit|too many/i.test(msg)) return "Trop de tentatives. Réessaie dans quelques minutes.";
  if (/pwned|compromised|weak/i.test(msg)) return "Ce mot de passe est trop faible ou a fuité ailleurs. Choisis-en un autre.";
  return "Une erreur est survenue. Réessaie.";
}

export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.object({ email, password: z.string().min(1).max(128) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Renseigne ton e-mail et ton mot de passe." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: frError(error.message) };
  redirect(safeNext(form.get("next")));
}

export async function signup(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.object({
    display_name: z.string().trim().min(1, "Indique un nom").max(60),
    email, password,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { emailRedirectTo: `${siteUrl}/auth/callback`, data: { display_name: parsed.data.display_name } },
  });
  if (error) return { error: frError(error.message) };
  return { ok: "Compte créé. Clique sur le lien reçu par e-mail pour l'activer." };
}

export async function forgotPassword(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { error: "Adresse e-mail invalide." };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${siteUrl}/auth/callback?next=/reset-password` });
  // Même message que le compte existe ou non (pas d'énumération des comptes).
  return { ok: "Si un compte existe pour cette adresse, un lien de réinitialisation vient d'être envoyé." };
}

export async function resetPassword(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = password.safeParse(form.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (form.get("password") !== form.get("confirm")) return { error: "Les deux mots de passe ne correspondent pas." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Lien expiré. Redemande un e-mail de réinitialisation." };
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { error: frError(error.message) };
  redirect("/dashboard");
}
