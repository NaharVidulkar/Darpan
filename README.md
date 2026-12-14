# Darpan

AI interview practice, resume skill-gap analysis and a personalised learning path.
SVC Buildathon 2026, Problem Statement 01: AI-Powered Education & Career Intelligence Platform.

## Run it

Needs Node 20.9+ (tested on 22).

```bash
# Frontend: works on its own in demo mode
cd frontend && npm install && npm run dev        # http://localhost:3000

# Backend: real Gemini analysis, follow-ups and grading
cd backend && npm install && cp .env.example .env   # add GEMINI_API_KEY
npm run dev                                       # http://localhost:8080
echo "NEXT_PUBLIC_API_URL=http://localhost:8080" > ../frontend/.env.local   # then restart the frontend
```

## Layout

```
frontend/   Next.js App Router UI (app/, components/, lib/)
backend/    Express API (src/server.ts, src/gemini.ts)
shared/     API types + logic used by both (question picking, keyword match, roadmap)
data/       questions.json (curated bank), roles.json (skills, resources)
docs/       ARCHITECTURE.md, API.md
```

## Demo mode vs live mode

| | Demo (no backend) | Live |
|---|---|---|
| Skill gap | keyword match | keyword match + Gemini embeddings + Gemini suggestions |
| Follow-ups | scripted, triggered by missing keywords | written by Gemini from your answer |
| Scoring | keyword/length heuristic (can be gamed) | Gemini, graded against a reference answer |

If the backend is unreachable when you **start**, the UI falls back to demo mode and says so.
A live session that fails midway shows a retry; it never silently switches to heuristic scores.

## Deploy

- **Frontend (Vercel):** root directory `frontend`, keep "include files outside the root directory" on, set `NEXT_PUBLIC_API_URL` before building.
- **Backend (Render, Railway, Cloud Run):** deploy the whole repo, since it imports `shared/` and `data/`.
  Build `cd backend && npm ci`, start `cd backend && npm start`. Set `GEMINI_API_KEY` and `CORS_ORIGIN`.
  Run **one instance**: sessions are in memory.

## Known limits

- The question bank is small: 24 questions, 4 roles, 2 per difficulty. A session takes 4, so it mixes in the nearest difficulty.
- Code answers are reviewed by reading them, not executed.
- Voice input needs Chrome or Edge; the browser's speech service processes the audio.
- In live mode, resume text and answers are sent to the Gemini API. Check the data terms of your API tier.
- The embedding similarity threshold is uncalibrated, and scores have not been validated against human interviewers.
- No accounts or database: history is lost when the tab closes.

## Database
Create a free Neon database, set `DATABASE_URL` in `backend/.env`, then run `cd backend && npm install && npm run db:push`.

## Before pushing
`git ls-files | grep -F .env` should list only `.env.example` files.
