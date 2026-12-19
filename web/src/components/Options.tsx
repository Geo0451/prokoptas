import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Field } from "@/components/Field";
import { Spinner } from "@/components/ProcessingStatus";
import { Segmented } from "@/components/Segmented";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { CoreError } from "@/lib/core";
import { FORMATS, type FormatValue } from "@/lib/formats";
import { getMotion } from "@/lib/motion";
import type { Availability, Capability, Settings } from "@/lib/settings";
import { cn } from "@/lib/utils";

type Props = {
  s: Settings; avail: Availability; capability: Capability | null; coreFailed: boolean; busy: boolean; canConvert: boolean;
  error: CoreError | null; status: string;
  onChange: (patch: Partial<Settings>) => void; onTarget: (t: FormatValue) => void;
  onConvert: () => void;
};

const CAPABILITY_TEXT = {
  always: "Lossless only",
  never: "Lossy only",
  configurable: "Lossy or lossless",
};

const MEMORY_LIMIT_MIN = 64;
const MEMORY_LIMIT_MAX = 4096;
const MEMORY_LIMIT_STEP = 64;

const isExtraFormat = (value: FormatValue) => value === "tiff" || value === "bmp";
const switchRow = "flex items-center justify-between gap-3 text-sm text-ink";

export function Options({ s, avail, capability, coreFailed, busy, canConvert, error, status, onChange, onTarget, onConvert }: Props) {
  const [showExtraFormats, setShowExtraFormats] = useState(false);
  const tokens = getMotion();
  const fade = {
    initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -4 },
    transition: { duration: tokens.base, ease: tokens.easeOut },
  };
  const formatOptions = FORMATS.filter((f) => showExtraFormats || !isExtraFormat(f.value) || f.value === s.target);
  const memoryLimit = Number(s.memoryLimit) || 512;

  return (
    <div className="space-y-5">
      <Field label="Output format">
        <Segmented
          label="Output format"
          value={s.target}
          options={formatOptions}
          disabled={busy}
          onValueChange={onTarget}
          trailing={
            <button
              type="button"
              aria-expanded={showExtraFormats}
              aria-label={showExtraFormats ? "Hide TIFF and BMP formats" : "Show TIFF and BMP formats"}
              title={showExtraFormats ? "Hide TIFF and BMP formats" : "Show TIFF and BMP formats"}
              disabled={busy}
              onClick={() => setShowExtraFormats((v) => !v)}
              className="flex h-8 w-8 shrink-0 self-start items-center justify-center rounded-[6px] text-muted outline-none transition-colors duration-[var(--duration-fast)] hover:bg-raised hover:text-ink focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:pointer-events-none"
            >
              <motion.span
                aria-hidden
                animate={{ rotate: showExtraFormats ? 45 : 0 }}
                transition={{ duration: tokens.fast, ease: tokens.easeOut }}
                className="block text-base leading-none"
              >
                +
              </motion.span>
            </button>
          }
        />
      </Field>

      <p className="flex items-center gap-2 font-mono text-xs text-muted" aria-live="polite">
        <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", capability ? "bg-accent" : coreFailed ? "bg-danger" : "bg-muted")} />
        {capability ? CAPABILITY_TEXT[capability] : coreFailed ? "Encoder capability unavailable" : "Checking encoder capability…"}
      </p>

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

      <Field label={<>Quality<output className="font-mono text-xs tabular-nums text-ink">{s.quality}</output></>}>
        <Slider min={1} max={100} step={1} value={[s.quality]} disabled={busy || avail.lossless} onValueChange={([v]) => onChange({ quality: v })} />
        <div className="flex justify-between font-mono text-[11px] text-muted"><span>Smaller</span><span>Higher quality</span></div>
      </Field>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-xs font-medium text-muted">Metadata</legend>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 text-sm text-ink">
          <label className="flex items-center gap-2">EXIF<Switch checked={avail.exif && s.keepExif} disabled={busy || !avail.exif} onCheckedChange={(v) => onChange({ keepExif: v })} /></label>
          <label className="flex items-center gap-2">XMP<Switch checked={avail.xmp && s.keepXmp} disabled={busy || !avail.xmp} onCheckedChange={(v) => onChange({ keepXmp: v })} /></label>
          <label className="flex items-center gap-2 text-muted" title="IPTC is not supported by current Core encoders">IPTC<Switch disabled checked={false} /></label>
        </div>
        <p className="text-xs text-muted">Unselected metadata is removed</p>
      </fieldset>

      <div className="space-y-4 border-t border-line/10 pt-5">
        <h2 className="text-sm font-medium text-ink">Encoder</h2>
        <Field
          label={<>{s.target === "avif" ? "Speed" : "Effort"}<output className="font-mono text-xs tabular-nums text-ink">{s.effort}</output></>}
          hint={s.target === "avif" ? "Higher is faster" : undefined}
        >
          <Slider min={0} max={10} step={1} value={[s.effort]} disabled={busy} onValueChange={([v]) => onChange({ effort: v })} />
        </Field>
        {s.target === "jpeg" && (
          <Field label="Chroma subsampling">
            <Select
              label="Chroma subsampling"
              value={s.chroma}
              disabled={busy || !avail.chroma}
              onChange={(value) => onChange({ chroma: value as Settings["chroma"] })}
              options={[
                { value: "", label: "Default" },
                { value: "Yuv444", label: "4:4:4" },
                { value: "Yuv422", label: "4:2:2" },
                { value: "Yuv420", label: "4:2:0" },
              ]}
            />
          </Field>
        )}
        {s.target === "png" && (
          <Field label="PNG filter">
            <Select
              label="PNG filter"
              value={s.pngFilter}
              disabled={busy}
              onChange={(value) => onChange({ pngFilter: value as Settings["pngFilter"] })}
              options={[
                { value: "", label: "Default" },
                { value: "Sub", label: "Sub" },
                { value: "Up", label: "Up" },
                { value: "Average", label: "Average" },
                { value: "Paeth", label: "Paeth" },
              ]}
            />
          </Field>
        )}
        {s.target === "jxl" && (
          <div className="space-y-3">
            <label className={switchRow}>JXL noise synthesis<Switch checked={s.jxlNoise} disabled={busy || !avail.jxl} onCheckedChange={(v) => onChange({ jxlNoise: v })} /></label>
            <label className={switchRow}>JXL Gaborish<Switch checked={s.jxlGaborish} disabled={busy || !avail.jxl} onCheckedChange={(v) => onChange({ jxlGaborish: v })} /></label>
          </div>
        )}
      </div>

      <div className="space-y-4 border-t border-line/10 pt-5">
        <h2 className="text-sm font-medium text-ink">Decode</h2>
        <label className={switchRow}>Apply EXIF orientation<Switch checked={s.autoRotate} disabled={busy} onCheckedChange={(v) => onChange({ autoRotate: v })} /></label>
        <Field label={<>Decode memory limit<output className="font-mono text-xs tabular-nums text-ink">{memoryLimit} MiB</output></>}>
          <Slider
            min={MEMORY_LIMIT_MIN}
            max={MEMORY_LIMIT_MAX}
            step={MEMORY_LIMIT_STEP}
            value={[memoryLimit]}
            disabled={busy}
            onValueChange={([v]) => onChange({ memoryLimit: String(v) })}
          />
          <div className="flex justify-between font-mono text-[11px] text-muted"><span>{MEMORY_LIMIT_MIN} MiB</span><span>{MEMORY_LIMIT_MAX} MiB</span></div>
        </Field>
        <Field label="Input color space">
          <Select
            label="Input color space"
            value={s.colorOverride}
            disabled={busy}
            onChange={(value) => onChange({ colorOverride: value as Settings["colorOverride"] })}
            options={[
              { value: "", label: "Detected default" },
              { value: "Srgb", label: "sRGB" },
              { value: "Linear", label: "Linear" },
              { value: "DisplayP3", label: "Display P3" },
            ]}
          />
        </Field>
      </div>

      <AnimatePresence>
        {error && (
          <motion.p key="error" role="alert" {...fade} className="rounded-md border border-danger/25 bg-danger/10 p-3 font-mono text-xs text-danger">
            {error.code}: {error.message}
          </motion.p>
        )}
      </AnimatePresence>

      <Button tone="accent" className="w-full" disabled={!canConvert || busy} onClick={onConvert}>
        {busy ? (
          <>
            <Spinner />
            Converting…
          </>
        ) : "Convert"}
      </Button>
      <p className="min-h-4 text-xs text-muted" role="status" aria-live="polite">{status}</p>
    </div>
  );
}
