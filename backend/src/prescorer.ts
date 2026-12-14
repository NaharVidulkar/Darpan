import weightsJson from "../../ml/prescorer_weights.json";
import { BANK } from "../../shared/logic";

const REASONING_RE = /\b(because|trade-?off|first|then|instead|otherwise|so that|complexity|latency|memory|if)\b/gi;
const WEIGHTS = weightsJson.weights; // [bias, tfidf_cosine_similarity, keyword_hit_rate, length_ratio, reasoning_density, bigram_overlap]

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9_+#.-]{2,}/g) ?? [];
}

function buildIdf(docs: string[]): Map<string, number> {
  const n = docs.length;
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const token of new Set(tokenize(doc))) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  for (const [token, count] of df) {
    idf.set(token, Math.log((n + 1) / (count + 1)) + 1.0);
  }
  return idf;
}

const IDF = buildIdf(BANK.map((q) => q.idealAnswer));

function tfidfVec(text: string): Map<string, number> {
  const toks = tokenize(text);
  const vec = new Map<string, number>();
  if (!toks.length) return vec;
  const tf = new Map<string, number>();
  for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
  for (const [t, c] of tf) {
    vec.set(t, (c / toks.length) * (IDF.get(t) ?? 1.0));
  }
  return vec;
}

function cosineSparse(v1: Map<string, number>, v2: Map<string, number>): number {
  if (!v1.size || !v2.size) return 0;
  let dot = 0;
  let n1 = 0;
  let n2 = 0;
  for (const val of v1.values()) n1 += val * val;
  for (const val of v2.values()) n2 += val * val;
  for (const [k, val] of v1) {
    const other = v2.get(k);
    if (other !== undefined) dot += val * other;
  }
  return n1 && n2 ? dot / Math.sqrt(n1 * n2) : 0;
}

export interface PrescoreResult {
  score: number;
  tfidfSimilarity: number;
  keywordHitRate: number;
  lengthRatio: number;
  reasoningDensity: number;
  bigramOverlap: number;
}

/** Real-time answer pre-scorer using trained Ridge Regression weights from ml/prescorer_weights.json. */
export function prescoreAnswer(candidateAnswer: string, idealAnswer: string, keywords: string[]): PrescoreResult {
  if (!candidateAnswer.trim()) {
    return { score: 0, tfidfSimilarity: 0, keywordHitRate: 0, lengthRatio: 0, reasoningDensity: 0, bigramOverlap: 0 };
  }
  const tfidfSimilarity = cosineSparse(tfidfVec(candidateAnswer), tfidfVec(idealAnswer));
  const candLow = candidateAnswer.toLowerCase();
  const kwHits = keywords.filter((k) => k.split("|").some((alt) => candLow.includes(alt.trim()))).length;
  const keywordHitRate = kwHits / Math.max(1, keywords.length);

  const candWords = tokenize(candidateAnswer);
  const idealWords = tokenize(idealAnswer);
  const lengthRatio = Math.min(1.3, candWords.length / Math.max(15, idealWords.length));
  const reasoningDensity = Math.min(1.0, (candidateAnswer.match(REASONING_RE) ?? []).length / 4.0);

  const cBi = new Set<string>();
  for (let i = 0; i < candWords.length - 1; i++) cBi.add(`${candWords[i]} ${candWords[i + 1]}`);
  const iBi = new Set<string>();
  for (let i = 0; i < idealWords.length - 1; i++) iBi.add(`${idealWords[i]} ${idealWords[i + 1]}`);
  let biHits = 0;
  for (const b of cBi) if (iBi.has(b)) biHits++;
  const bigramOverlap = biHits / Math.max(1, iBi.size);

  const features = [1.0, tfidfSimilarity, keywordHitRate, lengthRatio, reasoningDensity, bigramOverlap];
  const raw = features.reduce((sum, x, i) => sum + x * (WEIGHTS[i] ?? 0), 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  return {
    score,
    tfidfSimilarity: Number(tfidfSimilarity.toFixed(3)),
    keywordHitRate: Number(keywordHitRate.toFixed(3)),
    lengthRatio: Number(lengthRatio.toFixed(3)),
    reasoningDensity: Number(reasoningDensity.toFixed(3)),
    bigramOverlap: Number(bigramOverlap.toFixed(3)),
  };
}
