import "dotenv/config";
import { randomUUID } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { z } from "zod";
import type { AnswerResponse, CreateSessionResponse, Difficulty, ProjectAnalysis, ProjectComponents, Question, Report, Role, SkillGap } from "../../shared/types";
import { BANK, DIFFICULTY_RAMPS, QUESTIONS_PER_SESSION, ROLES, average, buildRoadmap, findEvidence, flattenComponents, overallOf, pickQuestions, requiredSkills, shortlistByDifficulty, toQuestion, type BankQuestion } from "../../shared/logic";
import { desc, eq } from "drizzle-orm";
import { db, reports, sessions } from "./db";
import { cosine, embed, generate, untrusted } from "./gemini";
import { prescoreAnswer } from "./prescorer";

// Uncalibrated defaults: tune on labelled resumes.
const MATCH_THRESHOLD = Number(process.env.MATCH_THRESHOLD || 0.78);
const PARTIAL_THRESHOLD = Number(process.env.PARTIAL_THRESHOLD || 0.65);
const busy = new Set<string>();

class HttpError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

const role = z.enum(["frontend", "backend", "aiml", "fullstack"]);
const ProjectComponentsSchema = z.object({
  frontend: z.array(z.string()),
  backend: z.array(z.string()),
  database: z.array(z.string()),
  aiml: z.array(z.string()),
  apis: z.array(z.string()),
});
const ProjectAnalysisBodySchema = z.object({
  projectName: z.string().min(1),
  components: ProjectComponentsSchema,
  differentiationAngle: z.string().min(1),
  risksAndTradeoffs: z.array(z.string()).length(3),
  summary: z.string().min(1),
});
const Analyze = z.object({ resumeText: z.string().min(40).max(30_000), role, jobDescription: z.string().max(15_000).optional() });
const AnalyzeProject = z.object({
  projectText: z.string().min(30).max(30_000).optional(),
  projectOverview: z.string().min(30).max(30_000).optional(),
  role: role.optional(),
}).refine((v) => !!(v.projectText || v.projectOverview), { message: "projectText is required" });
const Create = z.object({
  mode: z.enum(["resume", "project", "role"]).default("role"),
  role: role.default("fullstack"),
  difficulty: z.enum(["easy", "medium", "hard"]),
  resumeText: z.string().max(30_000).optional(),
  missingSkills: z.array(z.string()).max(20).optional(),
  projectOverview: z.string().max(30_000).optional(),
  projectAnalysis: ProjectAnalysisBodySchema.extend({ engine: z.enum(["gemini", "mock"]).optional() }).optional(),
});
const Answer = z.object({ questionId: z.string(), answer: z.string().max(20_000), mode: z.enum(["voice", "text", "code"]), language: z.string().max(30).optional(), durationSec: z.number().min(0) });

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: (process.env.CORS_ORIGIN || "http://localhost:3000").split(",") }));
app.use(express.json({ limit: "200kb" }));

// Small per-IP limiter so a public demo cannot drain your Gemini quota.
const hits = new Map<string, number[]>();
app.use("/api", (req, _res, next) => {
  const now = Date.now();
  const recent = (hits.get(req.ip!) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 40) return next(new HttpError(429, "RATE_LIMITED", "Too many requests; wait a minute."));
  hits.set(req.ip!, [...recent, now]);
  next();
});

app.get("/api/v1/health", (_req, res) => void res.json({ ok: true }));

