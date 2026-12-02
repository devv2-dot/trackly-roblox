import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { forgotPassword } from "../actions";

export const metadata = { title: "Mot de passe oublié" };

export default function Page() {
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Mot de passe oublié</h1>
      <p className="mb-6 text-sm text-muted">On t&apos;envoie un lien pour le réinitialiser.</p>
      <AuthForm action={forgotPassword} submit="Envoyer le lien" fields={[{ name: "email", label: "E-mail", type: "email", autoComplete: "email" }]} />
      <p className="mt-4 text-center text-xs text-muted"><Link href="/login" className="hover:text-fg">Retour à la connexion</Link></p>
    </>
  );
}
