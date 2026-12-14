# Darpan: Your AI Interview Mirror

**Adaptive AI Mock Interviews · Resume Skill-Gap Analyzer · Live Project Architecture Defense**

Built for **SVC Buildathon 2026** — _Problem Statement 01: AI-Powered Education & Career Intelligence Platform_  
Repository: https://github.com/NaharVidulkar/Darpan

![Darpan Landing Page](docs/screenshots/landing.png)

## Overview

Most interview prep platforms rely on static flashcards or generic chat wrappers. **Darpan** (_meaning "Mirror"_) simulates a real technical interview loop by reading your **resume** or **`README.md` project architecture**, probing shallow answers with live follow-ups, and generating a **4-dimension rubric scorecard** paired with a **4-week personalized study roadmap**.

### Core Capabilities

- **3-Mode Adaptive Setup (`/setup`)**
  - **Resume Mode:** Extracts PDF/text resumes, runs hybrid keyword + semantic embedding skill-gap analysis, and targets weak areas.
  - **Project Walkthrough Mode:** Parses your `README.md` or codebase notes into stack layers, differentiation, and scaling risks—locking Target Role so every question stays 100% anchored to your project.
  - **Targeted Role Mode:** Focused practice across **Frontend**, **Backend**, **AI/ML**, and **Full-Stack** tracks (`Easy`, `Medium`, `Hard`).
- **3D Interactive Interview Room (`/interview`)**
  - Reactive **React Three Fiber** 3D AI orb that transitions across `IDLE`, `LISTENING`, `THINKING`, and `SPEAKING` states.
  - Live **Webcam & Microphone** toggles with non-blocking interviewer nudges if camera or mic are turned off.
  - **Voice, Text & Code Tabs:** Browser-native speech-to-text, editable transcripts, and an embedded **Monaco CodePad**.
- **Rubric Scorecard & Persistent History (`/report`, `/dashboard`)**
  - Grades every session across **Technical Accuracy**, **Depth**, **Clarity**, and **Problem-Solving** (0–100).
  - Generates a prioritized **4-week study roadmap** and persists all sessions/reports in **Neon PostgreSQL** via Drizzle ORM.

## Screenshots

### 1. Landing Page & 3D AI Orb

![Landing Page](docs/screenshots/landing.png)

### 2. Interview Setup — Resume Mode

![Setup Resume Mode](docs/screenshots/setup-resume.png)

### 3. Interview Setup — Project Walkthrough Mode (`README.md` Parsing)

![Setup Project Walkthrough Mode](docs/screenshots/setup-project.png)

### 4. Live Interview Room (Webcam & Mic Active)

![Live Interview Room](docs/screenshots/interview-live.png)

### 5. Live Interview Room — Speaking State & Camera/Mic Nudge

![Live Interview Room Nudge](docs/screenshots/interview-nudge.png)

### 6. Live Interview Room — Embedded Monaco Code Editor

![Live Interview Code Editor](docs/screenshots/interview-code.png)

## AI/ML Pipeline & Benchmarks

Darpan pairs **classical statistical ML** (for fast, reproducible pre-scoring and calibrated thresholds) with **Google Gemini Structured Outputs & Embeddings** (for semantic reasoning and rubric grading).

| Component                                             | Dataset / Scope                                                                                   | Measured Performance                                                          |
| :---------------------------------------------------- | :------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------- |
| **Question Bank (`data/questions.json`)**             | **339 curated questions** (24 core + 315 real questions from `landedjobs/ai-interview-questions`) | Standardized with `idealAnswer`, `keywords`, `followUp`, and `difficulty`     |
| **Ridge Regression Pre-Scorer (`ml/train_model.py`)** | **400 graded answers** (`320` train / `80` test across 4 quality tiers)                           | **Test R² = 0.8518** · **MAE = 10.24** · **RMSE = 12.13**                     |
| **Resume-Skill Threshold Calibration**                | **24 labeled resumes** across 4 role profiles                                                     | **F1 = 0.7467** (Precision `0.8485`, Recall `0.6667`) at `0.10` TF-IDF cutoff |
| **Hybrid Resume Scoring**                             | Exact alias coverage + 768-d Gemini embeddings                                                    | `0.4 × keywordCoverage + 0.6 × semanticScore`                                 |

## System Architecture

