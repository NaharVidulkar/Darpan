"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ROLES } from "@shared/logic";
import type { Report } from "@shared/types";
import Radar, { DIMENSIONS } from "@/components/Radar";
import { getReport, getSavedReport } from "@/lib/api";
import { load, save, type Live } from "@/lib/store";

type Cached = { key: string; report: Report };

export default function ReportPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  const fetchReport = useCallback(async () => {
    setError("");
    const id = new URLSearchParams(window.location.search).get("sessionId");
    if (id) return getSavedReport(id).then(setReport).catch((e: Error) => setError(e.message));
    const live = load<Live>("live");
    if (!live?.log.length) return setError("none");
    const key = `${live.sessionId}:${live.log.length}`;
    const cached = load<Cached>("report");
    if (cached?.key === key) return setReport(cached.report);
    try {
      const r = await getReport(live.sessionId);
      save("report", { key, report: r } satisfies Cached);
      setReport(r);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { fetchReport(); }, [fetchReport]);

  if (error === "none") return <div className="glass mx-auto max-w-md p-8 text-center"><p>No answers to score yet.</p><Link href="/setup" className="btn btn-primary mt-4">Start an interview</Link></div>;
  if (error) return (
    <div className="glass mx-auto max-w-md space-y-4 p-8 text-center">
      <p role="alert" className="text-rose-300">{error}</p>
      <button className="btn btn-primary" onClick={fetchReport}>Retry</button> <Link href="/setup" className="btn btn-ghost">Start over</Link>
    </div>
  );
  if (!report) return <p className="animate-pulse py-24 text-center text-zinc-400">Scoring your interview…</p>;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">{ROLES[report.role].label} · {report.difficulty}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Your scorecard</h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">{report.summary}</p>
        </div>
        <div className="no-print flex gap-2"><button className="btn btn-ghost" onClick={() => { document.querySelectorAll("details").forEach((d) => (d.open = true)); window.print(); }}>Save as PDF</button><Link href="/setup" className="btn btn-primary">Practise again</Link></div>
      </div>

      <div className="grid gap-5 md:grid-cols-[0.6fr_1fr_1fr]">
        <div className="glass grid place-items-center p-6 text-center">
          <div><p className="text-7xl font-semibold tracking-tighter text-mint">{report.overall}</p><p className="label mt-2">Overall / 100</p></div>
        </div>
        <div className="glass p-4"><Radar scores={report.scores} /></div>
        <div className="glass space-y-4 p-6">
          {DIMENSIONS.map(([k, name]) => (
            <div key={k}>
              <div className="flex justify-between text-sm"><span>{name}</span><span className="font-mono">{report.scores[k]}</span></div>
              <div className="mt-1.5 h-1.5 rounded-full bg-white/10"><motion.div className="h-full rounded-full bg-gradient-to-r from-violet to-mint" initial={{ width: 0 }} animate={{ width: `${report.scores[k]}%` }} transition={{ duration: 0.8 }} /></div>
            </div>
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Question by question</h2>
        {report.questions.map((r, i) => (
          <details key={r.questionId} open={i === 0} className="glass p-5">
            <summary className="flex cursor-pointer items-start justify-between gap-4">
              <span className="text-sm">{r.isFollowUp && <span className="mr-2 text-amber-300">Follow-up:</span>}{r.prompt}</span>
              <span className={`font-mono text-sm ${r.score >= 65 ? "text-mint" : r.score >= 40 ? "text-amber-300" : "text-rose-400"}`}>{r.score}</span>
            </summary>
            <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
              <div><p className="label mb-2">Your answer</p><pre className="whitespace-pre-wrap break-words font-sans text-zinc-400">{r.answer || "Skipped"}</pre><p className="label mb-2 mt-4">Feedback</p><p>{r.feedback}</p></div>
              <div><p className="label mb-2">Ideal answer</p><p className="rounded-lg border border-mint/20 bg-mint/5 p-3 text-zinc-300">{r.idealAnswer}</p></div>
            </div>
          </details>
        ))}
      </section>

      <section>
        <h2 className="text-xl font-semibold">Your four-week learning path</h2>
        <p className="mt-1 text-sm text-zinc-400">Weakest first: {report.weakSkills.join(", ") || "no major gaps; this path deepens core skills"}.</p>
        <ol className="mt-5 space-y-4 border-l border-white/10 pl-6">
          {report.roadmap.map((w, i) => (
            <motion.li key={w.week} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }} className="glass relative p-5">
              <span className="absolute -left-[30px] top-6 h-3 w-3 rounded-full bg-mint" />
              <p className="label">Week {w.week}</p>
              <h3 className="mt-1 font-medium">{w.focus}</h3>
              <ul className="mt-2 list-disc pl-5 text-sm text-zinc-400">{w.goals.map((g) => <li key={g}>{g}</li>)}</ul>
              <p className="mt-3 text-sm"><span className="text-zinc-500">Build: </span>{w.project}</p>
              <a className="mt-1 inline-block text-sm text-mint hover:underline" href={w.resource.url} target="_blank" rel="noreferrer">{w.resource.title} ↗</a>
            </motion.li>
          ))}
        </ol>
      </section>
    </div>
  );
}
