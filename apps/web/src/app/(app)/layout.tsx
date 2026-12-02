import { cookies } from "next/headers";
import { Sidebar } from "@/components/Sidebar";
import { requireSession } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const collapsed = (await cookies()).get("trackly_sidebar")?.value === "1";
  return (
    <div className="lg:flex">
      <Sidebar collapsed={collapsed} plan={s.plan} unread={s.unread}
        name={s.profile?.display_name ?? s.user.email ?? "Moi"} email={s.user.email ?? ""} />
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