app.post("/api/v1/resume/analyze", async (req, res) => {
  const { resumeText, role, jobDescription } = Analyze.parse(req.body);
  const skills = requiredSkills(role, jobDescription);
  const chunks = resumeText.split(/\n+/).map((l) => l.trim()).filter((l) => l.length > 15).slice(0, 80);
  if (!chunks.length) chunks.push(resumeText.slice(0, 2000));
  const jdLines = (jobDescription ?? "").split(/\n+/).map((l) => l.trim()).filter((l) => l.length > 15).slice(0, 40);

  const vectors = await embed([...chunks, ...skills.map((s) => s.requirement), ...jdLines]);
  const chunkV = vectors.slice(0, chunks.length);
  const best = (v: number[]) => chunkV.reduce((top, c, i) => { const s = cosine(v, c); return s > top.s ? { s, i } : top; }, { s: -1, i: 0 });

  const matched: SkillGap["matched"] = [], partial: SkillGap["partial"] = [], missing: SkillGap["missing"] = [];
  let exactHits = 0;
  skills.forEach((s, k) => {
    const exact = findEvidence(resumeText, s.aliases);
    const near = best(vectors[chunks.length + k]);
    if (exact) exactHits++;
    if (exact || near.s >= MATCH_THRESHOLD) matched.push({ skill: s.skill, evidence: exact ?? chunks[near.i].slice(0, 160) });
    else if (near.s >= PARTIAL_THRESHOLD) partial.push({ skill: s.skill, evidence: chunks[near.i].slice(0, 160) });
    else missing.push({ skill: s.skill, priority: k < 3 ? "high" : "medium" });
  });

  const similarities = (jdLines.length ? vectors.slice(chunks.length + skills.length) : vectors.slice(chunks.length)).map((v) => best(v).s);
  const semanticScore = Math.round(Math.max(0, similarities.reduce((a, b) => a + b, 0) / similarities.length) * 100);
  const coverage = (exactHits / skills.length) * 100;

  const advice = await generate(
    `Target role: ${ROLES[role].label}. Missing skills: ${missing.map((m) => m.skill).join(", ") || "none"}.
Give a 2-sentence summary of fit and 3 concrete resume improvements. Never invent experience the resume does not contain.
Resume:\n${untrusted(resumeText)}`,
    z.object({ summary: z.string(), suggestions: z.array(z.string()) }),
  );
  const out: SkillGap = { engine: "gemini", matchScore: Math.round(0.4 * coverage + 0.6 * semanticScore), semanticScore, matched, partial, missing, ...advice };
  res.json(out);
});

async function analyzeProjectOverview(projectOverview: string, targetRole?: Role): Promise<ProjectAnalysis> {
  const parsed = await generate(
    `You are reviewing a software project submitted by a candidate${targetRole ? ` for a ${ROLES[targetRole].label} interview` : ""}.
Parse the uploaded project material (which may be a README.md, package.json, requirements.txt, or pasted architecture notes) and extract:
1. projectName: Short, accurate name of the project (2-5 words). Infer from package name, README heading, or project description.
2. components: Detected technologies grouped into 5 stack layers (use [] when a layer is absent):
   - frontend: UI frameworks, state/3D/CSS libraries
   - backend: servers, runtimes, backend frameworks, workers, queues
   - database: databases, ORMs, caches, vector stores
   - aiml: LLMs, ML models, embeddings, eval/RAG frameworks
   - apis: external APIs, auth, protocols, SDK/browser APIs
3. differentiationAngle: 1-2 concrete sentences on what makes this project more than a basic AI wrapper or standard CRUD app (or honestly note where differentiation looks thin).
4. risksAndTradeoffs: Exactly 3 concrete production bottlenecks, failure modes, or architectural trade-offs specific to this stack and design.
5. summary: A crisp 1-2 sentence architectural summary of what the project does and how its layers fit together.

Project Material:
${untrusted(projectOverview)}`,
    ProjectAnalysisBodySchema,
  );
  return { engine: "gemini", ...parsed };
}

function pickTwoTechnologies(components: ProjectComponents): [string, string] {
  const layers = [components.frontend, components.backend, components.database, components.aiml, components.apis].filter((l) => l.length > 0);
  if (layers.length >= 2) return [layers[0][0], layers[1][0]];
  const flat = flattenComponents(components);
  if (flat.length >= 2) return [flat[0], flat[1]];
  if (flat.length === 1) return [flat[0], "the surrounding architecture"];
  return ["your primary framework", "your data layer"];
}

function formatProjectContext(analysis: ProjectAnalysis | null | undefined, overview: string): string {
  const parts: string[] = [];
  if (analysis) {
    parts.push(
      `Project Name: ${analysis.projectName}`,
      `Summary: ${analysis.summary}`,
      `Stack Layers:\n- Frontend: ${analysis.components.frontend.join(", ") || "none"}\n- Backend: ${analysis.components.backend.join(", ") || "none"}\n- Database: ${analysis.components.database.join(", ") || "none"}\n- AI/ML: ${analysis.components.aiml.join(", ") || "none"}\n- APIs: ${analysis.components.apis.join(", ") || "none"}`,
      `Differentiation Angle: ${analysis.differentiationAngle}`,
      `Key Risks & Trade-offs:\n${analysis.risksAndTradeoffs.map((r, i) => `${i + 1}. ${r}`).join("\n")}`,
    );
  }
  if (overview) parts.push(`Raw Project Material:\n${untrusted(overview)}`);
  return parts.join("\n\n");
}

