import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "motion/react";
import { Button } from "@/components/ui/button";
import { getMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

const MIN = 0.1;
const MAX = 64;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
type Drag = { mode: "pan"; sx: number; sy: number; px: number; py: number } | { mode: "compare" };
type Props = { beforeUrl: string; afterUrl: string | null };

export function Compare({ beforeUrl, afterUrl }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const space = useRef(false);
  const scale = useMotionValue(1);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const split = useMotionValue(50);
  const [pct, setPct] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const reduced = useReducedMotion();
  const tokens = getMotion();
  const hasResult = Boolean(afterUrl);

  const clip = useTransform(split, (v) => `inset(0 0 0 ${v}%)`);
  const dividerLeft = useTransform(split, (v) => `${v}%`);
  const inverse = useTransform(scale, (v) => 1 / v);
  const percent = useTransform(scale, (v) => `${Math.round(v * 100)}%`);
  useMotionValueEvent(split, "change", (v) => setPct(Math.round(v)));
  useMotionValueEvent(scale, "change", (v) => setZoom(v));

  const stopAll = () => { scale.stop(); x.stop(); y.stop(); };

  const place = (nz: number, nx: number, ny: number, smooth: boolean) => {
    const r = stage.current?.getBoundingClientRect();
    if (!r) return;
    const mx = Math.max(0, ((nz - 1) * r.width) / 2);
    const my = Math.max(0, ((nz - 1) * r.height) / 2);
    const tx = clamp(nx, -mx, mx);
    const ty = clamp(ny, -my, my);
    if (smooth && !reduced) {
      const options = { duration: tokens.base, ease: tokens.easeOut };
      animate(scale, nz, options); animate(x, tx, options); animate(y, ty, options);
    } else {
      scale.set(nz); x.set(tx); y.set(ty);
    }
  };

  const zoomBy = (factor: number, ax?: number, ay?: number, smooth = false) => {
    stopAll();
    const r = stage.current?.getBoundingClientRect();
    if (!r) return;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const z = scale.get();
    const nz = clamp(z * factor, MIN, MAX);
    const px = (ax ?? cx) - cx;
    const py = (ay ?? cy) - cy;
    place(nz, px - ((px - x.get()) / z) * nz, py - ((py - y.get()) / z) * nz, smooth);
  };

  const moveSplit = (clientX: number) => {
    const r = layer.current?.getBoundingClientRect();
    if (r && r.width) split.set(clamp(((clientX - r.left) / r.width) * 100, 0, 100));
  };

  useEffect(() => {
    stopAll();
    drag.current = null;
    setPanning(false);
    place(1, 0, 0, false);
    split.set(50);
  }, [beforeUrl, afterUrl]);

  useEffect(() => {
    const el = stage.current;
    if (!el || !hasResult) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * el.clientHeight : e.deltaY;
      zoomBy(Math.exp(-d * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasResult]);

  useEffect(() => {
    const interactive = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || Boolean(target.closest("input,select,textarea,button,a,[role=button],[contenteditable=true]")));
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || interactive(e.target)) return;
      space.current = true;
      if (hasResult && scale.get() > 1) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") space.current = false; };
    const release = () => {
      space.current = false;
      drag.current = null;
      setPanning(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [hasResult]);

  return (
    <section aria-label="Before and after comparison" className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="font-medium text-ink">Canvas</span>
        <span className="hidden flex-1 font-mono text-[11px] sm:block">Scroll to zoom · Shift/Space-drag to pan · up to 64×</span>
        <span className="flex-1 sm:hidden" />
        <Button className="h-7 px-2.5 text-xs" aria-label="Zoom out" disabled={zoom <= MIN} onClick={() => zoomBy(1 / 1.2, undefined, undefined, true)}>−</Button>
        <motion.span aria-live="polite" className="min-w-12 text-center font-mono text-xs tabular-nums text-ink">{percent}</motion.span>
        <Button className="h-7 px-2.5 text-xs" aria-label="Zoom in" disabled={zoom >= MAX} onClick={() => zoomBy(1.2, undefined, undefined, true)}>+</Button>
        <Button className="h-7 px-2.5 text-xs" disabled={zoom === 1} onClick={() => { stopAll(); place(1, 0, 0, true); }}>Fit</Button>
      </div>
      <div
        ref={stage}
        role={hasResult ? "slider" : "img"}
        tabIndex={hasResult ? 0 : -1}
        aria-label="Before and after image comparison"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct} percent before, ${100 - pct} percent after`}
        style={{ aspectRatio: ratio, width: `min(100%, ${70 * ratio}vh)` }}
        className={cn(
          "relative mx-auto touch-pan-y select-none overflow-hidden rounded-md border border-line/10 bg-field outline-none focus-visible:ring-2 focus-visible:ring-accent",
          hasResult && (panning ? "cursor-grabbing" : "cursor-ew-resize"),
        )}
        onPointerDown={(e) => {
          if (!hasResult) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          stopAll();
          if ((space.current || e.shiftKey) && scale.get() > 1) {
            drag.current = { mode: "pan", sx: e.clientX, sy: e.clientY, px: x.get(), py: y.get() };
            setPanning(true);
          } else {
            drag.current = { mode: "compare" };
            moveSplit(e.clientX);
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (d.mode === "pan") place(scale.get(), d.px + e.clientX - d.sx, d.py + e.clientY - d.sy, false);
          else moveSplit(e.clientX);
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          drag.current = null;
          setPanning(false);
        }}
        onPointerCancel={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          drag.current = null;
          setPanning(false);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setPanning(false);
        }}
        onKeyDown={(e) => {
          if (!hasResult) return;
          const step = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -5 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 5 : 0;
          if (step) { e.preventDefault(); split.set(clamp(split.get() + step, 0, 100)); }
          else if (e.key === "Home") { e.preventDefault(); split.set(0); }
          else if (e.key === "End") { e.preventDefault(); split.set(100); }
        }}
      >
        <motion.div ref={layer} style={{ x, y, scale }} className="absolute inset-0 origin-center">
          <img src={beforeUrl} alt="Original image preview" draggable={false} onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 4 / 3)} className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain" />
          {afterUrl && (
            <>
              <motion.div style={{ clipPath: clip }} className="absolute inset-0">
                <img src={afterUrl} alt="Converted image preview" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain" />
              </motion.div>
              <motion.div
                style={{ left: dividerLeft, x: "-50%", scaleX: inverse }}
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink/80"
              />
              <motion.span
                style={{ left: dividerLeft, x: "-50%", y: "-50%", scale: inverse }}
                className="pointer-events-none absolute top-1/2 flex h-10 w-7 items-center justify-center gap-1 rounded-full bg-ink shadow-[0_2px_10px_rgb(0_0_0/0.55)]"
              >
                <span className="h-3 w-0.5 rounded bg-canvas" />
                <span className="h-3 w-0.5 rounded bg-canvas" />
              </motion.span>
            </>
          )}
        </motion.div>
        <span className="absolute left-3 top-3 rounded bg-ink/90 px-2 py-0.5 font-mono text-[11px] text-canvas">Before</span>
        {hasResult && <span className="absolute right-3 top-3 rounded bg-ink/90 px-2 py-0.5 font-mono text-[11px] text-canvas">After</span>}
      </div>
      {hasResult && (
        <p className="flex justify-between text-xs text-muted"><span>Drag to compare</span><span className="font-mono tabular-nums text-ink">{pct}% / {100 - pct}%</span></p>
      )}
    </section>
  );
}
