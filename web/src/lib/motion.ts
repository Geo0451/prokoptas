// Reads motion tokens from tokens.css so durations/easing are defined in one place.
type Bezier = [number, number, number, number];
export type MotionTokens = { fast: number; base: number; slow: number; easeOut: Bezier; easeInOut: Bezier };

let cached: MotionTokens | undefined;
const read = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const seconds = (name: string) => parseFloat(read(name)) / 1000;
const bezier = (name: string) => (read(name).match(/-?[\d.]+/g) ?? []).map(Number) as Bezier;

export function getMotion(): MotionTokens {
  cached ??= {
    fast: seconds("--duration-fast"),
    base: seconds("--duration-base"),
    slow: seconds("--duration-slow"),
    easeOut: bezier("--ease-out"),
    easeInOut: bezier("--ease-in-out"),
  };
  return cached;
}
