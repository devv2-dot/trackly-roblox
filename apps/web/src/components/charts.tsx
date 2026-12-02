"use client";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmtTime = (t: number, span: number) =>
  new Date(t).toLocaleString("fr-FR", span > 2 * 86400e3 ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" });

export function Sparkline({ data, up = true }: { data: number[]; up?: boolean }) {
  if (data.length < 2) return <span className="text-xs text-faint">—</span>;
  const d = data.map((v, i) => ({ i, v }));
  return (
    <div className="h-8 w-24">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={d}><Line type="monotone" dataKey="v" dot={false} strokeWidth={1.5} stroke={up ? "#3fcf8e" : "#f26d6d"} isAnimationActive={false} /></LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PlayersChart({ points, height = 260 }: { points: { t: string; players: number | null }[]; height?: number }) {
  const d = points.filter((p) => p.players !== null).map((p) => ({ t: new Date(p.t).getTime(), players: p.players }));
  if (d.length < 2) return <div className="flex items-center justify-center text-sm text-muted" style={{ height }}>Pas encore assez de mesures pour tracer une courbe.</div>;
  const span = d[d.length - 1].t - d[0].t;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={d} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7b8cff" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#7b8cff" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#23282f" vertical={false} />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => fmtTime(t, span)}
            stroke="#5d636c" fontSize={11} tickLine={false} axisLine={false} minTickGap={40} />
          <YAxis stroke="#5d636c" fontSize={11} tickLine={false} axisLine={false} width={48}
            tickFormatter={(v) => new Intl.NumberFormat("fr-FR", { notation: "compact" }).format(v)} />
          <Tooltip contentStyle={{ background: "#14171b", border: "1px solid #2e343c", borderRadius: 8, fontSize: 12 }}
            labelFormatter={(t) => new Date(Number(t)).toLocaleString("fr-FR")}
            formatter={(v) => [new Intl.NumberFormat("fr-FR").format(Number(v)), "Joueurs"]} />
          <Area type="monotone" dataKey="players" stroke="#7b8cff" strokeWidth={1.75} fill="url(#g)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const COLORS = ["#7b8cff", "#3fcf8e", "#f2b94b", "#f26d6d", "#c08cff"];
export function CompareChart({ series }: { series: { name: string; points: { t: string; players: number | null }[] }[] }) {
  const map = new Map<number, Record<string, number>>();
  series.forEach((s, i) => s.points.forEach((p) => {
    if (p.players === null) return;
    const t = Math.round(new Date(p.t).getTime() / 3.6e6) * 3.6e6;
    map.set(t, { ...(map.get(t) ?? { t }), [`s${i}`]: p.players });
  }));
  const d = [...map.values()].sort((a, b) => a.t - b.t);
  if (d.length < 2) return <div className="py-16 text-center text-sm text-muted">Pas encore assez de mesures communes.</div>;
  const span = d[d.length - 1].t - d[0].t;
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={d}>
          <CartesianGrid stroke="#23282f" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => fmtTime(t, span)} stroke="#5d636c" fontSize={11} tickLine={false} axisLine={false} />
          <YAxis stroke="#5d636c" fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => new Intl.NumberFormat("fr-FR", { notation: "compact" }).format(v)} />
          <Tooltip contentStyle={{ background: "#14171b", border: "1px solid #2e343c", borderRadius: 8, fontSize: 12 }} labelFormatter={(t) => new Date(Number(t)).toLocaleString("fr-FR")} />
          {series.map((s, i) => <Line key={i} name={s.name} dataKey={`s${i}`} stroke={COLORS[i % 5]} dot={false} strokeWidth={1.75} connectNulls isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
