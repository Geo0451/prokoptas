import { forwardRef } from "react";
import { motion, type HTMLMotionProps } from "motion/react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { getMotion } from "@/lib/motion";

const buttonVariants = cva(
  "inline-flex h-10 select-none items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium outline-none transition-[background-color,border-color,color] duration-[var(--duration-fast)] ease-[var(--ease-out)] focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      tone: {
        neutral: "border-line/10 bg-raised/60 text-ink hover:border-line/15 hover:bg-raised",
        accent: "border-transparent bg-ink text-canvas hover:bg-white",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

type ButtonProps = HTMLMotionProps<"button"> & VariantProps<typeof buttonVariants>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, tone, children, ...props }, ref) => {
  const motionTokens = getMotion();
  return (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: motionTokens.fast, ease: motionTokens.easeOut }}
      className={cn(buttonVariants({ tone }), className)}
      {...props}
    >
      {children}
    </motion.button>
  );
});
Button.displayName = "Button";
