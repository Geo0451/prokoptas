export const FORMATS = [
  { value: "webp", label: "WebP", ext: "webp", mime: "image/webp", effort: 5 },
  { value: "avif", label: "AVIF", ext: "avif", mime: "image/avif", effort: 8 },
  { value: "jpeg", label: "JPEG", ext: "jpg", mime: "image/jpeg", effort: 5 },
  { value: "png", label: "PNG", ext: "png", mime: "image/png", effort: 5 },
  { value: "jxl", label: "JPEG XL", ext: "jxl", mime: "image/jxl", effort: 5 },
  { value: "tiff", label: "TIFF", ext: "tiff", mime: "image/tiff", effort: 5 },
  { value: "bmp", label: "BMP", ext: "bmp", mime: "image/bmp", effort: 5 },
] as const;

export type Format = (typeof FORMATS)[number];
export type FormatValue = Format["value"];
