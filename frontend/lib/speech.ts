"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Web Speech API is not in TypeScript's DOM lib.
interface Recognition {
  continuous: boolean; interimResults: boolean; lang: string;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
const getCtor = () => {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition || w.webkitSpeechRecognition;
};

export function useDictation(onFinal: (text: string) => void, pulse: () => void) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    setSupported(!!getCtor());
    return () => { const r = rec.current; rec.current = null; r?.abort(); };
  }, []);

  const stop = useCallback(() => {
    const r = rec.current;
    rec.current = null;
    r?.abort();
    setRecording(false);
    setInterim("");
  }, []);

  const start = () => {
    const Ctor = getCtor();
    if (!Ctor) return;
    setError("");
    const r = new Ctor();
    r.continuous = true; r.interimResults = true; r.lang = "en-IN";
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) onFinal(res[0].transcript.trim());
        else live += res[0].transcript;
      }
      setInterim(live);
      pulse();
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setError(e.error === "not-allowed" ? "Microphone permission was denied." : `Voice input failed (${e.error}). Type instead.`);
      stop();
    };
    // Chrome ends recognition after a silence; restart while the user still wants to record.
    r.onend = () => { if (rec.current === r) try { r.start(); } catch { stop(); } };
    rec.current = r;
    try { r.start(); setRecording(true); } catch { setError("Could not start the microphone."); }
  };

  return { supported, recording, interim, error, start, stop };
}

export function speak(text: string, on: { start: () => void; end: () => void; pulse: () => void }) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-IN"; u.rate = 1.02;
  // Some browsers never fire onend; the timer keeps the orb from sticking in "speaking".
  const guard = setTimeout(() => on.end(), 2000 + text.length * 90);
  const done = () => { clearTimeout(guard); on.end(); };
  u.onstart = on.start; u.onboundary = on.pulse; u.onend = done; u.onerror = done;
  speechSynthesis.speak(u);
}
export const hush = () => { if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel(); };
