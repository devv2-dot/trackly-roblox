import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { login } from "../actions";
import { safeNext } from "@/lib/safe";

export const metadata = { title: "Connexion" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Connexion</h1>
      <p className="mb-6 text-sm text-muted">Content de te revoir.</p>
      {sp.error && <p className="mb-4 text-sm text-down">Lien invalide ou expiré.</p>}
      <AuthForm action={login} submit="Se connecter" hidden={{ next: safeNext(sp.next) }} fields={[
        { name: "email", label: "E-mail", type: "email", autoComplete: "email" },
        { name: "password", label: "Mot de passe", type: "password", autoComplete: "current-password" },
      ]} />
      <div className="mt-4 flex justify-between text-xs text-muted">
        <Link href="/forgot-password" className="hover:text-fg">Mot de passe oublié ?</Link>
        <Link href="/signup" className="hover:text-fg">Créer un compte</Link>
      </div>
    </>
  );
}
