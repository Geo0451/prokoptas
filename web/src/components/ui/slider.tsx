import * as SliderPrimitive from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

export function Slider({ className, ...props }: React.ComponentProps<typeof SliderPrimitive.Root>) {
  return (
    <SliderPrimitive.Root
      className={cn(
        "relative flex h-8 w-full touch-none select-none items-center data-[disabled]:cursor-not-allowed",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-raised">
        <SliderPrimitive.Range className="absolute h-full bg-accent" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="block h-5 w-5 rounded-full border border-line/20 bg-ink shadow-[0_1px_2px_rgb(0_0_0/0.4)] outline-none transition-colors duration-[var(--duration-fast)] hover:border-line/30 focus-visible:ring-2 focus-visible:ring-accent data-[disabled]:opacity-40" />
    </SliderPrimitive.Root>
  );
}
