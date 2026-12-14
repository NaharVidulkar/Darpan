"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import Orb, { type OrbState } from "@/components/Orb";

const STATES: OrbState[] = ["idle", "listening", "thinking", "speaking"];
const STEPS = [
  ["01", "Drop your resume", "See which target-role skills it shows, which it doesn't, and the line that proves each match."],
  ["02", "Face the interviewer", "Answer by voice or code. Weak or vague answers get a follow-up question."],
  ["03", "Get a plan", "Scores on four dimensions, a reference answer per question and a four-week path for weak areas."],
];
const rise = { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 } };

export default function Landing() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((v) => (v + 1) % STATES.length), 3600); return () => clearInterval(t); }, []);

  return (
    <MotionConfig reducedMotion="user">
      <section className="relative flex min-h-[78vh] items-center">
        <div className="absolute inset-0 -z-10 opacity-40 lg:left-[38%] lg:opacity-100"><Orb state={STATES[i]} className="h-full w-full" /></div>
        <motion.div {...rise} transition={{ duration: 0.6 }} className="max-w-xl">
          <p className="label !text-mint">AI education & career intelligence</p>
          <h1 className="mt-4 text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">Practise the interview before it counts.</h1>
          <p className="mt-5 text-lg text-zinc-400">A mock technical interview that reads your resume, probes your answers and tells you exactly what to study next.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/setup" className="btn btn-primary px-6 py-3">Start an interview →</Link>
            <a href="#how" className="btn btn-ghost px-6 py-3">How it works</a>
          </div>
          <p className="label mt-8">Interviewer state: <span className="text-zinc-300">{STATES[i]}</span></p>
        </motion.div>
      </section>
      <section id="how" className="scroll-mt-20 py-16">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map(([n, title, body], k) => (
            <motion.article key={n} initial={rise.initial} whileInView={rise.animate} viewport={{ once: true }} transition={{ delay: k * 0.12 }} className="glass p-6">
              <span className="font-mono text-sm text-mint">{n}</span>
              <h3 className="mt-3 font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
            </motion.article>
          ))}
        </div>
        <Link href="/setup" className="btn btn-primary mt-10">Set up your interview →</Link>
      </section>
    </MotionConfig>
  );
}