async function getRecentSessionHistory(): Promise<{ ids: string[]; recentPrompts: string[] }> {
  const recent = await db
    .select({ pickedQuestions: sessions.pickedQuestions, turns: sessions.turns })
    .from(sessions)
    .orderBy(desc(sessions.createdAt))
    .limit(5);
  const ids = new Set<string>();
  const prompts = new Set<string>();
  for (const r of recent) {
    for (const q of r.pickedQuestions ?? []) {
      ids.add(q.id.replace(/:f$/, ""));
      if (q.id.startsWith("proj-")) prompts.add(q.prompt);
    }
    for (const t of r.turns ?? []) {
      ids.add(t.bank.id.replace(/:f$/, ""));
      if (t.bank.id.startsWith("proj-")) prompts.add(t.q.prompt);
    }
  }
  return { ids: [...ids], recentPrompts: [...prompts].slice(0, 15) };
}

const DIFF_ORDER: Record<string, number> = { easy: 0, medium: 1, hard: 2 };

async function selectStructuredQuestions(opts: {
  mode: "role" | "resume";
  role: Role;
  difficulty: Difficulty;
  missingSkills: string[];
  excludeIds: string[];
  resumeText?: string;
}): Promise<BankQuestion[]> {
  const shortlist = shortlistByDifficulty(opts.role, opts.missingSkills, opts.excludeIds, 10);
  const pool = [...shortlist.easy, ...shortlist.medium, ...shortlist.hard];
  const byId = new Map(pool.map((q) => [q.id, q]));
  const ramp = DIFFICULTY_RAMPS[opts.difficulty];

  const formatBucket = (tier: Difficulty) =>
    shortlist[tier]
      .map((q) => `- id: ${q.id} | skill: ${q.skill} | type: ${q.type} | prompt: ${q.prompt.slice(0, 180)}`)
      .join("\n");

  const resumeBlock = opts.mode === "resume" && (opts.resumeText?.trim().length ?? 0) >= 40
    ? `\nCandidate Resume (tailor verbal prompts to connect naturally to their experience/gaps without changing the core concept):\n${untrusted(opts.resumeText!)}\n`
    : "";

  const plan = await generate(
    `You are designing a structured 7-question ${ROLES[opts.role].label} technical interview (${opts.difficulty} track, mode: ${opts.mode}).
Missing/target skills to prioritize: ${opts.missingSkills.join(", ") || "balanced role coverage"}.
${resumeBlock}
Select and order EXACTLY 7 distinct question IDs from the candidate shortlist below following this exact difficulty ramp:
- ${ramp.easy} easy -> ${ramp.medium} medium -> ${ramp.hard} hard (ordered easy first, medium next, hard last).
Include at least 1 coding ("type: code") question if available in the shortlist, and cover diverse skills.
${opts.mode === "resume" ? "For verbal questions in resume mode, optionally provide tailoredPrompt rewriting the question naturally to reference a project or gap from the candidate's resume (leave tailoredPrompt empty for coding questions)." : "Do not rewrite prompts; omit tailoredPrompt."}

Candidate Shortlist:
[EASY]
${formatBucket("easy")}

[MEDIUM]
${formatBucket("medium")}

[HARD]
${formatBucket("hard")}`,
    z.object({
      selected: z.array(z.object({
        id: z.string(),
        selectionReason: z.string(),
        tailoredPrompt: z.string().optional(),
      })).length(QUESTIONS_PER_SESSION),
    }),
  );

  const chosen: BankQuestion[] = [];
  const seen = new Set<string>();
  for (const item of plan.selected) {
    const q = byId.get(item.id);
    if (!q || seen.has(q.id)) continue;
    seen.add(q.id);
    const useTailored = opts.mode === "resume" && q.type === "verbal" && item.tailoredPrompt?.trim();
    chosen.push({
      ...q,
      prompt: useTailored ? item.tailoredPrompt!.trim() : q.prompt,
      selectionReason: item.selectionReason.trim() || `${ROLES[opts.role].label} ${q.difficulty} (${q.skill})`,
    });
  }

  // Deterministic backfill if the model repeated or hallucinated an ID.
  if (chosen.length < QUESTIONS_PER_SESSION) {
    const fallback = pickQuestions(opts.role, opts.difficulty, opts.missingSkills, [...opts.excludeIds, ...seen]);
    for (const q of fallback) {
      if (chosen.length >= QUESTIONS_PER_SESSION) break;
      if (seen.has(q.id)) continue;
      seen.add(q.id);
      chosen.push(q);
    }
  }

  return chosen.sort((a, b) => (DIFF_ORDER[a.difficulty] ?? 1) - (DIFF_ORDER[b.difficulty] ?? 1));
}

