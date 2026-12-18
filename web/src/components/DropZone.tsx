import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getMotion } from "@/lib/motion";
import { formatBytes } from "@/lib/utils";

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
    <motion.div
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
      animate={{ scale: dragging ? 1.015 : 1 }}
      transition={transition}
      className="relative cursor-pointer rounded-lg px-6 py-12 text-center outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span aria-hidden className="absolute inset-0 rounded-[inherit] bg-surface shadow-inset" />
      <motion.span
        aria-hidden
        initial={false}
        animate={{ opacity: dragging ? 1 : 0 }}
        transition={transition}
        className="absolute inset-0 rounded-[inherit] ring-2 ring-accent"
      />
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
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={transition}
          className="relative z-10"
        >
          {file ? (
            <>
              <p className="truncate font-medium text-ink">{file.name}</p>
              <p className="mt-1 font-mono text-xs text-muted">{formatBytes(file.size)} · click to replace</p>
            </>
          ) : (
            <>
              <p className="font-medium text-ink">Drop an image here</p>
              <p className="mt-1 text-sm text-muted">or click to browse · PNG, JPEG, WebP, AVIF, HEIC…</p>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}
