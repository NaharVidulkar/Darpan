// Deterministic logic used by BOTH the browser mock and the server.
import questionsJson from "../data/questions.json";
import rolesJson from "../data/roles.json";
import type { Difficulty, ProjectComponents, Question, Role, RoadmapWeek, Scores } from "./types";

export interface BankQuestion {
  id: string; role: string; difficulty: string; skill: string; type: string; prompt: string;
  idealAnswer: string; keywords: string[]; followUp: string; starterCode?: string; selectionReason?: string;
}
export interface RoleSkill {
  skill: string; aliases: string[]; requirement: string; resource: { title: string; url: string };
  goals: string[]; project: string;
}
export const BANK = questionsJson as BankQuestion[];
export const ROLES = rolesJson as Record<Role, { label: string; skills: RoleSkill[] }>;
export const QUESTIONS_PER_SESSION = 7;

export const DIFFICULTY_RAMPS: Record<Difficulty, { easy: number; medium: number; hard: number }> = {
  easy: { easy: 4, medium: 2, hard: 1 },
  medium: { easy: 2, medium: 3, hard: 2 },
  hard: { easy: 1, medium: 2, hard: 4 },
};

const LEVELS: Difficulty[] = ["easy", "medium", "hard"];

/** Deterministic, non-random 7-question selection ordered easy -> medium -> hard. */
export function pickQuestions(
  role: Role,
  difficulty: Difficulty,
  missing: string[] = [],
  excludeIds: string[] = [],
): BankQuestion[] {
  const excluded = new Set(excludeIds);
  const missingSet = new Set(missing);
  const ramp = DIFFICULTY_RAMPS[difficulty];
  const pool = BANK.filter((q) => q.role === role);

  const usedSkills = new Map<string, number>();
  const usedIds = new Set<string>();
  const picked: BankQuestion[] = [];

  const scoreCandidate = (q: BankQuestion) => {
    let score = 0;
    if (!excluded.has(q.id)) score += 1000;
    if (missingSet.has(q.skill)) score += 50;
    const skillCount = usedSkills.get(q.skill) ?? 0;
    score -= skillCount * 15; // promote skill diversity deterministically
    return score;
  };

  for (const tier of LEVELS) {
    const need = ramp[tier];
    const tierPool = pool.filter((q) => q.difficulty === tier);
    for (let k = 0; k < need; k++) {
      const remaining = tierPool.filter((q) => !usedIds.has(q.id));
      if (!remaining.length) break;
      remaining.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      const chosen = remaining[0];
      usedIds.add(chosen.id);
      usedSkills.set(chosen.skill, (usedSkills.get(chosen.skill) ?? 0) + 1);
      picked.push({
        ...chosen,
        selectionReason: chosen.selectionReason ?? (missingSet.has(chosen.skill)
          ? `Targets gap skill: ${chosen.skill}`
          : `${ROLES[role].label} ${tier} progression (${chosen.skill})`),
      });
    }
  }

  // Fallback fill if any tier had fewer candidates than requested.
  if (picked.length < QUESTIONS_PER_SESSION) {
    const rest = pool.filter((q) => !usedIds.has(q.id)).sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    for (const q of rest) {
      if (picked.length >= QUESTIONS_PER_SESSION) break;
      usedIds.add(q.id);
      picked.push({ ...q, selectionReason: q.selectionReason ?? `${ROLES[role].label} ${q.difficulty} (${q.skill})` });
    }
    picked.sort((a, b) => LEVELS.indexOf(a.difficulty as Difficulty) - LEVELS.indexOf(b.difficulty as Difficulty));
  }

  // Ensure at least one coding question when available in the role pool.
  if (!picked.some((q) => q.type === "code")) {
    const code = pool.filter((q) => q.type === "code" && !usedIds.has(q.id)).sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
    if (code) {
      let replaceIdx = -1;
      for (let j = picked.length - 1; j >= 0; j--) {
        if (picked[j].difficulty === code.difficulty) { replaceIdx = j; break; }
      }
      const idx = replaceIdx >= 0 ? replaceIdx : picked.length - 1;
      picked[idx] = {
        ...code,
        selectionReason: missingSet.has(code.skill)
          ? `Hands-on coding on gap skill: ${code.skill}`
          : `Hands-on ${ROLES[role].label} coding (${code.skill})`,
      };
    }
  }

  return picked;
}

