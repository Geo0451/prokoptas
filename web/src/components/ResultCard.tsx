import { useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import type { ConvertResult } from "@/lib/useConvert";
import { getMotion } from "@/lib/motion";
import { formatBytes } from "@/lib/utils";

type Props = { result: ConvertResult | null; sourceSize: number };

export function ResultCard({ result, sourceSize }: Props) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const tokens = getMotion();
  const transition = { duration: tokens.base, ease: tokens.easeOut };
  const item = { hidden: { opacity: 0, y: 4 }, show: { opacity: 1, y: 0 } };
  const delta = result && sourceSize > 0 ? Math.round((1 - result.size / sourceSize) * 100) : null;

  return (
    <AnimatePresence>
      {result && (
        <motion.section
          key={result.url}
          initial="hidden"
          animate="show"
          exit={{ opacity: 0, y: -4 }}
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
          transition={transition}
          className="rounded-md border border-line/10 bg-field p-4"
        >
          <div className="flex items-baseline justify-between gap-3">
            <motion.p variants={item} transition={transition} className="text-sm font-medium text-ink">
              Converted
            </motion.p>
            <motion.p variants={item} transition={transition} className="min-w-0 truncate font-mono text-[11px] text-muted">
              {result.name}
            </motion.p>
          </div>
          <motion.dl variants={item} transition={transition} className="mt-4 grid grid-cols-3 gap-4 border-t border-line/10 pt-4 font-mono text-xs tabular-nums">
            <div>
              <dt className="text-muted">Size</dt>
              <dd className="mt-1 text-ink">{formatBytes(result.size)}</dd>
            </div>
            <div>
              <dt className="text-muted">vs source</dt>
              <dd className="mt-1 text-ink">{delta === null ? "–" : delta === 0 ? "0%" : `${delta > 0 ? "−" : "+"}${Math.abs(delta)}%`}</dd>
            </div>
            <div>
              <dt className="text-muted">Time</dt>
              <dd className="mt-1 text-ink">{result.seconds.toFixed(1)}s</dd>
            </div>
          </motion.dl>
          <motion.div variants={item} transition={transition} className="mt-4">
            <a ref={linkRef} href={result.url} download={result.name} className="hidden" aria-hidden tabIndex={-1} />
            <Button tone="accent" onClick={() => linkRef.current?.click()}>
              Download
            </Button>
          </motion.div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
