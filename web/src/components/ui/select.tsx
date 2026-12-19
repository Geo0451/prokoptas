import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type SelectOption = { value: string; label: string; disabled?: boolean };

type Props = {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  label?: string;
  placeholder?: string;
};

export function Select({ value, options, onChange, disabled, className, label, placeholder = "Select" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const [activeIndex, setActiveIndex] = useState(selectedIndex);

  const firstEnabled = () => options.findIndex((option) => !option.disabled);
  const lastEnabled = () => {
    for (let i = options.length - 1; i >= 0; i--) {
      if (!options[i].disabled) return i;
    }
    return -1;
  };

  const openMenu = () => {
    if (disabled) return;
    const current = selected && !selected.disabled ? selectedIndex : firstEnabled();
    setActiveIndex(current >= 0 ? current : 0);
    setOpen(true);
  };

  const closeMenu = () => setOpen(false);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    closeMenu();
    triggerRef.current?.focus();
  };

  const stepActive = (direction: 1 | -1) => {
    if (!options.length) return;
    let index = activeIndex;
    for (let count = 0; count < options.length; count++) {
      index = (index + direction + options.length) % options.length;
      if (!options[index].disabled) {
        setActiveIndex(index);
        return;
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (open && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      choose(activeIndex);
      return;
    }
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (open) stepActive(1);
        else openMenu();
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) stepActive(-1);
        else openMenu();
        break;
      case "Home": {
        if (!open) break;
        event.preventDefault();
        const index = firstEnabled();
        if (index >= 0) setActiveIndex(index);
        break;
      }
      case "End": {
        if (!open) break;
        event.preventDefault();
        const index = lastEnabled();
        if (index >= 0) setActiveIndex(index);
        break;
      }
      case "Escape":
        if (open) {
          event.preventDefault();
          closeMenu();
        }
        break;
      case "Tab":
        if (open) closeMenu();
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-line/10 bg-field px-3 text-left text-sm text-ink outline-none transition-colors duration-[var(--duration-fast)] hover:border-line/15 focus-visible:border-accent/60 focus-visible:ring-2 focus-visible:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-40",
          open && "border-line/20",
          className,
        )}
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          fill="none"
          className={cn("h-4 w-4 shrink-0 text-muted transition-transform duration-[var(--duration-fast)]", open && "rotate-180")}
        >
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-64 overflow-auto rounded-md border border-line/15 bg-raised p-1 shadow-[0_12px_32px_rgb(0_0_0/0.55)]"
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            return (
              <button
                key={option.value}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled}
                disabled={option.disabled}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => {
                  if (!option.disabled) setActiveIndex(index);
                }}
                onClick={() => choose(index)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-[6px] px-2 py-2 text-left text-sm outline-none transition-colors duration-[var(--duration-fast)]",
                  option.disabled && "pointer-events-none opacity-40",
                  isSelected ? "bg-line/10 text-ink" : "text-muted hover:bg-line/5 hover:text-ink",
                  isActive && !isSelected && "bg-line/5 text-ink",
                )}
              >
                <span className="truncate">{option.label}</span>
                {isSelected && (
                  <svg aria-hidden viewBox="0 0 16 16" fill="none" className="h-4 w-4 shrink-0 text-accent">
                    <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
