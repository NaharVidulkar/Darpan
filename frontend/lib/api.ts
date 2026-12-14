import type { AnalyzeProjectRequest, AnalyzeRequest, AnswerRequest, AnswerResponse, ApiError, CreateSessionRequest, CreateSessionResponse, ProjectAnalysis, Report, SessionSummary, SkillGap } from "@shared/types";
import * as mock from "./mock";

const BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
export const hasBackend = !!BASE;

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const e = (await res.json().catch(() => null)) as ApiError | null;
    throw new Error(e?.error.message ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

/** Fallback happens only when STARTING something. A live session never silently switches to mock scoring. */
async function withFallback<T>(live: () => Promise<T>, offline: () => T): Promise<{ data: T; notice?: string }> {
  if (!BASE) return { data: offline() };
  try { return { data: await live() }; }
  catch (e) { return { data: offline(), notice: `Backend unavailable (${(e as Error).message}). Using demo mode.` }; }
}

export const analyzeResume = (r: AnalyzeRequest) => withFallback(() => post<SkillGap>("/resume/analyze", r), () => mock.analyze(r));
export const analyzeProject = (r: AnalyzeProjectRequest) => withFallback(() => post<ProjectAnalysis>("/project/analyze", r), () => mock.analyzeProject(r));
export async function createSession(r: CreateSessionRequest): Promise<{ data: CreateSessionResponse; notice?: string }> {
  if (r.mode === "project") {
    if (!BASE) throw new Error("Backend not connected (NEXT_PUBLIC_API_URL is unset). Project mode requires the backend API.");
    return { data: await post<CreateSessionResponse>("/sessions", r) };
  }
  return withFallback(() => post<CreateSessionResponse>("/sessions", r), () => mock.createSession(r));
}

const isMock = (id: string) => id.startsWith("mock-");
const pause = () => new Promise((r) => setTimeout(r, 900)); // lets the "thinking" state show in demo mode

export async function submitAnswer(id: string, r: AnswerRequest): Promise<AnswerResponse> {
  if (!isMock(id)) return post(`/sessions/${id}/answers`, r);
  await pause();
  return mock.answer(id, r);
}
export async function getReport(id: string): Promise<Report> {
  if (!isMock(id)) return post(`/sessions/${id}/report`, {});
  await pause();
  const report = mock.report(id);
  try { localStorage.setItem("iq.history", JSON.stringify([{ id, report, createdAt: new Date().toISOString() }, ...history().filter((h) => h.id !== id)].slice(0, 20))); } catch {}
  return report;
}

type Saved = { id: string; report: Report; createdAt: string };
function history(): Saved[] {
  try { return JSON.parse(localStorage.getItem("iq.history") ?? "[]") as Saved[]; } catch { return []; }
}
async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/api/v1${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json() as Promise<T>;
}
export const listSessions = () => withFallback(() => get<SessionSummary[]>("/sessions"), () => history().map(({ id, report: r, createdAt }): SessionSummary => ({ id, createdAt, status: "completed", role: r.role, difficulty: r.difficulty, overall: r.overall, scores: r.scores, weakSkills: r.weakSkills })));
export async function getSavedReport(id: string): Promise<Report> {
  if (!isMock(id)) return get(`/sessions/${id}/report`);
  const saved = history().find((h) => h.id === id);
  if (!saved) throw new Error("That demo report is not saved in this browser.");
  return saved.report;
}
