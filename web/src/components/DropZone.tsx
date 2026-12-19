import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getMotion } from "@/lib/motion";
import { cn, formatBytes } from "@/lib/utils";

type Props = { file: File | null; onFile: (file: File) => void; disabled?: boolean };

export function DropZone({ file, onFile, disabled }: Props) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const tokens = getMotion();
  const transition = { duration: tokens.base, ease: tokens.easeOut };
  const open = () => !disabled && inputRef.current?.click();

  const stopDragging = () => {
    dragDepth.current = 0;
    setDragging(false);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      }}
      onDragEnter={(event) => {
        event.preventDefault();
        if (disabled) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        if (disabled) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        stopDragging();
        const dropped = event.dataTransfer.files[0];
        if (dropped && !disabled) onFile(dropped);
      }}
      className={cn(
        "relative cursor-pointer rounded-lg border border-dashed px-6 py-12 text-center outline-none transition-colors duration-[var(--duration-fast)] focus-visible:ring-2 focus-visible:ring-accent",
        dragging ? "border-accent/70 bg-raised/60" : "border-line/15 bg-field hover:border-line/25",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif,.avif,.jxl,.cr2,.nef,.arw,.dng"
        className="hidden"
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const picked = event.target.files?.[0];
          if (picked) onFile(picked);
          event.target.value = "";
        }}
      />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={file ? file.name : "empty"}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={transition}
        >
          {file ? (
            <>
              <p className="truncate text-sm font-medium text-ink">{file.name}</p>
              <p className="mt-1 font-mono text-xs text-muted">{formatBytes(file.size)} · Click to replace</p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-ink">Drop an image here</p>
              <p className="mt-1 text-xs text-muted">or click to browse · PNG, JPEG, WebP, AVIF, HEIC…</p>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
