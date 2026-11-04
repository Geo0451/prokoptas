import { useId } from "react";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import { motion } from "motion/react";
import { getMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
  nowrap?: boolean;
};

export function Segmented<T extends string>({ label, value, options, onValueChange, disabled, nowrap }: Props<T>) {
  const pillId = useId();
  const tokens = getMotion();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      disabled={disabled}
      aria-label={label}
      onValueChange={(next) => next && onValueChange(next as T)}
      className={cn("flex gap-1 rounded-md bg-surface p-1.5 shadow-inset", !nowrap && "flex-wrap", disabled && "opacity-60")}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={cn("relative grow rounded-md px-4 py-2 text-center text-sm text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent data-[state=on]:font-medium data-[state=on]:text-accent-ink", nowrap && "basis-0")}
        >
          {option.value === value && (
            <motion.span
              layoutId={pillId}
              transition={{ duration: tokens.base, ease: tokens.easeOut }}
              className="absolute inset-0 rounded-md bg-accent-tint shadow-raised-sm"
            />
          )}
          <span className="relative z-10">{option.label}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
