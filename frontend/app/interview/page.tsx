"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Orb, { type OrbState } from "@/components/Orb";
import CodePad from "@/components/CodePad";
import { submitAnswer } from "@/lib/api";
import { hush, speak, useDictation } from "@/lib/speech";
import { load, save, type Live } from "@/lib/store";

type Tab = "voice" | "text" | "code";
const LIMIT = { verbal: 180, code: 480 };
const clock = (s: number) => `${s < 0 ? "-" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;

function buildNudge(camOn: boolean, micOn: boolean): string {
  if (!camOn && !micOn) {
    return "I noticed your camera and mic are turned off—turning them back on helps simulate a real interview setting. Let's continue with the current question.";
  }
  if (!camOn) {
    return "I noticed your camera is turned off—turning it back on helps simulate a real interview setting. Let's continue with the current question.";
  }
  if (!micOn) {
    return "I noticed your mic is turned off—turning it back on helps simulate a real interview setting. Let's continue with the current question.";
  }
  return "";
}

export default function Room() {
  const router = useRouter();
  const [live, setLive] = useState<Live | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("voice");
  const [text, setText] = useState("");
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("javascript");
  const [pending, setPending] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  // Camera & Mic state
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaReady, setMediaReady] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [nudge, setNudge] = useState("");

  const level = useRef(0);
  const pulse = useCallback(() => { level.current = 1; }, []);
  const mic = useDictation((t) => setText((v) => (v ? `${v} ${t}` : t)), pulse);

  useEffect(() => { setLive(load<Live>("live")); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => { clearInterval(t); hush(); }; }, []);

  const attachStream = useCallback((stream: MediaStream | null) => {
    streamRef.current = stream;
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, []);

  const requestMedia = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMediaError("Camera & mic unavailable in this browser.");
      setCamOn(false);
      setMicOn(false);
      setMediaReady(true);
      return;
    }
    setMediaError("");
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      attachStream(stream);
      setCamOn(stream.getVideoTracks().some((t) => t.enabled));
      setMicOn(stream.getAudioTracks().some((t) => t.enabled));
      setNudge("");
    } catch (e) {
      const msg = (e as Error).name === "NotAllowedError"
        ? "Camera/mic permission denied — continue in text or code mode."
        : "Camera/mic unavailable — continue in text or code mode.";
      setMediaError(msg);
      setCamOn(false);
      setMicOn(false);
    } finally {
      setMediaReady(true);
    }
  }, [attachStream]);

  // Request Camera & Mic when entering an active interview session, and clean up tracks on exit.
  useEffect(() => {
    if (!live) return;
    requestMedia();
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [!!live]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-bind video srcObject if the video element mounts after stream is acquired.
  useEffect(() => {
    if (videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  });

  const q = live?.question ?? null;
  const say = useCallback((prompt: string) => speak(prompt, { start: () => setSpeaking(true), end: () => setSpeaking(false), pulse }), [pulse]);

  // Reset the answer panel and read the question aloud whenever it changes.
  useEffect(() => {
    if (!q) return;
    setText("");
    setCode(q.starterCode ?? "");
    setLanguage(q.starterCode?.startsWith("def ") ? "python" : "javascript");
    setTab(q.type === "code" ? "code" : "voice");
    const msg = mediaReady ? buildNudge(camOn, micOn) : "";
    setNudge(msg);
    if (!muted) say(msg ? `${msg} ${q.prompt}` : q.prompt);
  }, [q?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // If media finishes initializing after the first question mounted and camera/mic is off, show the nudge politely.
  useEffect(() => {
    if (!mediaReady || !q) return;
    const msg = buildNudge(camOn, micOn);
    if (msg) setNudge(msg);
  }, [mediaReady]); // eslint-disable-line react-hooks/exhaustive-deps

  if (live === undefined) return null;
  if (!live) return <Empty />;

  async function toggleCamera() {
    const stream = streamRef.current;
    if (!stream || !stream.getVideoTracks().length) {
      await requestMedia();
      return;
    }
    const next = !camOn;
    stream.getVideoTracks().forEach((t) => { t.enabled = next; });
    setCamOn(next);
    const msg = buildNudge(next, micOn);
    setNudge(msg);
    if (!next && msg && !muted) say(msg);
  }

  async function toggleMic() {
    const stream = streamRef.current;
    if (!stream || !stream.getAudioTracks().length) {
      await requestMedia();
      return;
    }
    const next = !micOn;
    stream.getAudioTracks().forEach((t) => { t.enabled = next; });
    if (!next && mic.recording) mic.stop();
    setMicOn(next);
    const msg = buildNudge(camOn, next);
    setNudge(msg);
    if (!next && msg && !muted) say(msg);
  }

  async function send(skip = false) {
    if (!live || !q || pending) return;
    mic.stop(); hush(); setSpeaking(false); setError(""); setPending(true);
    const isCode = tab === "code";
    // Untouched starter code is not an answer.
    const answer = skip ? "" : isCode ? (code.trim() === (q.starterCode ?? "").trim() ? "" : code) : text.trim();
    try {
      const res = await submitAnswer(live.sessionId, { questionId: q.id, answer, mode: tab, language: isCode ? language : undefined, durationSec: Math.round((Date.now() - live.askedAt) / 1000) });
      const next: Live = { ...live, question: res.next, askedAt: Date.now(), log: [...live.log, { question: q, answer }] };
      save("live", next); setLive(next);
      if (res.done) router.push("/report");
    } catch (e) { setError((e as Error).message); }
    setPending(false);
  }

  const state: OrbState = pending ? "thinking" : mic.recording ? "listening" : speaking ? "speaking" : "idle";
  const left = q ? LIMIT[q.type] - Math.floor((now - live.askedAt) / 1000) : 0;
  const answered = (tab === "code" ? code.trim() !== (q?.starterCode ?? "").trim() && code.trim() : text.trim()) !== "";

  return (
    <div className="space-y-4">
      {live.engine === "mock" && (
        <div role="alert" className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 text-sm font-medium text-rose-200">
          Offline Demo Mode — Backend not connected. Questions and scores use local heuristics.
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
        <section className="glass flex flex-col p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label">Interviewer · <span className="text-mint">{state}</span></p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                aria-pressed={camOn}
                onClick={toggleCamera}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                  camOn ? "border-mint/40 bg-mint/10 text-mint" : "border-white/12 bg-black/30 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <CamIcon on={camOn} />
                {camOn ? "Cam On" : "Cam Off"}
              </button>
              <button
                type="button"
                aria-pressed={micOn}
                onClick={toggleMic}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                  micOn ? "border-mint/40 bg-mint/10 text-mint" : "border-white/12 bg-black/30 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <MicIcon on={micOn} />
                {micOn ? "Mic On" : "Mic Off"}
              </button>
              {q && <button type="button" className="px-1.5 py-1 text-zinc-400 hover:text-white" onClick={() => { mic.stop(); say(q.prompt); }}>Replay</button>}
              <button type="button" className="px-1.5 py-1 text-zinc-400 hover:text-white" aria-pressed={muted} onClick={() => { setMuted(!muted); hush(); setSpeaking(false); }}>{muted ? "Unmute" : "Mute"}</button>
            </div>
          </div>

          <div className="relative">
            <Orb state={state} level={level} className="h-64 sm:h-80" />
            {/* Picture-in-Picture live webcam preview */}
            <div className="absolute bottom-3 right-2 z-10 aspect-video w-36 overflow-hidden rounded-xl border border-white/15 bg-black/80 shadow-[0_8px_30px_rgba(0,0,0,0.65)] backdrop-blur-md sm:w-44">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-200 ${camOn ? "opacity-100" : "opacity-0"}`}
              />
              {!camOn && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 text-center text-zinc-400">
                  <CamIcon on={false} />
                  <span className="text-[11px] font-medium">Camera Off</span>
                </div>
              )}
              <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] text-zinc-200 backdrop-blur-sm">
                <span className={`h-1.5 w-1.5 rounded-full ${camOn ? "bg-mint" : "bg-zinc-500"}`} />
                <span>{micOn ? "Live" : "Mic muted"}</span>
              </div>
            </div>
          </div>

          {mediaError && <p className="mb-3 text-xs text-zinc-400">{mediaError}</p>}

          <div aria-live="polite" className="max-h-80 space-y-4 overflow-y-auto pr-1">
            {live.log.map((t, i) => (
              <div key={i} className="text-sm opacity-60">
                <p className="text-zinc-300">{t.question.prompt}</p>
                <p className="mt-1 line-clamp-2 border-l-2 border-mint/40 pl-3 text-zinc-400">{t.answer || "Skipped"}</p>
              </div>
            ))}

            {nudge && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                role="status"
                className="flex items-start justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200"
              >
                <div>
                  <span className="mr-1.5 font-mono text-[10px] uppercase tracking-wider text-amber-300">Interviewer:</span>
                  {nudge}
                </div>
                <button type="button" aria-label="Dismiss note" className="shrink-0 text-amber-300/70 hover:text-amber-100" onClick={() => setNudge("")}>✕</button>
              </motion.div>
            )}

            <AnimatePresence mode="wait">
              {q && (
                <motion.div key={q.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
                  {q.isFollowUp && <span className="mb-2 inline-block rounded-full border border-amber-400/50 bg-amber-400/10 px-3 py-0.5 text-xs font-medium text-amber-300">↳ Follow-up question</span>}
                  <p className="text-lg leading-snug">{q.prompt}</p>
                  {q.selectionReason && <p className="mt-2 text-xs text-zinc-500">{q.selectionReason}</p>}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        <section className="glass flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="label">{q ? `Question ${q.index} of ${q.total} · ${q.skill}` : "Interview complete"}</p>
                {q?.difficulty && (
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${
                    q.difficulty === "hard" ? "border-rose-400/40 bg-rose-400/10 text-rose-300"
                    : q.difficulty === "medium" ? "border-amber-400/40 bg-amber-400/10 text-amber-300"
                    : "border-mint/40 bg-mint/10 text-mint"
                  }`}>
                    {q.difficulty}
                  </span>
                )}
              </div>
              <div className="mt-2 flex gap-1.5">{Array.from({ length: q?.total ?? 0 }, (_, i) => <span key={i} className={`h-1.5 w-8 rounded-full ${i + 1 < q!.index ? "bg-mint" : i + 1 === q!.index ? "bg-mint/50" : "bg-white/10"}`} />)}</div>
            </div>
            {q && <p role="timer" className={`font-mono text-2xl tabular-nums ${left < 0 ? "text-rose-400" : left < 30 ? "text-amber-300" : "text-zinc-100"}`}>{clock(left)}</p>}
          </div>
          {q ? (
            <>
              <div role="tablist" className="flex gap-1 rounded-lg bg-black/40 p-1 text-sm">
                {(["voice", "text", "code"] as Tab[]).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} onClick={() => { if (t !== "voice") mic.stop(); setTab(t); }} className={`flex-1 rounded-md py-1.5 capitalize ${tab === t ? "bg-white/10 text-white" : "text-zinc-500"}`}>{t}</button>
                ))}
              </div>
              {tab === "code" ? <CodePad value={code} onChange={setCode} language={language} onLanguage={setLanguage} /> : (
                <div className="space-y-3">
                  {tab === "voice" && (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        className={`btn ${mic.recording ? "bg-rose-500 text-white" : "btn-ghost"}`}
                        disabled={!mic.supported || pending}
                        onClick={async () => {
                          if (mic.recording) return mic.stop();
                          if (!micOn) await toggleMic();
                          hush(); setSpeaking(false); mic.start();
                        }}
                      >
                        {mic.recording ? "■ Stop recording" : "● Record answer"}
                      </button>
                      <span className="text-xs text-zinc-500">{mic.supported ? "Your browser's speech service transcribes the audio." : "Voice input isn't supported in this browser. Use Chrome or Edge, or type."}</span>
                    </div>
                  )}
                  <textarea aria-label="Your answer" className="field h-56 resize-y" value={text} onChange={(e) => setText(e.target.value)} placeholder={tab === "voice" ? "Your transcript appears here. Edit it before submitting." : "Type your answer"} />
                  {mic.interim && <p className="text-sm italic text-zinc-500">{mic.interim}</p>}
                  {mic.error && <p role="alert" className="text-sm text-rose-400">{mic.error}</p>}
                </div>
              )}
              {error && <p role="alert" className="text-sm text-rose-400">{error} Your answer is still here; try again.</p>}
              <div className="mt-auto flex flex-wrap gap-3">
                <button className="btn btn-primary flex-1" disabled={pending || !answered} onClick={() => send()}>{pending ? "Thinking…" : "Submit answer"}</button>
                <button className="btn btn-ghost" disabled={pending} onClick={() => send(true)}>Skip</button>
                <button className="btn btn-ghost" disabled={pending || !live.log.length} onClick={() => { mic.stop(); hush(); router.push("/report"); }}>End & score</button>
              </div>
            </>
          ) : <Link href="/report" className="btn btn-primary">View scorecard →</Link>}
        </section>
      </div>
    </div>
  );
}

function CamIcon({ on }: { on: boolean }) {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
      {!on && <line x1="2" y1="2" x2="22" y2="22" />}
    </svg>
  );
}

function MicIcon({ on }: { on: boolean }) {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
      {!on && <line x1="2" y1="2" x2="22" y2="22" />}
    </svg>
  );
}

const Empty = () => (
  <div className="glass mx-auto max-w-md p-8 text-center">
    <p className="text-zinc-300">No interview in progress.</p>
    <Link href="/setup" className="btn btn-primary mt-4">Set one up</Link>
  </div>
);
