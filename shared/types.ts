// API contract shared by frontend and backend. Keep docs/API.md in sync.
export type Role = "frontend" | "backend" | "aiml" | "fullstack";
export type Difficulty = "easy" | "medium" | "hard";
export type Engine = "gemini" | "mock";
export type AnswerMode = "voice" | "text" | "code";
export type InterviewMode = "resume" | "project" | "role";

export interface AnalyzeRequest { resumeText: string; role: Role; jobDescription?: string }
export interface ProjectComponents {
  frontend: string[];
  backend: string[];
  database: string[];
  aiml: string[];
  apis: string[];
}
export interface AnalyzeProjectRequest { projectText: string; role?: Role }
export interface ProjectAnalysis {
  engine: Engine;
  projectName: string;
  components: ProjectComponents;
  differentiationAngle: string;
  risksAndTradeoffs: string[];
  summary: string;
}
export interface SkillGap {
  engine: Engine;
  matchScore: number;            // 0-100
  semanticScore: number | null;  // embeddings only; null in mock mode
  matched: { skill: string; evidence: string }[];
  partial: { skill: string; evidence: string }[];
  missing: { skill: string; priority: "high" | "medium" }[];
  summary: string;
  suggestions: string[];
}

export interface Question {
  id: string;
  index: number;       // 1-based main question number
  total: number;
  prompt: string;
  type: "verbal" | "code";
  skill: string;
  difficulty: Difficulty;
  selectionReason?: string;
  starterCode?: string;
  isFollowUp: boolean;
}

export interface CreateSessionRequest { mode: InterviewMode; role?: Role; difficulty: Difficulty; resumeText?: string; missingSkills?: string[]; projectOverview?: string; projectAnalysis?: ProjectAnalysis }
export interface CreateSessionResponse { sessionId: string; engine: Engine; question: Question }

export interface AnswerRequest { questionId: string; answer: string; mode: AnswerMode; language?: string; durationSec: number }
export interface AnswerResponse { done: boolean; next: Question | null }

export interface Scores { technical: number; depth: number; clarity: number; problemSolving: number } // each 0-100

export interface QuestionReview {
  questionId: string;
  prompt: string;
  skill: string;
  isFollowUp: boolean;
  answer: string;
  score: number;
  scores: Scores;
  keywordHitRate?: number; feedback: string;
  idealAnswer: string;
}

export interface RoadmapWeek { week: number; focus: string; goals: string[]; resource: { title: string; url: string }; project: string }

export interface Report {
  engine: Engine;
  role: Role;
  difficulty: Difficulty;
  overall: number;
  scores: Scores;
  summary: string;
  questions: QuestionReview[];
  weakSkills: string[];
  roadmap: RoadmapWeek[];
}

export interface ApiError { error: { code: string; message: string } }

export interface SessionSummary { id: string; role: Role; difficulty: Difficulty; status: "in_progress" | "completed"; createdAt: string; overall: number | null; scores: Scores | null; weakSkills: string[] | null }
