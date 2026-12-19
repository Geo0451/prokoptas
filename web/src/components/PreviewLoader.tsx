import { Spinner } from "@/components/ProcessingStatus";
import type { Phase } from "@/lib/useConvert";

const LABELS: Partial<Record<Phase, string>> = {
  reading: "Reading file…",
  detecting: "Detecting format…",
  previewing: "Rendering source preview…",
  converting: "Converting locally…",
  finalizing: "Rendering result preview…",
};

// Placeholder shown while the initial source preview is being decoded and
// rendered, so there is visible activity before the comparison stage exists.
export function PreviewLoader({ phase }: { phase: Phase }) {
  const label = LABELS[phase] ?? "Rendering preview…";
  return (
    <div
      aria-hidden
      style={{ aspectRatio: 4 / 3, width: "min(100%, 93.33vh)" }}
      className="sheen relative mx-auto overflow-hidden rounded-md bg-surface shadow-inset"
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_25%_20%,rgb(var(--color-accent-tint)/0.32),transparent_58%),radial-gradient(100%_100%_at_80%_85%,rgb(var(--color-shadow-light)/0.45),transparent_60%)]" />
      <div className="absolute inset-0 flex items-center justify-center p-4">
        <span className="relative z-10 flex items-center gap-2.5 rounded-full bg-surface/90 px-4 py-2 text-xs shadow-raised-sm">
          <Spinner className="text-accent" />
          <span className="font-mono text-ink">{label}</span>
        </span>
      </div>
    </div>
  );
}
