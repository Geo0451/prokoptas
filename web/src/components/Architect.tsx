import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Field } from "@/components/Field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { getMotion } from "@/lib/motion";
import type { Availability, Settings } from "@/lib/settings";

type Props = { s: Settings; avail: Availability; disabled: boolean; onChange: (patch: Partial<Settings>) => void };

export function Architect({ s, avail, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const tokens = getMotion();
  const transition = { duration: tokens.base, ease: tokens.easeOut };
  const row = "flex items-center justify-between gap-3 text-sm text-ink";
  return (
    <div className="rounded-md bg-surface shadow-inset">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-md px-4 py-3 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span>Architect Mode <span className="ml-2 font-mono text-xs font-normal text-muted">Codec controls</span></span>
        <motion.span aria-hidden animate={{ rotate: open ? 45 : 0 }} transition={transition} className="text-lg text-accent-ink">+</motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={transition}
            className="grid grid-cols-1 gap-4 px-4 pb-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <Field label={<>{s.target === "avif" ? "Speed (higher = faster)" : "Encoder effort"}<output className="font-mono text-ink">{s.effort}</output></>}>
                <Slider min={0} max={10} step={1} value={[s.effort]} disabled={disabled} onValueChange={([v]) => onChange({ effort: v })} />
              </Field>
            </div>
            {s.target === "jpeg" && (
              <Field label="JPEG chroma subsampling">
                <Select value={s.chroma} disabled={disabled || !avail.chroma} onChange={(e) => onChange({ chroma: e.target.value as Settings["chroma"] })}>
                  <option value="">Default</option><option value="Yuv444">4:4:4</option><option value="Yuv422">4:2:2</option><option value="Yuv420">4:2:0</option>
                </Select>
              </Field>
            )}
            <Field label="Bit depth">
              <Select value={avail.bit16 ? s.bitDepth : "Eight"} disabled={disabled} onChange={(e) => onChange({ bitDepth: e.target.value as Settings["bitDepth"] })}>
                <option value="Eight">8-bit</option><option value="Ten" disabled>10-bit</option><option value="Twelve" disabled>12-bit</option>
                <option value="Sixteen" disabled={!avail.bit16}>16-bit</option>
              </Select>
            </Field>
            {s.target === "png" && (
              <Field label="PNG filter">
                <Select value={s.pngFilter} disabled={disabled} onChange={(e) => onChange({ pngFilter: e.target.value as Settings["pngFilter"] })}>
                  <option value="">Default</option><option value="Sub">Sub</option><option value="Up">Up</option><option value="Average">Average</option><option value="Paeth">Paeth</option>
                </Select>
              </Field>
            )}
            {s.target === "jxl" && (
              <div className="space-y-3 sm:col-span-2">
                <label className={row}>JXL noise synthesis<Switch checked={s.jxlNoise} disabled={disabled || !avail.jxl} onCheckedChange={(v) => onChange({ jxlNoise: v })} /></label>
                <label className={row}>JXL Gaborish<Switch checked={s.jxlGaborish} disabled={disabled || !avail.jxl} onCheckedChange={(v) => onChange({ jxlGaborish: v })} /></label>
              </div>
            )}
            <div className="space-y-3 sm:col-span-2">
              <label className={row}>Apply EXIF orientation<Switch checked={s.autoRotate} disabled={disabled} onCheckedChange={(v) => onChange({ autoRotate: v })} /></label>
              <label className={row}>Strict metadata checks<Switch checked={s.strictMetadata} disabled={disabled} onCheckedChange={(v) => onChange({ strictMetadata: v })} /></label>
            </div>
            <Field label="Decode memory limit (MiB)">
              <Input type="number" min={1} step={1} value={s.memoryLimit} disabled={disabled} onChange={(e) => onChange({ memoryLimit: e.target.value })} />
            </Field>
            <Field label="Resize long edge (px)">
              <Input type="number" min={1} step={1} placeholder="No resize" value={s.resize} disabled={disabled} onChange={(e) => onChange({ resize: e.target.value })} />
            </Field>
            <Field label="Crop (x, y, width, height)">
              <Input type="text" inputMode="numeric" placeholder="e.g. 0, 0, 800, 600" value={s.crop} disabled={disabled} onChange={(e) => onChange({ crop: e.target.value })} />
            </Field>
            <Field label="Interpret input color as">
              <Select value={s.colorOverride} disabled={disabled} onChange={(e) => onChange({ colorOverride: e.target.value as Settings["colorOverride"] })}>
                <option value="">Use detected/default</option><option value="Srgb">sRGB</option><option value="Linear">Linear</option><option value="DisplayP3">Display P3</option>
              </Select>
            </Field>
            <Field label="RAW demosaic (interpolation quality)" hint="High-quality demosaic is unavailable in this Core build.">
              <Select value={s.demosaic} disabled={disabled} onChange={(e) => onChange({ demosaic: e.target.value as Settings["demosaic"] })}>
                <option value="Fast">Fast</option>
                <option value="HighQuality">High quality (unsupported)</option>
              </Select>
            </Field>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
