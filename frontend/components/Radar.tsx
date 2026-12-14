"use client";
import { motion } from "framer-motion";
import type { Scores } from "@shared/types";

export const DIMENSIONS: [keyof Scores, string][] = [["technical", "Technical Accuracy"], ["depth", "Depth"], ["clarity", "Clarity"], ["problemSolving", "Problem-Solving"]];

export default function Radar({ scores }: { scores: Scores }) {
  const point = (i: number, v: number) => {
    const a = (Math.PI / 2) * i - Math.PI / 2;
    return [170 + Math.cos(a) * v, 130 + Math.sin(a) * v];
  };
  const poly = (vs: number[]) => vs.map((v, i) => point(i, v).join(",")).join(" ");
  return (
    <svg viewBox="0 0 340 260" className="mx-auto w-full max-w-sm" role="img" aria-label={DIMENSIONS.map(([k, n]) => `${n} ${scores[k]}`).join(", ")}>
      {[25, 50, 75, 100].map((r) => <polygon key={r} points={poly([r, r, r, r])} fill="none" stroke="#ffffff1c" />)}
      {[0, 1, 2, 3].map((i) => <line key={i} x1={170} y1={130} x2={point(i, 100)[0]} y2={point(i, 100)[1]} stroke="#ffffff14" />)}
      <motion.polygon initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.8 }} style={{ transformOrigin: "170px 130px", transformBox: "view-box" }}
        points={poly(DIMENSIONS.map(([k]) => scores[k]))} fill="#4dffb430" stroke="#4dffb4" strokeWidth={2} />
      {DIMENSIONS.map(([k], i) => {
        const [x, y] = point(i, 112);
        return <text key={k} x={x} y={y + 4} textAnchor={i === 1 ? "start" : i === 3 ? "end" : "middle"} fontSize={11} fill="#a1a1aa">{["Technical", "Depth", "Clarity", "Solving"][i]}</text>;
      })}
    </svg>
  );
}
