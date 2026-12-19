import { FORMATS, type FormatValue } from "@/lib/formats";

export type Capability = "always" | "never" | "configurable";
export type DecodeOptions = {
  color_space_override?: string | null;
  auto_rotate?: boolean;
  memory_limit_mb?: number | null;
};
export type Settings = {
  target: FormatValue; lossless: boolean; quality: number; effort: number;
  keepExif: boolean; keepXmp: boolean; chroma: "" | "Yuv444" | "Yuv422" | "Yuv420";
  pngFilter: "" | "Sub" | "Up" | "Average" | "Paeth";
  jxlNoise: boolean; jxlGaborish: boolean; autoRotate: boolean;
  memoryLimit: string; colorOverride: "" | "Srgb" | "Linear" | "DisplayP3";
};

export const DEFAULTS: Settings = {
  target: "webp", lossless: false, quality: 80, effort: 5, keepExif: false, keepXmp: false,
  chroma: "", pngFilter: "", jxlNoise: false, jxlGaborish: false, autoRotate: true,
  memoryLimit: "512", colorOverride: "",
};

export const defaultEffort = (target: FormatValue) => FORMATS.find((f) => f.value === target)!.effort;

export function availability(s: Settings, capability: Capability | null) {
  const t = s.target;
  const lossless = capability === "always" || (capability === "configurable" && s.lossless);
  return {
    lossless,
    canChooseCompression: capability === "configurable",
    chroma: t === "jpeg" && !lossless,
    pngFilter: t === "png",
    jxl: t === "jxl" && !lossless,
    exif: t === "png" || t === "webp" || t === "avif",
    xmp: t === "webp" || t === "avif",
  };
}
export type Availability = ReturnType<typeof availability>;

export const buildDecode = (s: Settings): DecodeOptions => ({
  color_space_override: s.colorOverride || null,
  auto_rotate: s.autoRotate,
  memory_limit_mb: s.memoryLimit ? Number(s.memoryLimit) : null,
});

export function buildEncode(s: Settings, a: Availability) {
  return {
    compression: a.lossless ? "Lossless" : { Lossy: { quality: s.quality } },
    bit_depth: "Eight",
    chroma_subsampling: a.chroma ? s.chroma || null : null,
    png_filter: a.pngFilter ? s.pngFilter || null : null,
    effort: s.effort,
    jxl_noise_synthesis: a.jxl && s.jxlNoise,
    jxl_gaborish: a.jxl && s.jxlGaborish,
    metadata_retention: { exif: a.exif && s.keepExif, iptc: false, xmp: a.xmp && s.keepXmp },
  };
}
