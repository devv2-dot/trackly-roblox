export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Chargement">
      <div className="h-7 w-48 rounded-md bg-card-2" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl border border-line bg-card" />)}</div>
      <div className="h-80 rounded-xl border border-line bg-card" />
    </div>
  );
}
