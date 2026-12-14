// Offline engine: keyword heuristics, no AI. Lets the whole UI run without a backend.
import { BANK, average, buildRoadmap, findEvidence, flattenComponents, overallOf, pickQuestions, requiredSkills, toQuestion, type BankQuestion } from "@shared/logic";
import type { AnalyzeProjectRequest, AnalyzeRequest, AnswerRequest, AnswerResponse, CreateSessionRequest, CreateSessionResponse, ProjectAnalysis, ProjectComponents, Question, Report, Role, Scores, SkillGap } from "@shared/types";
import { load, save } from "./store";

interface MockSession { id: string; role: Role; difficulty: CreateSessionRequest["difficulty"]; missing: string[]; customBank?: BankQuestion[]; ids: string[]; i: number; current: Question | null; turns: { q: Question; answer: string }[] }

export function analyze({ resumeText, role, jobDescription }: AnalyzeRequest): SkillGap {
  const skills = requiredSkills(role, jobDescription);
  const matched: SkillGap["matched"] = [], missing: SkillGap["missing"] = [];
  skills.forEach((s, i) => {
    const evidence = findEvidence(resumeText, s.aliases);
    if (evidence) matched.push({ skill: s.skill, evidence });
    else missing.push({ skill: s.skill, priority: i < 3 ? "high" : "medium" });
  });
  const suggestions: string[] = [];
  if (!/\d+\s?(%|\+|x\b|users|ms\b|requests)/i.test(resumeText)) suggestions.push("Add measurable results to project bullets (users, latency, % improvement).");
  if (!/github\.com|gitlab\.com|https?:\/\//i.test(resumeText)) suggestions.push("Link your GitHub and at least one live demo.");
  if (missing.length) suggestions.push(`Build or document work that shows ${missing.slice(0, 2).map((m) => m.skill).join(" and ")}, only if you have actually done it.`);
  return {
    engine: "mock",
    matchScore: Math.round((matched.length / skills.length) * 100),
    semanticScore: null,
    matched, partial: [], missing,
    summary: `${matched.length} of ${skills.length} target skills are named in the resume.`,
    suggestions,
  };
}

const bankOf = (q: Question, custom?: BankQuestion[]) => [...(custom ?? []), ...BANK].find((b) => b.id === q.id.replace(/:f$/, ""))!;

function coverage(answer: string, q: BankQuestion) {
  const a = answer.toLowerCase();
  return q.keywords.filter((k) => k.split("|").some((alt) => a.includes(alt))).length / q.keywords.length;
}

function extractMatches(text: string, re: RegExp): string[] {
  return [...new Set((text.match(re) ?? []).map((s) => s.trim()))];
}

export function analyzeProject({ projectText, role }: AnalyzeProjectRequest): ProjectAnalysis {
  const pkgName = projectText.match(/"name"\s*:\s*"([^"]{2,40})"/)?.[1];
  const heading = projectText.match(/^#\s+([^\n]{2,50})/m)?.[1]?.replace(/[*_`]/g, "").trim();
  const projectName = pkgName || heading || "Your Project";

  const components: ProjectComponents = {
    frontend: extractMatches(projectText, /\b(Next\.js|React Three Fiber|Three\.js|React|TypeScript|Tailwind|Vite|Vue|Svelte)\b/gi),
    backend: extractMatches(projectText, /\b(Express|Node\.js|FastAPI|Flask|Django|NestJS|Python|Go|TypeScript)\b/gi),
    database: extractMatches(projectText, /\b(PostgreSQL|Postgres|Neon|Drizzle ORM|Drizzle|Prisma|MongoDB|Redis|SQLite|Supabase|pgvector)\b/gi),
    aiml: extractMatches(projectText, /\b(Gemini|OpenAI|Anthropic|LangChain|PyTorch|TensorFlow|RAG|Embeddings?)\b/gi),
    apis: extractMatches(projectText, /\b(REST|GraphQL|WebSocket|Web Speech API|OAuth|JWT|Stripe|gRPC)\b/gi),
  };
  const all = flattenComponents(components);
  const hasAi = components.aiml.length > 0;
  return {
    engine: "mock",
    projectName,
    components,
    differentiationAngle: hasAi
      ? `Combines ${all.slice(0, 3).join(", ") || "custom logic"} into a guided workflow rather than a single prompt-response box.`
      : `Integrates ${all.slice(0, 3).join(", ") || "full-stack layers"} for an end-to-end user workflow.`,
    risksAndTradeoffs: [
      hasAi
        ? "LLM API latency and rate limits under concurrent users (requires timeouts, retries, or fallback paths)."
        : "Database and API latency spikes under 10x concurrent traffic.",
      "Schema/validation drift between frontend payloads, backend handlers, and persisted records.",
      "Cold starts, partial failures, or stale client state during multi-step user flows.",
    ],
    summary: `${projectName} spans ${all.slice(0, 4).join(", ") || "application layers"}${role ? ` (${role} stack)` : ""}.`,
  };
}

function buildProjectQuestions(overview: string, role: Role, difficulty: CreateSessionRequest["difficulty"], analysis?: ProjectAnalysis): BankQuestion[] {
  const parsed = analysis ?? analyzeProject({ projectText: overview, role });
  const flat = flattenComponents(parsed.components);
  const techA = flat[0] ?? "your primary framework";
  const techB = flat[1] ?? "your data layer";

  return [
    {
      id: "proj-walk-1",
      role, difficulty: "easy", skill: "Product & Motivation", type: "verbal",
      prompt: `Why did you build ${parsed.projectName}, and what problem does it solve?`,
      idealAnswer: "Explain the concrete user pain point, why existing tools fell short, and what measurable outcome the project achieves.",
      keywords: ["problem", "user|workflow", "because|built", "impact|solve"],
      followUp: "If you had to cut half the features for an MVP, what would you keep and why?",
      selectionReason: `Project motivation & problem solved for ${parsed.projectName}`,
    },
    {
      id: "proj-walk-2",
      role, difficulty: "medium", skill: parsed.components.aiml.length ? "AI Differentiation" : "Product Differentiation", type: "verbal",
      prompt: parsed.components.aiml.length
        ? `How is ${parsed.projectName} different from just using a regular AI model or basic wrapper?`
        : `How is ${parsed.projectName} different from a standard template or off-the-shelf CRUD app?`,
      idealAnswer: "Highlight domain-specific workflow, state/memory, structured evaluation, grounding data, or custom architecture beyond thin API calls.",
      keywords: ["workflow|pipeline", "data|ground|context", "state|schema", "evaluat|validat"],
      followUp: "Which piece of that logic was hardest to get right in practice?",
      selectionReason: `Probes differentiation beyond a basic wrapper`,
    },
    {
      id: "proj-walk-3",
      role, difficulty: "medium", skill: "Architecture & Data Flow", type: "verbal",
      prompt: `Walk me through how requests and data flow through ${parsed.projectName} across ${flat.slice(0, 3).join(", ") || "your components"}.`,
      idealAnswer: "Trace client input, API/backend validation, database/model calls, and response handling end to end.",
      keywords: ["request|flow", "api|endpoint", "database|state", "response"],
      followUp: "Where is the tightest coupling in that data flow?",
      selectionReason: `Traces end-to-end architecture across ${parsed.projectName}`,
    },
    {
      id: "proj-walk-4",
      role, difficulty: "hard", skill: "Stack Trade-offs", type: "verbal",
      prompt: `You paired ${techA} with ${techB} in ${parsed.projectName}. Why choose that trade-off over alternatives, and where does it limit you?`,
      idealAnswer: `Discuss concrete trade-offs between ${techA} and ${techB}, developer velocity vs runtime constraints, and what alternative you rejected.`,
      keywords: ["trade-off|tradeoff|because", "alternative|instead", "scale|latency|type", "limit|friction"],
      followUp: "What would force you to migrate away from that choice?",
      selectionReason: `Challenges stack trade-offs (${techA} & ${techB})`,
    },
    {
      id: "proj-walk-5",
      role, difficulty: "hard", skill: "Scaling & Failure Modes", type: "verbal",
      prompt: `Looking at ${parsed.projectName}, a key risk is: ${parsed.risksAndTradeoffs[0].replace(/\.$/, "")}. How would you handle that bottleneck or failure in production?`,
      idealAnswer: "Discuss timeouts, retries with backoff, caching, rate limiting, graceful degradation, and observability.",
      keywords: ["timeout|retry", "cache|queue", "fallback|graceful", "monitor|log"],
      followUp: "How would you detect and test that failure mode before users hit it?",
      selectionReason: `Probes production failure mode in ${parsed.projectName}`,
    },
  ];
}

export function createSession(req: CreateSessionRequest): CreateSessionResponse {
  const role = req.role ?? "fullstack";
  let picked = pickQuestions(role, req.difficulty, req.mode === "resume" ? req.missingSkills : []);
  if (req.mode === "project" && req.projectOverview && req.projectOverview.trim().length >= 30) {
    picked = buildProjectQuestions(req.projectOverview, role, req.difficulty, req.projectAnalysis);
  }
  const s: MockSession = { id: `mock-${Date.now()}`, role, difficulty: req.difficulty, missing: req.mode === "resume" ? (req.missingSkills ?? []) : [], customBank: req.mode === "project" ? picked : [], ids: picked.map((q) => q.id), i: 0, current: toQuestion(picked[0], 1, picked.length), turns: [] };
  save("mock", s);
  return { sessionId: s.id, engine: "mock", question: s.current! };
}

function session(id: string) {
  const s = load<MockSession>("mock");
  if (!s || s.id !== id) throw new Error("This demo session has expired. Start a new interview.");
  return s;
}

export function answer(id: string, req: AnswerRequest): AnswerResponse {
  const s = session(id);
  if (!s.current || s.current.id !== req.questionId) throw new Error("That question is not awaiting an answer.");
  const bank = bankOf(s.current, s.customBank);
  const probe = !s.current.isFollowUp && req.answer.trim() !== "" && coverage(req.answer, bank) < 0.75;
  s.turns.push({ q: s.current, answer: req.answer });
  if (probe) s.current = toQuestion(bank, s.i + 1, s.ids.length, bank.followUp);
  else {
    s.i++;
    s.current = s.i < s.ids.length ? toQuestion([...(s.customBank ?? []), ...BANK].find((b) => b.id === s.ids[s.i])!, s.i + 1, s.ids.length) : null;
  }
  save("mock", s);
  return { done: !s.current, next: s.current };
}

function grade(text: string, combined: string, bank: BankQuestion): Scores {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (!words) return { technical: 0, depth: 0, clarity: 0, problemSolving: 0 };
  const c = coverage(combined, bank);
  const reasoning = (text.match(/\b(because|trade-?off|first|then|instead|otherwise|so that|if)\b/gi) ?? []).length;
  const sentences = text.split(/[.!?\n]+/).filter((x) => x.trim()).length || 1;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const effort = Math.min(1, words / 25); // very short answers cannot score well
  return {
    technical: clamp((10 + 90 * c) * (0.5 + 0.5 * effort)),
    depth: clamp(Math.min(60, (words / 90) * 60) + c * 40),
    clarity: clamp(85 * effort - Math.max(0, words / sentences - 28)),
    problemSolving: clamp(c * 65 + Math.min(35, reasoning * 9)),
  };
}

export function report(id: string): Report {
  const s = session(id);
  if (!s.turns.length) throw new Error("Answer at least one question first.");
  const questions = s.turns.map(({ q, answer }) => {
    const bank = bankOf(q, s.customBank);
    const combined = s.turns.filter((t) => bankOf(t.q, s.customBank).id === bank.id).map((t) => t.answer).join("\n");
    const scores = grade(answer, q.isFollowUp ? combined : answer, bank);
    const c = coverage(q.isFollowUp ? combined : answer, bank);
    const absent = bank.keywords.filter((k) => !k.split("|").some((alt) => combined.toLowerCase().includes(alt))).map((k) => k.split("|")[0].trim());
    const feedback = !answer.trim() ? "No answer given."
      : `Mentioned ${Math.round(c * 100)}% of the expected concepts.${absent.length ? ` Not covered: ${absent.join(", ")}.` : " All key terms present; now check you explained why, not only what."}`;
    return { questionId: q.id, prompt: q.prompt, skill: q.skill, isFollowUp: q.isFollowUp, answer, scores, score: overallOf(scores), feedback,
      idealAnswer: q.isFollowUp ? `Reference for the parent question: ${bank.idealAnswer}` : bank.idealAnswer };
  });
  const dim = (k: keyof Scores) => average(questions.map((q) => q.scores[k]));
  const scores = { technical: dim("technical"), depth: dim("depth"), clarity: dim("clarity"), problemSolving: dim("problemSolving") };
  const low = questions.filter((q) => q.score < 65).sort((a, b) => a.score - b.score).map((q) => q.skill);
  const weakSkills = [...new Set([...low, ...s.missing])];
  return { engine: "mock", role: s.role, difficulty: s.difficulty, overall: overallOf(scores), scores,
    summary: "Demo scoring: keyword coverage and length heuristics, not an AI judgement. Connect the backend for real evaluation.",
    questions, weakSkills, roadmap: buildRoadmap(s.role, weakSkills) };
}
