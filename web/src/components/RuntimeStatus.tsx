import { cn } from "@/lib/utils";

type Props = { info: { version: string; threads: number } | null; failed: boolean };

export function RuntimeStatus({ info, failed }: Props) {
  const label = failed
    ? "WASM package unavailable"
    : info
      ? `Core ${info.version} ready · ${info.threads} thread${info.threads === 1 ? "" : "s"}`
      : "Starting local Core…";
  return (
    <p className="flex items-center gap-2 font-mono text-xs text-muted" role="status" aria-live="polite">
      <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full shadow-raised-sm", failed ? "bg-danger" : info ? "bg-accent" : "bg-muted")} />
      {label}
    </p>
  );
}
