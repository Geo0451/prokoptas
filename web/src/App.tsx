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
import { availability, buildDecode, DEFAULTS, defaultEffort, type Settings } from "@/lib/settings";
import { useConvert } from "@/lib/useConvert";

export default function App() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const c = useConvert(s.target);
  const avail = availability(s, c.capability);
  const format = FORMATS.find((f) => f.value === s.target)!;
  const tokens = getMotion();
  const fade = {
    initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -4 },
    transition: { duration: tokens.base, ease: tokens.easeOut },
  };

  return (
    <main className="min-h-dvh bg-canvas font-sans text-ink">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <header className="mb-8 flex items-center justify-between gap-4 border-b border-line/10 pb-4">
          <h1 className="text-lg font-medium tracking-tight text-ink">Prokoptas</h1>
          <RuntimeStatus info={c.info} failed={c.coreFailed} />
        </header>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
          <section aria-label="Source" className="min-w-0 space-y-5 rounded-lg border border-line/10 bg-surface p-5 sm:p-6">
            <DropZone file={c.file} disabled={c.busy} onFile={(f) => void c.selectFile(f, buildDecode(s))} />
            <AnimatePresence>
              {c.file && (
                <motion.div key="summary" {...fade} className="flex items-center justify-between gap-3 font-mono text-xs text-muted">
                  <span>Detected <span className="uppercase text-ink">{c.detected ?? "unknown"}</span></span>
                  <Button className="h-7 px-2.5 text-xs" disabled={c.busy} onClick={c.clear}>Clear</Button>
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

          <section aria-label="Output options" className="min-w-0 rounded-lg border border-line/10 bg-surface p-5 sm:p-6">
            <Options
              s={s}
              avail={avail}
              capability={c.capability}
              busy={c.busy}
              canConvert={Boolean(c.file && c.detected && c.info && c.capability && !isWorkingPhase(c.phase))}
              coreFailed={c.coreFailed}
              error={c.error}
              status={c.status}
              onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))}
              onTarget={(t: FormatValue) => {
                setS((prev) => ({ ...prev, target: t, effort: defaultEffort(t) }));
                if (!isWorkingPhase(c.phase)) c.clearResult();
              }}
              onConvert={() => void c.convert(s, avail, format)}
            />
          </section>
        </div>

        <footer className="mt-8 flex justify-between border-t border-line/10 pt-4 font-mono text-[11px] text-muted">
          <span>Prokoptas Core</span>
          <span>Local processing · No upload</span>
        </footer>
      </div>
    </main>
  );
}
