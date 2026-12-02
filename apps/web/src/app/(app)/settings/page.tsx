import { requireSession } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui";
import { DeleteAccountForm, PasswordButton, ProfileForm } from "@/components/SettingsForms";
import { date } from "@/lib/format";

export const metadata = { title: "Profil" };

export default async function Profile() {
  const { user, profile } = await requireSession();
  return (
    <div className="space-y-6">
      <Card><CardHeader title="Profil" />
        <div className="space-y-5 p-4">
          <ProfileForm name={profile?.display_name ?? ""} />
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div><div className="label">E-mail</div>{user.email} {user.email_confirmed_at ? <span className="text-xs text-up">vérifié</span> : <span className="text-xs text-warn">non vérifié</span>}</div>
            <div><div className="label">Compte créé le</div>{date(user.created_at)}</div>
          </div>
        </div>
      </Card>
      <Card><CardHeader title="Sécurité" sub="Le changement de mot de passe passe par un lien envoyé à ton adresse e-mail." /><div className="p-4"><PasswordButton /></div></Card>
      <Card className="border-down/30"><CardHeader title="Supprimer le compte" sub="Efface ton profil, ton Workspace personnel, tes alertes et tes connexions Claude. Les données de marché ne sont pas concernées." /><div className="p-4"><DeleteAccountForm /></div></Card>
    </div>
  );
}
