import { dataGrade } from "@/lib/radar";
import { cn } from "@/components/ui";

const COLORS = { A: "border-up/40 text-up", B: "border-accent/40 text-accent-2", C: "border-warn/40 text-warn", D: "border-line-2 text-muted" };

export function GradeBadge({ hours, withLabel }: { hours: number | null | undefined; withLabel?: boolean }) {
  const g = dataGrade(hours);
  return (
    <span title={`Fiabilité des données : ${g.label}`} className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={cn("inline-flex size-5 items-center justify-center rounded border text-[11px] font-semibold", COLORS[g.grade])}>{g.grade}</span>
      {withLabel && g.label}
    </span>
  );
}
