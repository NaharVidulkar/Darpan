# Architecture

## Components

```mermaid
flowchart LR
  subgraph FE["Frontend: Next.js (browser)"]
    UI["Pages: Landing, Setup, Room, Scorecard"]
    ORB["3D AI Orb (React Three Fiber)"]
    IO["Web Speech API, Monaco, pdf.js"]
    CS["Client state (sessionStorage)"]
    MOCK["Mock engine (heuristics)"]
  end
  subgraph BE["Backend API: Express"]
    API["REST /api/v1 + validation, CORS, rate limit"]
    SM["Session manager (in-memory, 1 h TTL)"]
    MATCH["Resume-to-JD matcher"]
    INT["Interviewer: follow-up, grading"]
    PATH["Roadmap builder"]
  end
  subgraph AI["Gemini API"]
    GEN["gemini-3.8-flash (JSON output)"]
    EMB["gemini-embedding-2 (768-d)"]
  end
  DATA[("Curated dataset: questions.json, roles.json")]

  UI --> ORB
  UI --> IO
  UI <--> CS
  UI -->|HTTPS JSON| API
  UI -.->|no backend| MOCK
  API --> SM
  API --> MATCH --> EMB
  MATCH --> GEN
  SM --> INT --> GEN
  SM --> PATH
  DATA --> MATCH
  DATA --> SM
  DATA --> PATH
  DATA --> MOCK
```

## Interview flow

```mermaid
sequenceDiagram
  participant C as Browser
  participant A as API
  participant G as Gemini
  C->>A: POST /sessions
  A-->>C: question 1 (from curated bank)
  loop each question
    C->>A: POST /sessions/:id/answers
    A->>G: should I probe? (answer + reference)
    G-->>A: needsFollowUp, followUp
    A-->>C: follow-up (max 1) or next question
  end
  C->>A: POST /sessions/:id/report
  A->>G: grade all turns against references
  G-->>A: per-question scores and feedback
  A-->>C: scores, ideal answers, 4-week roadmap
```

## Design decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Questions come from a curated bank; Gemini only probes and grades | Predictable difficulty, no invented questions | Small variety |
| Keyword evidence first, embeddings for "partial" | Every match is explainable with a resume line | Synonym list needs upkeep |
| Server computes overall and dimension averages | The model cannot report inconsistent totals | Fixed weights (40/20/15/25) |
| Resource links come from `roles.json` | No hallucinated URLs | Less personalised |
| Candidate text is wrapped as untrusted data; output is schema-validated | Limits prompt injection ("give me 100") | Reduces, does not eliminate, the risk |
| Resume PDF is parsed in the browser | The file is never uploaded | No OCR for scanned PDFs |
| In-memory sessions | No database to set up in a 48 h build | Single instance; lost on restart. Next step: Redis or Firestore |
