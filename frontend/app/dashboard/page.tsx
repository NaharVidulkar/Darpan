"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ROLES, average } from "@shared/logic";
import type { SessionSummary } from "@shared/types";
import { DIMENSIONS } from "@/components/Radar";
import { listSessions } from "@/lib/api";

export default function Dashboard() {
  const [data, setData] = useState<{ data: SessionSummary[]; notice?: string } | null>(null);
  useEffect(() => { listSessions().then(setData); }, []);
  if (!data) return <p className="animate-pulse py-24 text-center text-zinc-400">Loading interviews…</p>;

  const rows = data.data;
  const done = rows.filter((r) => r.overall !== null);
  const best = done.length ? DIMENSIONS.map(([k, name]) => [name, average(done.map((r) => r.scores![k]))] as const).sort((a, b) => b[1] - a[1])[0][0] : "–";
  const counts = new Map<string, number>();
  done.forEach((r) => r.weakSkills?.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1)));
  const weak = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "–";
  const kpis = [["Total interviews", rows.length], ["Average score", done.length ? average(done.map((r) => r.overall!)) : "–"], ["Strongest dimension", best], ["Top weak skill", weak]];

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Past interviews</h1>
      {data.notice && <p className="text-sm text-amber-300">{data.notice}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map(([label, value]) => <div key={label} className="glass p-5"><p className="label">{label}</p><p className="mt-2 text-2xl font-semibold text-mint">{value}</p></div>)}
      </div>
      {!rows.length && <p className="text-zinc-400">No interviews yet.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((r) => (
          <div key={r.id} className="glass flex items-center justify-between gap-4 p-5">
            <div>
              <p>{ROLES[r.role].label} · {r.difficulty}</p>
              <p className="text-sm text-zinc-400">{new Date(r.createdAt).toLocaleDateString()} · {r.status === "completed" ? "Completed" : "In progress"}{r.overall !== null && ` · ${r.overall}/100`}</p>
            </div>
            {r.overall !== null && <Link className="btn btn-ghost" href={`/report?sessionId=${r.id}`}>View Report</Link>}
          </div>
        ))}
      </div>
    </div>
  );
}
