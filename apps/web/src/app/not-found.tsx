import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-5xl font-semibold text-faint">404</div>
      <p className="text-sm text-muted">Cette page n&apos;existe pas.</p>
      <Link href="/dashboard" className="text-sm text-accent-2 hover:underline">Retour au Dashboard</Link>
    </div>
  );
}
