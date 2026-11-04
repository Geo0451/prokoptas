import type { Config } from "tailwindcss";

// Every value resolves to a CSS variable defined in src/styles/tokens.css.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "rgb(var(--color-surface) / <alpha-value>)",
        ink: "rgb(var(--color-ink) / <alpha-value>)",
        muted: "rgb(var(--color-muted) / <alpha-value>)",
        accent: "rgb(var(--color-accent) / <alpha-value>)",
        "accent-tint": "rgb(var(--color-accent-tint) / <alpha-value>)",
        "accent-ink": "rgb(var(--color-accent-ink) / <alpha-value>)",
        danger: "rgb(var(--color-danger) / <alpha-value>)",
      },
      boxShadow: {
        raised: "var(--shadow-raised)",
        "raised-sm": "var(--shadow-raised-sm)",
        inset: "var(--shadow-inset)",
        "inset-sm": "var(--shadow-inset-sm)",
      },
      borderRadius: { md: "var(--radius-md)", lg: "var(--radius-lg)" },
      fontFamily: { sans: "var(--font-sans)", mono: "var(--font-mono)" },
    },
  },
} satisfies Config;
