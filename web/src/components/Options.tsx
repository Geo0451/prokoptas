import { AnimatePresence, motion } from "motion/react";
import { Architect } from "@/components/Architect";
import { Field } from "@/components/Field";
import { PhaseProgress, Spinner, isWorkingPhase } from "@/components/ProcessingStatus";
import { Segmented } from "@/components/Segmented";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { CoreError } from "@/lib/core";
import { FORMATS, type FormatValue } from "@/lib/formats";
import { getMotion } from "@/lib/motion";
import type { Availability, Capability, Preset, Settings } from "@/lib/settings";
import type { Phase } from "@/lib/useConvert";
import { cn } from "@/lib/utils";

type Props = {
  s: Settings; avail: Availability; capability: Capability | null; coreFailed: boolean; busy: boolean; canConvert: boolean;
  error: CoreError | null; status: string; phase: Phase; startedAt: number | null;
  onChange: (patch: Partial<Settings>) => void; onTarget: (t: FormatValue) => void;
  onPreset: (p: Preset) => void; onConvert: () => void;
};

const CAPABILITY_TEXT = {
  always: "This format is lossless-only",
  never: "Lossy only · no true lossless encoder",
  configurable: "Lossy and lossless supported",
};

export function Options({ s, avail, capability, coreFailed, busy, canConvert, error, status, phase, startedAt, onChange, onTarget, onPreset, onConvert }: Props) {
  const tokens = getMotion();
  const fade = {
    initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 },
    transition: { duration: tokens.base, ease: tokens.easeOut },
  };
  const dot = capability === "always" ? "bg-accent" : capability === "never" ? "bg-danger" : "bg-muted";
  return (
    <div className="space-y-5">
      <Field label="Output format">
        <Segmented label="Output format" value={s.target} options={FORMATS} disabled={busy} onValueChange={onTarget} />
      </Field>
      <p className="flex items-center gap-2 font-mono text-xs text-muted" aria-live="polite">
        <span className={cn("h-2 w-2 rounded-full", dot)} />
        {capability ? CAPABILITY_TEXT[capability] : coreFailed ? "Encoder capability unavailable" : "Checking encoder capability…"}
      </p>
      <Field label="Preset" hint="Presets set Core encode options; all use the same conversion path.">
        <Select value={s.preset} disabled={busy} onChange={(e) => onPreset(e.target.value as Preset)}>
          <option value="none">Custom settings</option>
          <option value="web-optimized" disabled={!avail.preset["web-optimized"]}>Web Optimized</option>
          <option value="max-quality-archive" disabled={!avail.preset["max-quality-archive"]}>Max Quality Archive</option>
          <option value="social-media" disabled={!avail.preset["social-media"]}>Social Media</option>
        </Select>
      </Field>
      <Field label="Compression">
        <Segmented
          label="Compression"
          nowrap
          value={avail.lossless ? "lossless" : "lossy"}
          disabled={busy || !avail.canChooseCompression}
          options={[{ value: "lossy", label: "Lossy" }, { value: "lossless", label: "Lossless" }]}
          onValueChange={(v) => onChange({ lossless: v === "lossless" })}
        />
      </Field>
      <Field label={<>Quality<output className="font-mono text-ink">{s.quality}</output></>}>
        <Slider min={1} max={100} step={1} value={[s.quality]} disabled={busy || avail.lossless} onValueChange={([v]) => onChange({ quality: v })} />
        <div className="flex justify-between font-mono text-[10px] text-muted"><span>Smaller</span><span>Higher quality</span></div>
      </Field>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm text-muted">Metadata</legend>
        <div className="flex flex-wrap gap-5 text-sm text-ink">
          <label className="flex items-center gap-2">EXIF<Switch checked={avail.exif && s.keepExif} disabled={busy || !avail.exif} onCheckedChange={(v) => onChange({ keepExif: v })} /></label>
          <label className="flex items-center gap-2">XMP<Switch checked={avail.xmp && s.keepXmp} disabled={busy || !avail.xmp} onCheckedChange={(v) => onChange({ keepXmp: v })} /></label>
          <label className="flex items-center gap-2 text-muted" title="IPTC is not supported by current Core encoders">IPTC<Switch disabled checked={false} /></label>
        </div>
        <p className="text-xs text-muted">Metadata is removed unless selected.</p>
      </fieldset>
      <Architect s={s} avail={avail} disabled={busy} onChange={onChange} />
      <AnimatePresence>
        {error && (
          <motion.p key="error" role="alert" {...fade} className="rounded-md bg-surface p-4 font-mono text-xs text-danger shadow-inset">
            {error.code}: {error.message}
          </motion.p>
        )}
      </AnimatePresence>
      <Button tone="accent" className="w-full" disabled={!canConvert || busy} onClick={onConvert}>
        {busy ? (
          <>
            <Spinner className="text-accent-ink" />
            Converting…
          </>
        ) : "Convert image →"}
      </Button>
      <div className="min-h-4">
        {isWorkingPhase(phase) ? (
          <PhaseProgress phase={phase} startedAt={startedAt} />
        ) : (
          <p className="min-h-4 text-xs text-muted" role="status" aria-live="polite">{status}</p>
        )}
      </div>
    </div>
  );
}
