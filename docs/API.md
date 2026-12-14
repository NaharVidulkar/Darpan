# REST API

Base: `/api/v1`, JSON only. TypeScript source of truth: `shared/types.ts`.
If another tool (e.g. Google AI Studio) generates your backend, give it this file and `shared/types.ts`.

Errors: `{ "error": { "code": "BAD_REQUEST", "message": "..." } }`

| Status | Code | When |
|---|---|---|
| 400 | BAD_REQUEST | invalid body |
| 404 | SESSION_NOT_FOUND | expired or unknown session |
| 409 | STALE_QUESTION, NO_ANSWERS | duplicate submit, or report before any answer |
| 429 | RATE_LIMITED | over 40 requests/min per IP |
| 502 | UPSTREAM_ERROR, INCOMPLETE_GRADING | Gemini failed or returned bad output; retry |
| 503 | BUSY | session cap reached |

## GET /health
`200 { "ok": true }`

## POST /resume/analyze
```json
{ "resumeText": "40 to 30000 chars", "role": "frontend | backend | aiml | fullstack", "jobDescription": "optional" }
```
`200`
```json
{
  "engine": "gemini",
  "matchScore": 62,
  "semanticScore": 74,
  "matched": [{ "skill": "SQL", "evidence": "resume line" }],
  "partial": [{ "skill": "DevOps", "evidence": "closest resume line" }],
  "missing": [{ "skill": "Security", "priority": "high | medium" }],
  "summary": "string",
  "suggestions": ["string"]
}
```

## POST /project/analyze
```json
{ "projectText": "30 to 30000 chars", "role": "optional" }
```
`200`
```json
{
  "engine": "gemini",
  "projectName": "string",
  "components": {
    "frontend": ["Next.js"],
    "backend": ["Express"],
    "database": ["PostgreSQL"],
    "aiml": ["Gemini API"],
    "apis": ["REST"]
  },
  "differentiationAngle": "string",
  "risksAndTradeoffs": ["string", "string", "string"],
  "summary": "string"
}
```

## POST /sessions
```json
{ "mode": "resume | project | role", "role": "backend (optional in project mode)", "difficulty": "easy | medium | hard", "resumeText": "optional", "projectOverview": "optional", "projectAnalysis": "optional ProjectAnalysis", "missingSkills": ["SQL"] }
```
`201`
```json
{
  "sessionId": "uuid",
  "engine": "gemini",
  "question": { "id": "backend-medium-1", "index": 1, "total": 7, "prompt": "string", "type": "verbal | code", "skill": "SQL", "difficulty": "easy | medium | hard", "selectionReason": "optional", "starterCode": "only for code", "isFollowUp": false }
}
```

## POST /sessions/:id/answers
```json
{ "questionId": "backend-medium-1", "answer": "empty string = skipped", "mode": "voice | text | code", "language": "python, optional", "durationSec": 95 }
```
`200`
```json
{ "done": false, "next": { "id": "backend-medium-1:f", "index": 1, "total": 4, "prompt": "string", "type": "verbal", "skill": "SQL", "isFollowUp": true } }
```
When finished: `{ "done": true, "next": null }`

## POST /sessions/:id/report
Body `{}`. Grades the answered turns (works for early exit). `200`
```json
{
  "engine": "gemini",
  "role": "backend",
  "difficulty": "medium",
  "overall": 66,
  "scores": { "technical": 70, "depth": 50, "clarity": 80, "problemSolving": 60 },
  "summary": "string",
  "questions": [{
    "questionId": "backend-medium-1", "prompt": "string", "skill": "SQL", "isFollowUp": false, "answer": "string",
    "score": 66, "scores": { "technical": 70, "depth": 50, "clarity": 80, "problemSolving": 60 },
    "feedback": "string", "idealAnswer": "string"
  }],
  "weakSkills": ["SQL"],
  "roadmap": [{ "week": 1, "focus": "SQL", "goals": ["string"], "resource": { "title": "string", "url": "https://..." }, "project": "string" }]
}
```
