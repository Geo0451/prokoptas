import { useId } from "react";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import { cn } from "@/lib/utils";

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
  nowrap?: boolean;
  trailing?: React.ReactNode;
};

export function Segmented<T extends string>({ label, value, options, onValueChange, disabled, nowrap, trailing }: Props<T>) {
  return (
    <div className={cn("flex items-stretch gap-1 rounded-md border border-line/10 bg-field p-1", disabled && "opacity-50")}>
      <ToggleGroup.Root
        type="single"
        value={value}
        disabled={disabled}
        aria-label={label}
        onValueChange={(next) => next && onValueChange(next as T)}
        className={cn("flex min-w-0 flex-1 gap-1", !nowrap && "flex-wrap")}
      >
        {options.map((option) => (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            className={cn(
              "relative flex min-h-8 grow items-center justify-center rounded-[6px] px-1.5 py-1 text-center text-sm text-muted outline-none transition-colors duration-[var(--duration-fast)] hover:text-ink focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent data-[state=on]:bg-raised data-[state=on]:text-ink data-[state=on]:ring-1 data-[state=on]:ring-inset data-[state=on]:ring-line/10",
              nowrap && "basis-0",
            )}
          >
            {option.label}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
      {trailing}
    </div>
  );
}
