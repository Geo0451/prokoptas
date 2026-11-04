import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn("relative h-7 w-12 shrink-0 rounded-full bg-surface p-1 shadow-inset outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50", className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block h-5 w-5 rounded-full bg-muted shadow-raised-sm transition-transform motion-reduce:transition-none [transition-duration:var(--duration-fast)] [transition-timing-function:var(--ease-out)] data-[state=checked]:translate-x-5 data-[state=checked]:bg-accent" />
    </SwitchPrimitive.Root>
  );
}
