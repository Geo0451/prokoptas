import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Compare } from "@/components/Compare";
import { DropZone } from "@/components/DropZone";
import { Options } from "@/components/Options";
import { PreviewLoader } from "@/components/PreviewLoader";
import { StageProgressCard, isWorkingPhase } from "@/components/ProcessingStatus";
import { ResultCard } from "@/components/ResultCard";
import { RuntimeStatus } from "@/components/RuntimeStatus";
import { Button } from "@/components/ui/button";
import { FORMATS, type FormatValue } from "@/lib/formats";
import { getMotion } from "@/lib/motion";
import { applyPreset, availability, buildDecode, DEFAULTS, defaultEffort, type Preset, type Settings } from "@/lib/settings";
import { useConvert } from "@/lib/useConvert";

export default function App() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const c = useConvert(s.target);
  const avail = availability(s, c.capability);
  const format = FORMATS.find((f) => f.value === s.target)!;
  const tokens = getMotion();
  const fade = {
    initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 },
    transition: { duration: tokens.base, ease: tokens.easeOut },
  };

  return (
    <main className="min-h-dvh bg-surface px-4 py-8 font-sans text-ink">
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-6 flex items-baseline justify-between">
          <h1 className="text-xl font-semibold tracking-wide">PROKOPTAS</h1>
          <RuntimeStatus info={c.info} failed={c.coreFailed} />
        </header>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <section aria-label="Source" className="min-w-0 space-y-5 rounded-lg bg-surface p-5 shadow-raised">
            <DropZone file={c.file} disabled={c.busy} onFile={(f) => void c.selectFile(f, buildDecode(s))} />
            <AnimatePresence>
              {c.file && (
                <motion.div key="summary" {...fade} className="flex items-center justify-between font-mono text-xs text-muted">
                  <span>Detected: <span className="uppercase text-ink">{c.detected ?? "unknown"}</span></span>
                  <Button className="px-3 py-1.5 text-xs" disabled={c.busy} onClick={c.clear}>Clear</Button>
                </motion.div>
              )}
              {c.file && !c.beforeUrl && isWorkingPhase(c.phase) && (
                <motion.div key="preview-loader" {...fade}>
                  <PreviewLoader phase={c.phase} />
                </motion.div>
              )}
              {c.busy && c.beforeUrl && (
                <motion.div key="convert-progress" {...fade}>
                  <StageProgressCard phase={c.phase} startedAt={c.startedAt} target={format.label} />
                </motion.div>
              )}
              {c.beforeUrl && (
                <motion.div key="compare" {...fade}>
                  <Compare beforeUrl={c.beforeUrl} afterUrl={c.afterUrl} />
                </motion.div>
              )}
            </AnimatePresence>
            <ResultCard result={c.result} sourceSize={c.file?.size ?? 0} />
          </section>

          <section aria-label="Output options" className="min-w-0 rounded-lg bg-surface p-5 shadow-raised">
            <Options
              s={s}
              avail={avail}
              capability={c.capability}
              busy={c.busy}
              canConvert={Boolean(c.file && c.detected && c.info && c.capability && !isWorkingPhase(c.phase))}
              coreFailed={c.coreFailed}
              error={c.error}
              status={c.status}
              phase={c.phase}
              startedAt={c.startedAt}
              onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))}
              onTarget={(t: FormatValue) => {
                setS((prev) => ({ ...prev, target: t, preset: "none", effort: defaultEffort(t) }));
                if (!isWorkingPhase(c.phase)) c.clearResult();
              }}
              onPreset={(p: Preset) => setS((prev) => applyPreset(prev, p))}
              onConvert={() => void c.convert(s, avail, format)}
            />
          </section>
        </div>
        <footer className="mt-8 flex justify-between font-mono text-[10px] text-muted">
          <span>PROKOPTAS CORE</span>
          <span>Local processing · No upload</span>
        </footer>
      </div>
    </main>
  );
}