/** Grouped candidate shortlist for Gemini structured selection, excluding recently asked IDs first. */
export function shortlistByDifficulty(
  role: Role,
  missing: string[] = [],
  excludeIds: string[] = [],
  perTier = 10,
): Record<Difficulty, BankQuestion[]> {
  const excluded = new Set(excludeIds);
  const missingSet = new Set(missing);
  const rank = (a: BankQuestion, b: BankQuestion) => {
    const aScore = (excluded.has(a.id) ? 0 : 1000) + (missingSet.has(a.skill) ? 50 : 0) + (a.type === "code" ? 10 : 0);
    const bScore = (excluded.has(b.id) ? 0 : 1000) + (missingSet.has(b.skill) ? 50 : 0) + (b.type === "code" ? 10 : 0);
    return bScore - aScore;
  };
  const rolePool = BANK.filter((q) => q.role === role);
  const out: Record<Difficulty, BankQuestion[]> = { easy: [], medium: [], hard: [] };
  for (const tier of LEVELS) {
    const tierQs = rolePool.filter((q) => q.difficulty === tier).sort(rank);
    const fresh = tierQs.filter((q) => !excluded.has(q.id));
    out[tier] = (fresh.length >= 4 ? fresh : tierQs).slice(0, perTier);
  }
  return out;
}