app.post("/api/v1/project/analyze", async (req, res) => {
  const { projectText, projectOverview, role } = AnalyzeProject.parse(req.body);
  res.json(await analyzeProjectOverview((projectText ?? projectOverview)!, role));
});

app.post("/api/v1/sessions", async (req, res) => {
  const body = Create.parse(req.body);
  const { ids: excludeIds, recentPrompts } = await getRecentSessionHistory();
  const proj = body.projectOverview?.trim() ?? "";
  const isProjectMode = body.mode === "project" || (!req.body?.mode && proj.length >= 30);
  let analysis: ProjectAnalysis | null = null;
  let picked: BankQuestion[];

  if (isProjectMode) {
    if (proj.length < 30) throw new HttpError(400, "BAD_REQUEST", "Provide at least 30 characters of project overview/README for Project mode.");
    analysis = body.projectAnalysis?.engine === "gemini"
      ? { engine: "gemini", projectName: body.projectAnalysis.projectName, components: body.projectAnalysis.components, differentiationAngle: body.projectAnalysis.differentiationAngle, risksAndTradeoffs: body.projectAnalysis.risksAndTradeoffs, summary: body.projectAnalysis.summary }
      : await analyzeProjectOverview(proj);

    const [techA, techB] = pickTwoTechnologies(analysis.components);
    const isAi = analysis.components.aiml.length > 0;
    const variationSeed = `${new Date().toISOString()}-${randomUUID().slice(0, 6)}`;
    const avoidBlock = recentPrompts.length
      ? `\nPreviously asked project prompts (DO NOT repeat these exact phrasings; take a fresh angle and wording):\n${recentPrompts.map((p, idx) => `${idx + 1}. ${p}`).join("\n")}\n`
      : "";

    const arch = await generate(
      `You are a warm, sharp senior engineer conducting a 5-question architecture walkthrough of "${analysis.projectName}" (variation seed: ${variationSeed}).
Generate ALL 5 questions directly from the candidate's uploaded README / project overview below. Do NOT include any generic role-bank questions.
Sound like a real human engineer speaking 1-on-1 (use contractions, curiosity, and concrete names from their README). Vary your phrasing and technical angle from any prior prompts.
${avoidBlock}
Follow this exact 5-question progression (ordered Easy -> Medium -> Hard):
- Q1 (difficulty: "easy", skill: "Product & Motivation"):
  Motivation & problem solved — naturally ask why they built ${analysis.projectName} and what specific problem it solves (along the lines of: "Why did you build ${analysis.projectName}, and what problem does it solve?").
- Q2 (difficulty: "medium", skill: "${isAi ? "AI Differentiation" : "Product Differentiation"}"):
  Differentiation — ${isAi
    ? `ask how ${analysis.projectName} is different from just using a regular AI model or basic wrapper, grounded in their actual implementation.`
    : `ask how ${analysis.projectName} is different from a basic CRUD template or off-the-shelf tool, grounded in their actual implementation.`}
- Q3 (difficulty: "medium", skill: "Architecture & Data Flow"):
  Architecture & data flow — reference exact components, endpoints, schemas, or APIs from their uploaded README and ask them to trace how data/requests flow end to end.
- Q4 (difficulty: "hard", skill: "Stack Trade-offs"):
  Stack trade-offs — challenge a specific technology choice in their README (for example "${techA}" or "${techB}") and probe why they chose it over concrete alternatives and where it hurts.
- Q5 (difficulty: "hard", skill: "Scaling & Failure Modes"):
  Failure mode / scaling probe — challenge one real bottleneck or failure mode from their README / parsed risks and ask how they would handle it in production.

Parsed Project Context:
${formatProjectContext(analysis, proj)}

For each of the 5 questions return:
- difficulty: "easy" (Q1), "medium" (Q2, Q3), or "hard" (Q4, Q5)
- skill: concise skill label
- prompt: the conversational, project-specific question
- idealAnswer: concise reference answer grounded in their project's stack and architecture
- keywords: 3-5 key concepts expected in a strong answer
- followUp: one crisp follow-up probe reacting to shallow answers
- selectionReason: short 1-line explanation of which part of the README/project this targets`,
      z.object({
        questions: z.array(z.object({
          difficulty: z.enum(["easy", "medium", "hard"]),
          skill: z.string(),
          prompt: z.string(),
          idealAnswer: z.string(),
          keywords: z.array(z.string()),
          followUp: z.string(),
          selectionReason: z.string(),
        })).length(5),
      }),
    );

    const tiers: Difficulty[] = ["easy", "medium", "medium", "hard", "hard"];
    picked = arch.questions.map((q, idx): BankQuestion => ({
      id: `proj-walk-${idx + 1}`,
      role: body.role,
      difficulty: tiers[idx] ?? q.difficulty,
      skill: q.skill || "Project Architecture",
      type: "verbal",
      prompt: q.prompt,
      idealAnswer: q.idealAnswer,
      keywords: q.keywords.slice(0, 5),
      followUp: q.followUp,
      selectionReason: q.selectionReason || `Project walkthrough Q${idx + 1} (${tiers[idx]})`,
    }));
  } else {
    picked = await selectStructuredQuestions({
      mode: body.mode === "resume" ? "resume" : "role",
      role: body.role,
      difficulty: body.difficulty,
      missingSkills: body.mode === "resume" ? (body.missingSkills ?? []) : [],
      excludeIds,
      resumeText: body.mode === "resume" ? body.resumeText : undefined,
    });
  }

  const question = toQuestion(picked[0], 1, picked.length);
  const sessionId = randomUUID();
  await db.insert(sessions).values({
    id: sessionId,
    role: body.role,
    difficulty: body.difficulty,
    resumeText: !isProjectMode && body.mode === "resume" ? (body.resumeText ?? "") : "",
    projectOverview: isProjectMode ? proj : "",
    projectAnalysis: isProjectMode ? analysis : null,
    missingSkills: !isProjectMode && body.mode === "resume" ? (body.missingSkills ?? []) : [],
    pickedQuestions: picked,
    currentIndex: 0,
    currentQuestion: question,
    turns: [],
    status: "in_progress",
  });
  const out: CreateSessionResponse = { sessionId, engine: "gemini", question };
  res.status(201).json(out);
});

