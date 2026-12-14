"use client";
import Editor, { loader } from "@monaco-editor/react";
import { useState } from "react";

loader.config({ paths: { vs: "/monaco/vs" } });

export default function CodePad({ value, onChange, language, onLanguage }: { value: string; onChange: (v: string) => void; language: string; onLanguage: (l: string) => void }) {
  // Monaco loads from a CDN; the plain pad covers blocked or slow networks.
  const [plain, setPlain] = useState(false);
  const textarea = (
    <textarea aria-label="Code editor" spellCheck={false} className="field h-full resize-none rounded-none border-0 font-mono text-xs" value={value} onChange={(e) => onChange(e.target.value)} />
  );
  return (
    <div className="overflow-hidden rounded-lg border border-white/10 bg-[#1e1e1e]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-xs">
        <select aria-label="Language" className="rounded bg-black/40 px-2 py-1" value={language} onChange={(e) => onLanguage(e.target.value)}>
          {["javascript", "typescript", "python", "java", "cpp", "sql"].map((l) => <option key={l}>{l}</option>)}
        </select>
        <span className="text-zinc-500">Code is reviewed, not executed</span>
        <button className="text-zinc-400 hover:text-white" onClick={() => setPlain(!plain)}>{plain ? "Rich editor" : "Plain pad"}</button>
      </div>
      <div className="h-72">
        {plain ? textarea : <Editor theme="vs-dark" language={language} value={value} onChange={(v) => onChange(v ?? "")} loading={textarea}
          options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true }} />}
      </div>
    </div>
  );
}