```text
Darpan/
├── frontend/             # Next.js 16 (App Router), React 19, Tailwind CSS, React Three Fiber, Monaco Editor
├── backend/              # Express + TypeScript API, Zod validation, Drizzle ORM, Gemini SDK (@google/genai)
├── shared/               # Unified TypeScript contracts (types.ts) & deterministic ranking/roadmap logic (logic.ts)
├── data/                 # questions.json (339 questions), roles.json (4 role skill taxonomies)
├── ml/                   # Pure-NumPy Ridge Regression trainer, graded_answers.json, prescorer_weights.json
└── docs/
    └── screenshots/      # Application UI screenshots referenced in README.md
```

### Tech Stack

- **Frontend & 3D:** Next.js 16.5.1, React 19, TypeScript, Tailwind CSS, Framer Motion, Three.js (`@react-three/fiber`, `@react-three/drei`), `@monaco-editor/react`, `pdfjs-dist`
- **Backend & Persistence:** Node.js, Express, TypeScript (`tsx`), Zod, Neon Serverless PostgreSQL, Drizzle ORM (`drizzle-orm`, `drizzle-kit`)
- **AI & ML:** Google Gemini API (`@google/genai` — Structured JSON Outputs & `embedContent`), Python 3 + NumPy
- **Browser APIs:** Web Speech API (`SpeechRecognition`, `speechSynthesis`), MediaDevices API (`getUserMedia`)

## Quick Start

### Prerequisites

- **Node.js 20.9+** (tested on Node 22)
- **Google Gemini API Key** (Google AI Studio: https://aistudio.google.com/)
- **Neon PostgreSQL Database URL** (Neon: https://neon.tech/)

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
```

Update `backend/.env` with your credentials:

```env
GEMINI_API_KEY=your_gemini_api_key_here
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
PORT=8080
CORS_ORIGIN=http://localhost:3000
```

Push the Drizzle schema to Neon PostgreSQL and start the API server:

```bash
npm run db:push
npm run dev        # Runs on http://localhost:8080
```

### 2. Frontend Setup

```bash
cd ../frontend
npm install
```

Create `frontend/.env.local` (**important on Windows:** save as UTF-8 **without BOM** so Next.js reads it properly):

```env
NEXT_PUBLIC_API_URL=http://localhost:8080
```

Start the frontend:

```bash
npm run dev        # Runs on http://localhost:3000
```

### 3. (Optional) Retrain the ML Pre-Scorer

```bash
cd ../ml
python3 train_model.py
```

## API Endpoints

| Method | Endpoint                       | Description                                                             |
| :----- | :----------------------------- | :---------------------------------------------------------------------- |
| `GET`  | `/api/v1/health`               | Service health check                                                    |
| `POST` | `/api/v1/resume/analyze`       | Hybrid keyword + embedding resume skill-gap analysis                    |
| `POST` | `/api/v1/project/analyze`      | Parses `README.md` / codebase notes into stack, differentiation & risks |
| `POST` | `/api/v1/sessions`             | Creates a persisted interview session in Neon PostgreSQL                |
| `POST` | `/api/v1/sessions/:id/answers` | Evaluates an answer and returns an adaptive follow-up or next question  |
| `POST` | `/api/v1/sessions/:id/report`  | Grades the full transcript, saves the report & 4-week roadmap           |
| `GET`  | `/api/v1/sessions/:id/report`  | Retrieves a saved session report                                        |
| `GET`  | `/api/v1/sessions`             | Lists recent interview sessions for `/dashboard`                        |

## Deployment

- **Frontend (Vercel):** Set root directory to `frontend`, enable _"Include files outside the root directory"_ (for `shared/`), and configure `NEXT_PUBLIC_API_URL`.
- **Backend (Render / Railway / Cloud Run):** Deploy the full repository (imports `shared/` and `data/`).
  - Build: `cd backend && npm ci`
  - Start: `cd backend && npm start`
  - Env vars: `GEMINI_API_KEY`, `DATABASE_URL`, `CORS_ORIGIN`

## Pre-Push Security Check

Before pushing to GitHub, verify no real `.env` files are tracked:

```bash
git ls-files | grep -F .env
# Should list only .env.example files
```

---

Built by **Nahar Sudhakar Vidulkar** for **SVC Buildathon 2026**