async function getSession(req: Request) {
  const [s] = await db.select().from(sessions).where(eq(sessions.id, String(req.params.id)));
  if (!s) throw new HttpError(404, "SESSION_NOT_FOUND", "Unknown session. Start a new interview.");
  return s;
}

function adaptNextQuestion(
  picked: BankQuestion[],
  nextIndex: number,
  progression: "keep" | "step_down" | "step_up",
  currentBank: BankQuestion,
  role: Role,
  mlScore: number,
  isProjectMode: boolean,
): BankQuestion[] {
  if (progression === "keep" || nextIndex >= picked.length) return picked;
  const upcoming = picked[nextIndex];
  if (upcoming.id.startsWith("proj-walk-")) return picked;

  const targetTier: Difficulty | null =
    progression === "step_down"
      ? (upcoming.difficulty !== "easy" ? "easy" : null)
      : upcoming.difficulty === "easy"
        ? "medium"
        : upcoming.difficulty === "medium"
          ? "hard"
          : null;
  if (!targetTier) return picked;

  const usedIds = new Set(picked.map((q) => q.id));
  const candidates = BANK.filter((q) => !usedIds.has(q.id) && q.difficulty === targetTier && (isProjectMode || q.role === role));
  if (!candidates.length) return picked;

  const preferred =
    candidates.find((q) => q.skill === currentBank.skill) ??
    candidates.find((q) => q.skill === upcoming.skill) ??
    candidates[0];

  const updated = [...picked];
  updated[nextIndex] = {
    ...preferred,
    selectionReason:
      progression === "step_down"
        ? `Stepped down to ${targetTier} for reinforcement (${preferred.skill}, ML pre-score ${mlScore}/100)`
        : `Stepped up to ${targetTier} after strong answer (${preferred.skill}, ML pre-score ${mlScore}/100)`,
  };
  return updated;
}

