import { cn } from "@/lib/utils";

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn("w-full rounded-md bg-surface px-4 py-3 text-sm text-ink shadow-inset outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50", className)}
      {...props}
    />
  );
}
