import { useEffect, useState } from "react";
import type { Phase } from "@/lib/useConvert";
import { cn } from "@/lib/utils";

type PhaseModel = { label: string; steps: string[]; index: number };

const MODELS: Partial<Record<Phase, PhaseModel>> = {
  reading: { label: "Reading file", steps: ["Read", "Detect", "Preview"], index: 0 },
  detecting: { label: "Detecting format", steps: ["Read", "Detect", "Preview"], index: 1 },
  previewing: { label: "Rendering source preview", steps: ["Read", "Detect", "Preview"], index: 2 },
  converting: { label: "Converting locally", steps: ["Convert", "Preview"], index: 0 },
  finalizing: { label: "Rendering result preview", steps: ["Convert", "Preview"], index: 1 },
};

export const isWorkingPhase = (phase: Phase) => phase in MODELS;

export function Spinner({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" className={cn("soft-spin block h-4 w-4 shrink-0", className)}>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
      <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function useElapsed(startedAt: number | null) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (startedAt == null) return;
    setNow(performance.now());
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, [startedAt]);
  if (startedAt == null) return null;
  const seconds = Math.max(0, (now - startedAt) / 1000);
  return seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60).toString().padStart(2, "0")}s`;
}

// Slim status card shown above the source image while converting, so the
// image itself stays untouched and readable.
export function StageProgressCard({ phase, startedAt, target }: { phase: Phase; startedAt: number | null; target: string }) {
  const elapsed = useElapsed(startedAt);
  const model = MODELS[phase];
  if (!model) return null;
  const main = phase === "converting" ? `Encoding ${target}…` : phase === "finalizing" ? "Rendering result preview…" : `${model.label}…`;
  return (
    <div aria-hidden className="sheen relative overflow-hidden rounded-md bg-surface p-4 shadow-raised-sm">
      <div className="relative z-10 flex items-center gap-3">
        <Spinner className="h-5 w-5 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">{main}</p>
          <p className="mt-0.5 font-mono text-[10px] text-muted">
            Step {model.index + 1} of {model.steps.length} · {model.label}
          </p>
        </div>
        {elapsed && <span className="font-mono text-[11px] tabular-nums text-muted">{elapsed}</span>}
      </div>
      <div className="relative z-10 mt-3 h-1.5 overflow-hidden rounded-full bg-surface shadow-inset-sm">
        <span className="soft-sweep absolute inset-y-0 left-0 w-1/3 rounded-full bg-accent" />
      </div>
    </div>
  );
}

// Phase-level progress: the Core convert call is a single blocking WASM
// invocation with no percentage callback, so we show honest step progress
// plus elapsed time and an indeterminate sweep on the active step.
export function PhaseProgress({ phase, startedAt }: { phase: Phase; startedAt: number | null }) {
  const elapsed = useElapsed(startedAt);
  const model = MODELS[phase];
  if (!model) return null;
  return (
    <div role="status" aria-live="polite" className="space-y-2.5 rounded-md bg-surface p-3.5 shadow-inset">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="flex min-w-0 items-center gap-2 font-medium text-ink">
          <Spinner className="text-accent" />
          <span className="truncate">{model.label}…</span>
        </span>
        {elapsed && <span className="font-mono text-[10px] tabular-nums text-muted">{elapsed}</span>}
      </div>
      <div className="flex gap-1.5" aria-hidden>
        {model.steps.map((step, i) => {
          const state = i < model.index ? "done" : i === model.index ? "active" : "todo";
          return (
            <div key={step} className="relative h-1 flex-1 overflow-hidden rounded-full bg-surface shadow-inset-sm">
              {state === "done" && <span className="absolute inset-0 rounded-full bg-accent" />}
              {state === "active" && <span className="soft-sweep absolute inset-y-0 left-0 w-1/2 rounded-full bg-accent/80" />}
            </div>
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-[10px]" aria-hidden>
        {model.steps.map((step, i) => (
          <span key={step} className={cn(i === model.index ? "text-ink" : "text-muted", i > model.index && "opacity-60")}>
            {step}
          </span>
        ))}
      </div>
      <span className="sr-only">Step {model.index + 1} of {model.steps.length}</span>
    </div>
  );
}