app.post("/api/v1/sessions/:id/answers", async (req, res) => {
  const id = String(req.params.id);
  const body = Answer.parse(req.body);
  if (busy.has(id)) throw new HttpError(409, "STALE_QUESTION", "An answer is already being processed.");
  busy.add(id);
  try {
    const s = await getSession(req);
    const current = s.currentQuestion;
    if (!current || body.questionId !== current.id) throw new HttpError(409, "STALE_QUESTION", "That question is not awaiting an answer.");
    let i = s.currentIndex;
    let picked = [...s.pickedQuestions];
    const bank = picked[i];
    const ml = prescoreAnswer(body.answer, bank.idealAnswer, bank.keywords);

    let followUp: string | undefined;
    let progression: "keep" | "step_down" | "step_up" = "keep";

    if (body.answer.trim()) {
      const projectContext = (s.projectAnalysis || s.projectOverview)
        ? `Project Context:\n${formatProjectContext(s.projectAnalysis, s.projectOverview)}\n\n`
        : "";
      const priorTurns = s.turns.length
        ? `Prior Interview Turns:\n${s.turns.map((t, idx) => `Turn ${idx + 1} [${t.q.skill} | ${t.bank.difficulty}]: ${t.q.prompt}\nCandidate said:\n${untrusted(t.answer)}`).join("\n\n")}\n\n`
        : "";
      const upcoming = i + 1 < picked.length ? picked[i + 1] : null;
      const d = await generate(
        `${projectContext}${priorTurns}Current Question [${bank.difficulty} · ${bank.skill}]: ${current.prompt}
Reference answer: ${bank.idealAnswer}
Expected concepts: ${bank.keywords.join(", ")}
ML Pre-Scorer Signal (Ridge Regression, R2=0.85): predictedScore=${ml.score}/100 (tfidfSim=${ml.tfidfSimilarity}, keywordHit=${ml.keywordHitRate}, reasoningDensity=${ml.reasoningDensity}, lengthRatio=${ml.lengthRatio})
Upcoming next question: ${upcoming ? `[${upcoming.difficulty} · ${upcoming.skill}] ${upcoming.prompt}` : "None (last question)"}
Candidate's latest answer (${body.mode}):
${untrusted(body.answer)}

Act like a sharp, conversational human interviewer reacting directly to what the candidate just claimed.
1. Follow-up (${current.isFollowUp ? "already on a follow-up, MUST set needsFollowUp=false" : "set needsFollowUp=true only if shallow, partly wrong, or raises an interesting claim worth probing"}): write ONE short natural follow-up question referencing their specific claim.
2. Adaptive progression for the NEXT question:
   - Set "step_down" if ML predictedScore < 35 on a medium/hard question and the upcoming question is medium/hard so we reinforce fundamentals.
   - Set "step_up" if ML predictedScore >= 75 and the candidate nailed the easy/medium question with clear reasoning, so we challenge them at the next difficulty tier.
   - Otherwise set "keep".`,
        z.object({
          needsFollowUp: z.boolean(),
          followUp: z.string(),
          progression: z.enum(["keep", "step_down", "step_up"]),
        }),
      );
      if (!current.isFollowUp && d.needsFollowUp) followUp = d.followUp.trim() || bank.followUp;
      progression = d.progression;
    } else if (bank.difficulty !== "easy") {
      // Skipped a medium/hard question -> step down next slot if possible.
      progression = "step_down";
    }

    let next: Question | null;
    if (followUp) {
      next = toQuestion(bank, i + 1, picked.length, followUp);
    } else {
      i++;
      if (i < picked.length && progression !== "keep" && !s.projectOverview) {
        picked = adaptNextQuestion(picked, i, progression, bank, s.role, ml.score, false);
      }
      next = i < picked.length ? toQuestion(picked[i], i + 1, picked.length) : null;
    }

    await db
      .update(sessions)
      .set({
        pickedQuestions: picked,
        turns: [...s.turns, { q: current, answer: body.answer, bank }],
        currentIndex: i,
        currentQuestion: next,
        status: next ? "in_progress" : "completed",
        updatedAt: new Date(),
      })
      .where(eq(sessions.id, id));
    const out: AnswerResponse = { done: !next, next };
    res.json(out);
  } finally {
    busy.delete(id);
  }
});

const score = z.number().min(0).max(100);
const Graded = z.object({
  summary: z.string(),
  reviews: z.array(z.object({ questionId: z.string(), technical: score, depth: score, clarity: score, problemSolving: score, feedback: z.string(), idealAnswer: z.string() })),
});

