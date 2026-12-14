"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ROLES } from "@shared/logic";
import type { Difficulty, InterviewMode, ProjectAnalysis, ProjectComponents, Role, SkillGap } from "@shared/types";
import { analyzeProject, analyzeResume, createSession, hasBackend } from "@/lib/api";
import * as mock from "@/lib/mock";
import { readProjectFiles, readResume } from "@/lib/resume";
import { load, save, type Live, type Setup } from "@/lib/store";

const SAMPLE = `Asha Rao - B.Tech CSE, 2nd year
Skills: JavaScript, React, Python, SQL, Git
Built an attendance dashboard in React used by 120 students.
Wrote a REST API with Express and PostgreSQL for a club event site.
Solved 150+ data structures problems on LeetCode.
github.com/example`;

const SAMPLE_PROJECT = `# Darpan — AI Technical Interview Coach
Built Darpan using Next.js App Router, React Three Fiber 3D Orb, Express + TypeScript backend, PostgreSQL (Drizzle ORM), and Gemini API for semantic skill-gap embeddings, adaptive follow-ups, and 4-dimension rubric grading.`;

const MIN = 40;
const MIN_PROJECT = 30;

const MODES: { id: InterviewMode; title: string; subtitle: string }[] = [
  { id: "resume", title: "Resume", subtitle: "Based on Resume" },
  { id: "project", title: "Project", subtitle: "Project Walkthrough" },
  { id: "role", title: "Role", subtitle: "Targeted Role Only" },
];

const LAYER_LABELS: [keyof ProjectComponents, string][] = [
  ["frontend", "Frontend"],
  ["backend", "Backend"],
  ["database", "Database"],
  ["aiml", "AI/ML"],
  ["apis", "APIs"],
];

