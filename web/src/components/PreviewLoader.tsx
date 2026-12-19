import { Spinner } from "@/components/ProcessingStatus";
import type { Phase } from "@/lib/useConvert";

const LABELS: Partial<Record<Phase, string>> = {
  reading: "Reading file…",
  detecting: "Detecting format…",
  previewing: "Rendering source preview…",
  converting: "Converting locally…",
  finalizing: "Rendering result preview…",
};

// Calm placeholder shown while the initial source preview is decoded and
// rendered, so there is visible activity before the comparison stage exists.
export function PreviewLoader({ phase }: { phase: Phase }) {
  const label = LABELS[phase] ?? "Rendering preview…";
  return (
    <div
      aria-hidden
      style={{ aspectRatio: 4 / 3, width: "min(100%, 93.33vh)" }}
      className="mx-auto flex items-center justify-center rounded-md border border-line/10 bg-field"
    >
      <span className="flex items-center gap-2.5 font-mono text-xs text-muted">
        <Spinner className="text-accent" />
        {label}
      </span>
    </div>
  );
}
