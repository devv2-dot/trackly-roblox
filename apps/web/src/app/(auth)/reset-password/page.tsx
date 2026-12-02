import { AuthForm } from "@/components/AuthForm";
import { resetPassword } from "../actions";

export const metadata = { title: "Nouveau mot de passe" };

export default function Page() {
  return (
    <>
      <h1 className="mb-6 text-lg font-semibold">Nouveau mot de passe</h1>
      <AuthForm action={resetPassword} submit="Enregistrer" fields={[
        { name: "password", label: "Nouveau mot de passe", type: "password", autoComplete: "new-password" },
        { name: "confirm", label: "Confirmer", type: "password", autoComplete: "new-password" },
      ]} />
    </>
  );
}
