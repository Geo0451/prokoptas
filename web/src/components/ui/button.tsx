import { forwardRef } from "react";
import { motion, type HTMLMotionProps } from "motion/react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { getMotion } from "@/lib/motion";

const buttonVariants = cva(
  "relative inline-flex select-none items-center justify-center rounded-md px-6 py-3 font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50",
  { variants: { tone: { neutral: "", accent: "text-accent-ink" } }, defaultVariants: { tone: "neutral" } },
);

type ButtonProps = HTMLMotionProps<"button"> & VariantProps<typeof buttonVariants>;

// Neumorphic press without animating box-shadow: a raised layer and an inset
// layer cross-fade (opacity) while the whole button scales (transform).
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, tone, children, ...props }, ref) => {
  const motionTokens = getMotion();
  const transition = { duration: motionTokens.fast, ease: motionTokens.easeOut };
  return (
    <motion.button
      ref={ref}
      initial="rest"
      animate="rest"
      whileTap="pressed"
      variants={{ rest: { scale: 1 }, pressed: { scale: 0.98 } }}
      transition={transition}
      className={cn(buttonVariants({ tone }), className)}
      {...props}
    >
      <motion.span
        aria-hidden
        variants={{ rest: { opacity: 1 }, pressed: { opacity: 0 } }}
        transition={transition}
        className={cn("absolute inset-0 rounded-[inherit] shadow-raised-sm", tone === "accent" ? "bg-accent-tint" : "bg-surface")}
      />
      <motion.span
        aria-hidden
        variants={{ rest: { opacity: 0 }, pressed: { opacity: 1 } }}
        transition={transition}
        className={cn("absolute inset-0 rounded-[inherit] shadow-inset", tone === "accent" ? "bg-accent-tint" : "bg-surface")}
      />
      <span className="relative z-10 flex items-center gap-2">{children as React.ReactNode}</span>
    </motion.button>
  );
});
Button.displayName = "Button";