export const toQuestion = (q: BankQuestion, index: number, total: number, followUp?: string): Question => ({
  id: followUp ? `${q.id}:f` : q.id,
  index, total,
  prompt: followUp ?? q.prompt,
  type: followUp ? "verbal" : (q.type as "verbal" | "code"),
  skill: q.skill,
  difficulty: (LEVELS.includes(q.difficulty as Difficulty) ? q.difficulty : "medium") as Difficulty,
  selectionReason: q.selectionReason,
  starterCode: followUp ? undefined : q.starterCode,
  isFollowUp: !!followUp,
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** First resume line mentioning any alias as a whole word. */
export function findEvidence(text: string, aliases: string[]): string | null {
  const patterns = aliases.map((a) => new RegExp(`(^|[^a-z0-9])${escape(a)}(s|es)?($|[^a-z0-9])`, "i"));
  const line = text.split(/\n|(?<=\.)\s/).find((l) => patterns.some((p) => p.test(l)));
  return line ? line.trim().slice(0, 160) : null;
}

/** Skills a job description asks for; falls back to the whole role profile. */
export function requiredSkills(role: Role, jd?: string): RoleSkill[] {
  const all = ROLES[role].skills;
  if (!jd?.trim()) return all;
  const inJd = all.filter((s) => findEvidence(jd, s.aliases));
  return inJd.length >= 3 ? inJd : all;
}

export const average = (ns: number[]) => (ns.length ? Math.round(ns.reduce((a, b) => a + b, 0) / ns.length) : 0);
export const overallOf = (s: Scores) => Math.round(s.technical * 0.4 + s.depth * 0.2 + s.clarity * 0.15 + s.problemSolving * 0.25);

/** Four weeks, weakest skills first. Resource links come only from the curated dataset. */
export function buildRoadmap(role: Role, weak: string[]): RoadmapWeek[] {
  const skills = ROLES[role].skills;
  const ordered = [...new Set([...weak, ...skills.map((s) => s.skill)])]
    .map((n) => skills.find((s) => s.skill === n))
    .filter((s): s is RoleSkill => !!s)
    .slice(0, 4);
  return ordered.map((s, i) => ({ week: i + 1, focus: s.skill, goals: s.goals, resource: s.resource, project: s.project }));
}

const LAYER_SKILLS: Record<keyof ProjectComponents, string[]> = {
  frontend: ["React", "JavaScript", "CSS", "Performance", "System Design"],
  backend: ["HTTP & REST", "Concurrency", "System Design", "Authentication", "Security", "Python"],
  database: ["SQL", "Data Structures", "Concurrency", "System Design"],
  aiml: ["LLMs & Embeddings", "LLMs & ML Systems", "ML & LLM Concepts", "ML Fundamentals", "Model Evaluation", "Product & AI Engineering", "Python"],
  apis: ["HTTP & REST", "Authentication", "Security", "System Design", "Product & AI Engineering"],
};

const TECH_EXPANSIONS: [RegExp, string[]][] = [
  [/\b(postgres|postgresql|mysql|sqlite|sql|drizzle|prisma|typeorm|neon|supabase)\b/i, ["sql", "database", "index", "transaction", "query", "schema"]],
  [/\b(react|next\.?js|vue|svelte|angular|three\.?js|tailwind)\b/i, ["react", "javascript", "dom", "render", "state", "performance", "ssr"]],
  [/\b(node|express|fastify|nest|fastapi|flask|django|go|spring)\b/i, ["http", "rest", "api", "latency", "concurrency", "middleware", "rate"]],
  [/\b(redis|memcached|kafka|rabbitmq|bull|queue|worker|pubsub|websocket|socket\.io)\b/i, ["cache", "queue", "websocket", "backoff", "concurrency", "throughput", "latency"]],
  [/\b(gemini|openai|anthropic|claude|gpt|llm|langchain|rag|vector|embedding|pinecone|pgvector|hugging\s?face|pytorch|tensorflow|ml)\b/i, ["llm", "embedding", "prompt", "token", "chunk", "similarity", "hallucination", "eval", "latency", "context"]],
  [/\b(jwt|oauth|auth|clerk|auth0|session|rbac|cors|helmet|bcrypt)\b/i, ["auth", "token", "session", "security", "signature", "permission"]],
  [/\b(docker|kubernetes|aws|gcp|vercel|cloudflare|nginx|ci|cd)\b/i, ["scale", "deploy", "container", "cache", "timeout", "fallback"]],
];

export function flattenComponents(components: ProjectComponents): string[] {
  return [...new Set([
    ...components.frontend,
    ...components.backend,
    ...components.database,
    ...components.aiml,
    ...components.apis,
  ].map((s) => s.trim()).filter(Boolean))];
}

/** Retrieve top 3-5 matching questions/concepts from data/questions.json using keyword/skill overlap with detected components. */
export function matchProjectQuestions(
  components: ProjectComponents,
  projectOverview: string,
  role?: Role,
  difficulty?: Difficulty,
  limit = 5,
): BankQuestion[] {
  const rawTerms = flattenComponents(components);
  const corpus = `${rawTerms.join(" ")} ${projectOverview}`.toLowerCase();
  const terms = new Set<string>();
  for (const t of rawTerms) {
    const low = t.toLowerCase();
    terms.add(low);
    for (const part of low.split(/[\s/+(),.-]+/)) if (part.length >= 2) terms.add(part);
  }
  for (const [re, extra] of TECH_EXPANSIONS) {
    if (re.test(corpus)) extra.forEach((e) => terms.add(e));
  }

  const boostedSkills = new Set<string>();
  (Object.keys(LAYER_SKILLS) as (keyof ProjectComponents)[]).forEach((layer) => {
    if (components[layer]?.length) LAYER_SKILLS[layer].forEach((s) => boostedSkills.add(s));
  });

  const termList = [...terms];
  const scored = BANK.map((q) => {
    let score = 0;
    const skillLow = q.skill.toLowerCase();
    if (boostedSkills.has(q.skill)) score += 3;
    if (termList.some((t) => skillLow.includes(t) || t.includes(skillLow))) score += 4;

    for (const kw of q.keywords) {
      const alts = kw.toLowerCase().split("|").map((a) => a.trim()).filter(Boolean);
      if (alts.some((alt) => corpus.includes(alt) || termList.some((t) => t.includes(alt) || alt.includes(t)))) {
        score += 3;
      }
    }

    const hay = `${q.prompt} ${q.idealAnswer}`.toLowerCase();
    for (const t of rawTerms) {
      if (t.length >= 2 && hay.includes(t.toLowerCase())) score += 2.5;
    }

    if (q.type === "verbal") score += 0.5;
    if (role && q.role === role) score += 0.75;
    if (difficulty && q.difficulty === difficulty) score += 0.5;
    return { q, score };
  }).sort((a, b) => b.score - a.score);

  const picked: BankQuestion[] = [];
  const perSkill = new Map<string, number>();
  for (const item of scored) {
    if (picked.length >= limit) break;
    const count = perSkill.get(item.q.skill) ?? 0;
    if (count >= 2 && scored.some((s) => !picked.includes(s.q) && (perSkill.get(s.q.skill) ?? 0) < 2 && s.score > 2)) continue;
    picked.push(item.q);
    perSkill.set(item.q.skill, count + 1);
  }
  return picked;
}
