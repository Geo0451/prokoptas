import { useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import type { ConvertResult } from "@/lib/useConvert";
import { getMotion } from "@/lib/motion";

type Props = { result: ConvertResult | null; sourceSize: number };

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;

export function ResultCard({ result, sourceSize }: Props) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const tokens = getMotion();
  const transition = { duration: tokens.base, ease: tokens.easeOut };
  const item = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } };
  const delta = result && sourceSize ? Math.round((1 - result.size / sourceSize) * 100) : null;

  return (
    <AnimatePresence>
      {result && (
        <motion.section
          key={result.url}
          initial="hidden"
          animate="show"
          exit={{ opacity: 0, y: -8 }}
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06 } } }}
          transition={transition}
          className="rounded-lg bg-surface p-6 shadow-raised-sm"
        >
          <motion.p variants={item} transition={transition} className="font-medium text-ink">
            Conversion ready
          </motion.p>
          <motion.dl variants={item} transition={transition} className="mt-3 grid grid-cols-3 gap-3 font-mono text-xs">
            <div>
              <dt className="text-muted">Size</dt>
              <dd className="text-ink">{size(result.size)}</dd>
            </div>
            <div>
              <dt className="text-muted">Change</dt>
              <dd className="text-ink">{delta === null ? "–" : `${delta > 0 ? "−" : "+"}${Math.abs(delta)}%`}</dd>
            </div>
            <div>
              <dt className="text-muted">Time</dt>
              <dd className="text-ink">{result.seconds.toFixed(1)}s</dd>
            </div>
          </motion.dl>
          <motion.div variants={item} transition={transition} className="mt-5">
            <a ref={linkRef} href={result.url} download={result.name} className="hidden" aria-hidden tabIndex={-1} />
            <Button tone="accent" onClick={() => linkRef.current?.click()}>
              Download {result.name}
            </Button>
          </motion.div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
