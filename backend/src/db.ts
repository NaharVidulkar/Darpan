import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { ProjectAnalysis, Question, Report, RoadmapWeek, Scores } from "../../shared/types";
import type { BankQuestion } from "../../shared/logic";

export const sessions = pgTable("interview_sessions", {
  id: text("id").primaryKey(),
  candidateName: text("candidate_name"),
  role: text("role").$type<Report["role"]>().notNull(),
  difficulty: text("difficulty").$type<Report["difficulty"]>().notNull(),
  resumeText: text("resume_text").notNull(),
  projectOverview: text("project_overview").default("").notNull(),
  projectAnalysis: jsonb("project_analysis").$type<ProjectAnalysis | null>(),
  missingSkills: jsonb("missing_skills").$type<string[]>().notNull(),
  pickedQuestions: jsonb("picked_questions").$type<BankQuestion[]>().notNull(),
  currentIndex: integer("current_index").notNull(),
  currentQuestion: jsonb("current_question").$type<Question>(),
  turns: jsonb("turns").$type<{ q: Question; answer: string; bank: BankQuestion }[]>().notNull(),
  status: text("status").$type<"in_progress" | "completed">().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export const reports = pgTable("interview_reports", {
  sessionId: text("session_id").primaryKey().references(() => sessions.id),
  role: text("role").$type<Report["role"]>().notNull(),
  difficulty: text("difficulty").$type<Report["difficulty"]>().notNull(),
  overall: integer("overall").notNull(),
  scores: jsonb("scores").$type<Scores>().notNull(),
  summary: text("summary").notNull(),
  questions: jsonb("questions").$type<Report["questions"]>().notNull(),
  weakSkills: jsonb("weak_skills").$type<string[]>().notNull(),
  roadmap: jsonb("roadmap").$type<RoadmapWeek[]>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const db = drizzle(neon(process.env.DATABASE_URL!));
