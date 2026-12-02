import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { signup } from "../actions";

export const metadata = { title: "Inscription" };

export default function Page() {
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Créer un compte</h1>
      <p className="mb-6 text-sm text-muted">Un e-mail de vérification te sera envoyé.</p>
      <AuthForm action={signup} submit="Créer mon compte" fields={[
        { name: "display_name", label: "Nom ou pseudo", autoComplete: "nickname" },
        { name: "email", label: "E-mail", type: "email", autoComplete: "email" },
        { name: "password", label: "Mot de passe (10+ caractères, lettres et chiffres)", type: "password", autoComplete: "new-password" },
      ]} />
      <p className="mt-4 text-center text-xs text-muted">Déjà inscrit ? <Link href="/login" className="text-fg hover:underline">Se connecter</Link></p>
    </>
  );
}
