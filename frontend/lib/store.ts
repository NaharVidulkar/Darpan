import type { Difficulty, Engine, InterviewMode, Question, Role } from "@shared/types";

export interface Setup { mode: InterviewMode; resumeText: string; jobDescription: string; projectOverview: string; role: Role; difficulty: Difficulty }
export interface Live {
  sessionId: string; engine: Engine; role: Role; difficulty: Difficulty;
  question: Question | null; askedAt: number; startedAt: number;
  log: { question: Question; answer: string }[];
}

// sessionStorage survives refresh but not tab close; it can throw in private modes.
export function load<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(`iq.${key}`) ?? "null") as T | null; } catch { return null; }
}
export function save(key: string, value: unknown) {
  try { sessionStorage.setItem(`iq.${key}`, JSON.stringify(value)); } catch { /* keep going in memory */ }
}
