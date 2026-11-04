import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn("w-full rounded-md bg-surface px-4 py-3 text-sm text-ink shadow-inset outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50", className)}
      {...props}
    />
  );
}
