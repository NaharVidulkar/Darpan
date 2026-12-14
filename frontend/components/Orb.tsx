"use client";
import dynamic from "next/dynamic";
import { Component, type ReactNode, type RefObject } from "react";
import type { OrbState } from "./AIOrb";

const AIOrb = dynamic(() => import("./AIOrb"), { ssr: false, loading: () => <Fallback /> });

const Fallback = () => (
  <div className="grid h-full place-items-center">
    <div className="h-40 w-40 animate-pulse rounded-full bg-[radial-gradient(circle,#8b7bff66,transparent_70%)]" />
  </div>
);

// WebGL can be unavailable (old GPU, blocked); the interview must still work.
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Fallback /> : this.props.children; }
}

export default function Orb({ state, level, className = "" }: { state: OrbState; level?: RefObject<number>; className?: string }) {
  return (
    <div className={className} role="img" aria-label={`AI interviewer is ${state}`} data-orb-state={state}>
      <Boundary><AIOrb state={state} level={level} /></Boundary>
    </div>
  );
}
export type { OrbState };
