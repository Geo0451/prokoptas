import { FORMATS, type FormatValue } from "@/lib/formats";

export type Capability = "always" | "never" | "configurable";
export type Preset = "none" | "web-optimized" | "max-quality-archive" | "social-media";
export type DecodeOptions = {
  strict_metadata?: boolean;
  color_space_override?: string | null;
  auto_rotate?: boolean;
  demosaic_quality?: string;
  memory_limit_mb?: number | null;
};
export type Settings = {
  target: FormatValue; preset: Preset; lossless: boolean; quality: number; effort: number;
  keepExif: boolean; keepXmp: boolean; chroma: "" | "Yuv444" | "Yuv422" | "Yuv420";
  bitDepth: "Eight" | "Sixteen"; pngFilter: "" | "Sub" | "Up" | "Average" | "Paeth";
  jxlNoise: boolean; jxlGaborish: boolean; autoRotate: boolean; strictMetadata: boolean;
  memoryLimit: string; resize: string; crop: string; colorOverride: "" | "Srgb" | "Linear" | "DisplayP3";
  demosaic: "Fast" | "HighQuality";
};

export const DEFAULTS: Settings = {
  target: "webp", preset: "none", lossless: false, quality: 80, effort: 5, keepExif: false, keepXmp: false,
  chroma: "", bitDepth: "Eight", pngFilter: "", jxlNoise: false, jxlGaborish: false, autoRotate: true,
  strictMetadata: false, memoryLimit: "512", resize: "", crop: "", colorOverride: "", demosaic: "Fast",
};

export const defaultEffort = (target: FormatValue) => FORMATS.find((f) => f.value === target)!.effort;

export function availability(s: Settings, capability: Capability | null) {
  const t = s.target;
  const lossless = capability === "always" || (capability === "configurable" && s.lossless);
  return {
    lossless,
    canChooseCompression: capability === "configurable",
    chroma: t === "jpeg" && !lossless,
    bit16: t === "png" || t === "tiff",
    pngFilter: t === "png",
    jxl: t === "jxl" && !lossless,
    exif: t === "png" || t === "webp" || t === "avif",
    xmp: t === "webp" || t === "avif",
    preset: {
      "web-optimized": t === "webp" || t === "avif",
      "max-quality-archive": ["png", "tiff", "bmp", "webp", "jxl"].includes(t),
      "social-media": t === "jpeg",
    } as Record<Exclude<Preset, "none">, boolean>,
  };
}
export type Availability = ReturnType<typeof availability>;

export function applyPreset(s: Settings, preset: Preset): Settings {
  const base: Settings = { ...s, preset, keepExif: false, keepXmp: false, resize: "" };
  if (preset === "web-optimized") return { ...base, lossless: false, quality: 75, bitDepth: "Eight" };
  if (preset === "social-media") return { ...base, lossless: false, quality: 82, bitDepth: "Eight", resize: "1350" };
  if (preset === "max-quality-archive") {
    return {
      ...base, lossless: true, quality: 75, effort: 10,
      bitDepth: s.target === "png" || s.target === "tiff" ? "Sixteen" : "Eight",
      keepExif: s.target === "png" || s.target === "webp", keepXmp: s.target === "webp",
    };
  }
  return base;
}

export const buildDecode = (s: Settings): DecodeOptions => ({
  strict_metadata: s.strictMetadata,
  color_space_override: s.colorOverride || null,
  auto_rotate: s.autoRotate,
  demosaic_quality: s.demosaic,
  memory_limit_mb: s.memoryLimit ? Number(s.memoryLimit) : null,
});

export function buildEncode(s: Settings, a: Availability) {
  let crop = null;
  const text = s.crop.trim();
  if (text) {
    const v = text.split(/[\s,]+/).filter(Boolean).map(Number);
    if (v.length !== 4 || v.some((n) => !Number.isInteger(n) || n < 0)) {
      throw { code: "invalid_options", message: "Crop must be four non-negative integers: x, y, width, height." };
    }
    crop = { x: v[0], y: v[1], width: v[2], height: v[3] };
  }
  return {
    compression: a.lossless ? "Lossless" : { Lossy: { quality: s.quality } },
    bit_depth: a.bit16 ? s.bitDepth : "Eight",
    chroma_subsampling: a.chroma ? s.chroma || null : null,
    png_filter: a.pngFilter ? s.pngFilter || null : null,
    effort: s.effort,
    jxl_noise_synthesis: a.jxl && s.jxlNoise,
    jxl_gaborish: a.jxl && s.jxlGaborish,
    metadata_retention: { exif: a.exif && s.keepExif, iptc: false, xmp: a.xmp && s.keepXmp },
    resize_long_edge: s.resize ? Number(s.resize) : null,
    crop,
  };
}