export default function SetupPage() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup>({
    mode: "resume",
    resumeText: "",
    jobDescription: "",
    projectOverview: "",
    role: "fullstack",
    difficulty: "medium",
  });
  const [deep, setDeep] = useState<SkillGap | null>(null);
  const [projectAnalysis, setProjectAnalysis] = useState<ProjectAnalysis | null>(null);
  const [busy, setBusy] = useState<"" | "file" | "projectFile" | "analyze" | "project" | "start">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [projectNotice, setProjectNotice] = useState("");
  const [sessionFallback, setSessionFallback] = useState<{ live: Live; notice: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const s = load<Setup>("setup");
    if (s) setSetup({ ...s, mode: s.mode ?? "resume", projectOverview: s.projectOverview ?? "" });
    setReady(true);
  }, []);
  useEffect(() => { if (ready) save("setup", setup); }, [setup, ready]);

  const set = <K extends keyof Setup>(k: K, v: Setup[K]) => {
    setSetup((s) => ({ ...s, [k]: v }));
    setError("");
    setSessionFallback(null);
    if (k === "projectOverview") { setProjectAnalysis(null); setProjectNotice(""); }
    else if (k === "resumeText" || k === "jobDescription") { setDeep(null); setNotice(""); }
    else if (k === "role") { setDeep(null); setNotice(""); setProjectAnalysis(null); setProjectNotice(""); }
  };

  const enoughResume = setup.resumeText.trim().length >= MIN;
  const enoughProject = setup.projectOverview.trim().length >= MIN_PROJECT;
  const request = { resumeText: setup.resumeText, role: setup.role, jobDescription: setup.jobDescription || undefined };
  // Instant preview runs in the browser and costs no API quota.
  const preview = useMemo(() => (enoughResume ? mock.analyze(request) : null), [setup.resumeText, setup.role, setup.jobDescription]); // eslint-disable-line
  const gap = deep ?? preview;

  async function onResumeFile(file?: File) {
    if (!file) return;
    setError(""); setBusy("file");
    try { set("resumeText", await readResume(file)); } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  async function runProjectAnalysis(text: string) {
    if (text.trim().length < MIN_PROJECT) return;
    setBusy("project"); setError(""); setProjectNotice("");
    const { data, notice } = await analyzeProject({ projectText: text });
    setProjectAnalysis(data);
    setProjectNotice(notice ?? "");
    setBusy("");
  }

  async function onProjectFiles(files: FileList | File[] | null | undefined) {
    if (!files || !files.length) return;
    setError(""); setBusy("projectFile");
    try {
      const content = await readProjectFiles(files);
      const nextText = setup.projectOverview.trim()
        ? `${setup.projectOverview.trim()}\n\n${content}`.slice(0, 30_000)
        : content;
      set("projectOverview", nextText);
      if (nextText.trim().length >= MIN_PROJECT) {
        await runProjectAnalysis(nextText);
        return;
      }
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  async function useSampleProject() {
    set("projectOverview", SAMPLE_PROJECT);
    await runProjectAnalysis(SAMPLE_PROJECT);
  }

  async function analyze() {
    setBusy("analyze"); setError("");
    const { data, notice } = await analyzeResume(request);
    setDeep(data); setNotice(notice ?? ""); setBusy("");
  }

  async function start() {
    if (setup.mode === "project" && !enoughProject) {
      setError(`Upload a README/config file or paste at least ${MIN_PROJECT} characters of your project.`);
      return;
    }
    setBusy("start"); setError(""); setSessionFallback(null);
    try {
      const { data, notice } = await createSession({
        mode: setup.mode,
        role: setup.mode === "project" ? undefined : setup.role,
        difficulty: setup.difficulty,
        resumeText: setup.mode === "resume" ? (setup.resumeText || undefined) : undefined,
        projectOverview: setup.mode === "project" ? (setup.projectOverview || undefined) : undefined,
        projectAnalysis: setup.mode === "project" ? (projectAnalysis ?? undefined) : undefined,
        missingSkills: setup.mode === "resume" ? (gap?.missing.map((m) => m.skill) ?? []) : [],
      });
      const now = Date.now();
      const nextLive: Live = {
        sessionId: data.sessionId,
        engine: data.engine,
        role: setup.mode === "project" ? "fullstack" : setup.role,
        difficulty: setup.difficulty,
        question: data.question,
        askedAt: now,
        startedAt: now,
        log: [],
      };
      if (notice) {
        setSessionFallback({ live: nextLive, notice });
        setBusy("");
        return;
      }
      save("live", nextLive);
      router.push("/interview");
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  function continueInDemoMode() {
    if (!sessionFallback) return;
    save("live", sessionFallback.live);
    router.push("/interview");
  }

  const pill = (on: boolean, disabled = false) =>
    `rounded-lg border px-3.5 py-2 text-sm font-medium transition ${
      disabled ? "cursor-not-allowed border-white/10 bg-white/[0.02] text-zinc-500"
      : on ? "border-mint/50 bg-mint/20 text-mint"
      : "border-white/12 bg-black/30 text-zinc-300 hover:bg-white/8"
    }`;

  return (
    <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr]">
      <section className="space-y-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Set up your interview</h1>
          <p className="mt-1.5 text-sm text-zinc-400">Tailor your practice session by providing your experience.</p>
        </div>

        {/* 3-mode segmented selector */}
        <div role="tablist" aria-label="Interview mode" className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-black/40 p-1.5">
          {MODES.map((m) => {
            const active = setup.mode === m.id;
            return (
              <button
                key={m.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => set("mode", m.id)}
                className={`rounded-lg px-3 py-2 text-left transition ${
                  active ? "border border-mint/40 bg-mint/15 text-white shadow-[inset_0_1px_0_#4dffb426]" : "border border-transparent text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                }`}
              >
                <span className={`block text-sm font-medium ${active ? "text-mint" : ""}`}>{m.title}</span>
                <span className="block text-[11px] text-zinc-400">{m.subtitle}</span>
              </button>
            );
          })}
        </div>

        {/* Mode 1: Resume */}
        {setup.mode === "resume" && (
          <div className="space-y-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onResumeFile(e.dataTransfer.files[0]); }}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-zinc-200">Resume</p>
              <button type="button" className="text-xs text-zinc-400 hover:text-mint" onClick={() => set("resumeText", SAMPLE)}>Use sample resume</button>
            </div>
            <label className="flex cursor-pointer items-center gap-3.5 rounded-xl border border-white/12 bg-black/35 px-4 py-4 transition hover:border-mint/50 focus-within:border-mint">
              <UploadIcon />
              <div>
                <p className="text-sm font-medium text-zinc-100">{busy === "file" ? "Reading resume…" : "Upload resume (PDF, TXT) or drag & drop"}</p>
                <p className="text-xs text-zinc-400">Or paste text below</p>
              </div>
              <input type="file" accept=".pdf,.txt" className="sr-only" onChange={(e) => { onResumeFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <textarea
              className="field h-32 resize-y font-mono text-xs"
              placeholder="Paste your resume text here..."
              aria-label="Resume text"
              value={setup.resumeText}
              onChange={(e) => set("resumeText", e.target.value)}
            />
            <details className="rounded-xl border border-white/10 bg-black/35 px-4 py-3 text-sm text-zinc-300">
              <summary className="cursor-pointer select-none font-medium">Match against a job description</summary>
              <textarea
                className="field mt-3 h-24 text-xs"
                placeholder="Paste target job description (optional)..."
                aria-label="Job description"
                value={setup.jobDescription}
                onChange={(e) => set("jobDescription", e.target.value)}
              />
            </details>
          </div>
        )}

        {/* Mode 2: Project Walkthrough */}
        {setup.mode === "project" && (
          <div className="space-y-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onProjectFiles(e.dataTransfer.files); }}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-zinc-200">Project architecture</p>
              <div className="flex items-center gap-3">
                {setup.projectOverview && <button type="button" className="text-xs text-zinc-500 hover:text-zinc-200" onClick={() => set("projectOverview", "")}>Clear</button>}
                <button type="button" className="text-xs text-zinc-400 hover:text-mint" onClick={useSampleProject}>Use sample project</button>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-3.5 rounded-xl border border-white/12 bg-black/35 px-4 py-4 transition hover:border-mint/50 focus-within:border-mint">
              <UploadIcon />
              <div>
                <p className="text-sm font-medium text-zinc-100">
                  {busy === "projectFile" ? "Reading project files…" : busy === "project" ? "Analyzing architecture…" : "Upload README.md or codebase files"}
                </p>
                <p className="text-xs text-zinc-400">Supports README.md, .md, .txt, package.json, requirements.txt — or paste project notes</p>
              </div>
              <input type="file" multiple accept=".md,.markdown,.txt,.json,.yaml,.yml,.toml" className="sr-only" onChange={(e) => { onProjectFiles(e.target.files); e.target.value = ""; }} />
            </label>
            <textarea
              className="field h-32 resize-y font-mono text-xs"
              placeholder="Or paste your project README, stack, or architecture notes..."
              aria-label="Project overview"
              value={setup.projectOverview}
              onChange={(e) => set("projectOverview", e.target.value)}
            />
            {enoughProject && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-zinc-500">Extracts project name, detected stack, differentiation, and key trade-offs.</span>
                <button type="button" className="btn btn-ghost py-1.5 text-xs" disabled={!!busy} onClick={() => runProjectAnalysis(setup.projectOverview)}>
                  {busy === "project" ? "Analyzing…" : projectAnalysis ? "Re-analyze project" : "Analyze project"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Mode 3: Role */}
        {setup.mode === "role" && (
          <div className="rounded-xl border border-white/10 bg-black/30 px-4 py-3.5 text-sm text-zinc-300">
            Jump straight into a curated interview from our 339-question technical bank for your chosen <span className="text-mint">Target Role</span> and <span className="text-mint">Difficulty</span>.
          </div>
        )}

        {/* Target Role & Difficulty Row */}
        <div className="grid gap-4 pt-1 sm:grid-cols-[1.35fr_1fr]">
          <div className={setup.mode === "project" ? "opacity-45 transition-opacity" : "transition-opacity"}>
            <p className="mb-2 text-sm font-medium text-zinc-200">Target Role</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ROLES) as Role[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={setup.mode === "project"}
                  aria-pressed={setup.mode !== "project" && setup.role === r}
                  className={pill(setup.mode !== "project" && setup.role === r, setup.mode === "project")}
                  onClick={() => set("role", r)}
                >
                  {ROLES[r].label}
                </button>
              ))}
            </div>
            {setup.mode === "project" && (
              <p className="mt-2 text-xs text-zinc-400">Target Role is disabled in Project mode — questions are generated directly from your project</p>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-zinc-200">Difficulty</p>
            <div className="flex flex-wrap gap-2">
              {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={setup.difficulty === d}
                  className={`${pill(setup.difficulty === d)} capitalize`}
                  onClick={() => set("difficulty", d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-200">{error}</div>}

        {sessionFallback && (
          <div role="alert" className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-200">
            <p>{sessionFallback.notice}</p>
            <button type="button" className="btn btn-ghost border-amber-300/40 text-amber-100 hover:bg-amber-400/15" onClick={continueInDemoMode}>
              Continue in demo mode →
            </button>
          </div>
        )}

        <button className="btn btn-primary w-full py-3 font-medium" disabled={!!busy || !ready} onClick={start}>
          {busy === "start" ? "Preparing questions…" : "Start interview →"}
        </button>

        <p className="text-center text-xs text-zinc-500">
          {setup.mode === "resume"
            ? "A resume is optional, but helps target specific skill gaps."
            : setup.mode === "project"
              ? "Walk through your architecture, trade-offs, and production bottlenecks."
              : "Questions are selected from the curated role & difficulty bank."}
        </p>
      </section>

      {/* Right Column: Sticky Preview Card */}
      <motion.aside initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="glass h-fit space-y-5 p-5 lg:sticky lg:top-20">
        {/* Skill-Gap Preview Panel */}
        <div className={`space-y-3 transition-opacity ${setup.mode === "resume" ? "opacity-100" : "opacity-55"}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-zinc-200">Skill-Gap Preview</h2>
            {gap && (
              <span className={`rounded-full border px-2 py-0.5 text-[11px] ${gap.engine === "mock" ? "border-white/15 text-zinc-400" : "border-mint/40 text-mint"}`}>
                {gap.engine === "mock" ? "keyword preview" : "AI analysis"}
              </span>
            )}
          </div>
          <div className={`rounded-xl border p-4 ${setup.mode === "resume" ? "border-white/15 bg-black/35" : "border-white/10 bg-black/25"}`}>
            {!gap ? (
              <div className="flex flex-col items-center justify-center py-6 text-center">
                <PlaceholderRing />
                <p className="mt-3 text-xs text-zinc-400">Resume analysis will appear here once uploaded.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-end gap-3">
                  <span className="text-5xl font-semibold tracking-tighter text-mint">{gap.matchScore}</span>
                  <span className="pb-1 text-xs text-zinc-400">% skill match<br />{gap.engine === "mock" ? "keyword preview" : `similarity ${gap.semanticScore}`}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><motion.div className="h-full bg-mint" animate={{ width: `${gap.matchScore}%` }} /></div>
                <List title="Matched" tone="border-mint/40 text-mint" items={gap.matched.map((m) => [m.skill, m.evidence])} />
                <List title="Partial" tone="border-amber-400/40 text-amber-300" items={gap.partial.map((m) => [m.skill, m.evidence])} />
                <List title="Missing" tone="border-rose-400/40 text-rose-300" items={gap.missing.map((m) => [m.skill, `${m.priority} priority`])} />
                <p className="text-xs leading-relaxed text-zinc-300">{gap.summary}</p>
                <ul className="space-y-1 text-xs text-zinc-400">{gap.suggestions.map((s) => <li key={s}>→ {s}</li>)}</ul>
                {notice && <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-2.5 text-xs text-amber-200">{notice}</p>}
                {hasBackend && enoughResume && !deep && setup.mode === "resume" && (
                  <button type="button" className="btn btn-ghost w-full py-2 text-xs" disabled={!!busy} onClick={analyze}>
                    {busy === "analyze" ? "Analysing…" : "Run AI analysis"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Architecture Preview Panel */}
        <div className={`space-y-3 transition-opacity ${setup.mode === "project" ? "opacity-100" : "opacity-55"}`}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-zinc-200">Architecture Preview</h2>
            {projectAnalysis && (
              <span className={`rounded-full border px-2 py-0.5 text-[11px] ${projectAnalysis.engine === "mock" ? "border-amber-400/40 text-amber-300" : "border-mint/40 text-mint"}`}>
                {projectAnalysis.engine === "mock" ? "demo preview" : "AI parsed"}
              </span>
            )}
          </div>
          <div className={`rounded-xl border p-4 ${setup.mode === "project" ? "border-white/15 bg-black/35" : "border-white/10 bg-black/25"}`}>
            {!projectAnalysis ? (
              <div className="flex flex-col items-center justify-center py-6 text-center">
                <PlaceholderRing active={busy === "project"} />
                <p className="mt-3 text-xs text-zinc-400">
                  {busy === "project" ? "Parsing project architecture…" : "Parsed project structure will appear here."}
                </p>
                {enoughProject && setup.mode === "project" && busy !== "project" && (
                  <button type="button" className="btn btn-ghost mt-3 py-1.5 text-xs" disabled={!!busy} onClick={() => runProjectAnalysis(setup.projectOverview)}>
                    Analyze project
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-white">{projectAnalysis.projectName}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">{projectAnalysis.summary}</p>
                </div>
                <div className="space-y-2">
                  <p className="label">Detected Stack</p>
                  {LAYER_LABELS.map(([key, label]) => {
                    const items = projectAnalysis.components[key];
                    if (!items?.length) return null;
                    return (
                      <div key={key} className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-[11px] text-zinc-500">{label}:</span>
                        {items.map((tech) => (
                          <span key={tech} className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[11px] text-zinc-200">{tech}</span>
                        ))}
                      </div>
                    );
                  })}
                </div>
                <div>
                  <p className="label mb-1">Differentiation</p>
                  <p className="text-xs leading-relaxed text-zinc-300">{projectAnalysis.differentiationAngle}</p>
                </div>
                <div>
                  <p className="label mb-1">Key Risks & Trade-offs</p>
                  <ul className="space-y-1.5 text-xs text-zinc-300">
                    {projectAnalysis.risksAndTradeoffs.map((risk, idx) => (
                      <li key={idx} className="flex gap-2"><span className="text-amber-300">{idx + 1}.</span><span>{risk}</span></li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {projectNotice && (
              <p role="alert" className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2.5 text-xs text-amber-200">
                {projectNotice}
              </p>
            )}
          </div>
        </div>
      </motion.aside>
    </div>
  );
}

function List({ title, tone, items }: { title: string; tone: string; items: string[][] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="label mb-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">{items.map(([s, why]) => <span key={s} title={why} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${tone}`}>{s}</span>)}</div>
    </div>
  );
}

function UploadIcon() {
  return (
    <svg className="h-5 w-5 shrink-0 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function PlaceholderRing({ active = false }: { active?: boolean }) {
  return (
    <svg className={`h-5 w-5 text-zinc-500 ${active ? "animate-spin text-mint" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}