app.post("/api/v1/sessions/:id/report", async (req, res) => {
  const s = await getSession(req);
  if (!s.turns.length) throw new HttpError(409, "NO_ANSWERS", "Answer at least one question first.");
  const saved = await findReport(s.id);
  if (saved && !s.currentQuestion) return void res.json(saved);

  const transcript = s.turns.map((t) => `questionId: ${t.q.id}\nQuestion: ${t.q.prompt}\nReference: ${t.bank.idealAnswer}\nExpected concepts: ${t.bank.keywords.join(", ")}\nAnswer:\n${untrusted(t.answer)}`).join("\n\n");
  const graded = await generate(
    `Grade every answer from a ${s.difficulty} ${ROLES[s.role].label} interview. Scores are 0-100. Blank or off-topic answers score near 0.
Code is not executed; review it by reading. For each, give specific feedback and a strong ideal answer to that exact question. Return one review per questionId.\n\n${transcript}`,
    Graded,
  );

  const questions = s.turns.map((t) => {
    const r = graded.reviews.find((x) => x.questionId === t.q.id);
    if (!r) throw new HttpError(502, "INCOMPLETE_GRADING", "The model skipped a question. Retry.");
    const keywordHitRate = Math.round((t.bank.keywords.filter((k) => findEvidence(t.answer, [k])).length / (t.bank.keywords.length || 1)) * 100);
    const scores = { technical: r.technical, depth: r.depth, clarity: r.clarity, problemSolving: r.problemSolving };
    return { questionId: t.q.id, prompt: t.q.prompt, skill: t.q.skill, isFollowUp: t.q.isFollowUp, answer: t.answer, keywordHitRate, scores, score: overallOf(scores), feedback: r.feedback, idealAnswer: r.idealAnswer };
  });
  const dim = (k: "technical" | "depth" | "clarity" | "problemSolving") => average(questions.map((q) => q.scores[k]));
  const scores = { technical: dim("technical"), depth: dim("depth"), clarity: dim("clarity"), problemSolving: dim("problemSolving") };
  const low = questions.filter((q) => q.score < 65).sort((a, b) => a.score - b.score).map((q) => q.skill);
  const weakSkills = [...new Set([...low, ...s.missingSkills])];

  const row = { sessionId: s.id, role: s.role, difficulty: s.difficulty, overall: overallOf(scores), scores, summary: graded.summary, questions, weakSkills, roadmap: buildRoadmap(s.role, weakSkills) };
  await db.insert(reports).values(row).onConflictDoUpdate({ target: reports.sessionId, set: row });
  await db.update(sessions).set({ status: "completed", updatedAt: new Date() }).where(eq(sessions.id, s.id));
  res.json({ engine: "gemini", ...row });
});

async function findReport(id: string) {
  const [r] = await db.select().from(reports).where(eq(reports.sessionId, id));
  return r ? { engine: "gemini" as const, ...r } : null;
}

app.get("/api/v1/sessions/:id/report", async (req, res) => {
  const r = await findReport(String(req.params.id));
  if (!r) throw new HttpError(404, "REPORT_NOT_FOUND", "No saved report for this session.");
  res.json(r);
});

app.get("/api/v1/sessions", async (_req, res) => {
  res.json(await db.select({ id: sessions.id, role: sessions.role, difficulty: sessions.difficulty, status: sessions.status, createdAt: sessions.createdAt, overall: reports.overall, scores: reports.scores, weakSkills: reports.weakSkills })
    .from(sessions).leftJoin(reports, eq(reports.sessionId, sessions.id)).orderBy(desc(sessions.createdAt)).limit(20));
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const [status, code, message] =
    err instanceof HttpError ? [err.status, err.code, err.message]
    : (err as { type?: string }).type?.startsWith("entity.") ? [(err as { status: number }).status, "BAD_REQUEST", "Malformed or oversized request body."]
    : err instanceof z.ZodError ? [400, "BAD_REQUEST", err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")]
    : [502, "UPSTREAM_ERROR", "The AI service failed. Please retry."];
  if (status >= 500) console.error(err);
  res.status(status).json({ error: { code, message } });
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => console.log(`API on :${port}${process.env.GEMINI_API_KEY ? "" : " (WARNING: GEMINI_API_KEY is not set)"}`));
