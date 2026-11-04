import { call } from "@/lib/core";
import type { DecodeOptions } from "@/lib/settings";

const NATIVE: Record<string, string> = {
  png: "image/png", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", bmp: "image/bmp",
};

const canDisplay = (url: string) => {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => true, () => false);
};

// Browser-native formats skip WASM; everything else (or any decode failure) goes Core -> PNG.
export async function makePreview(bytes: Uint8Array, format: string, decode: DecodeOptions): Promise<string> {
  const mime = NATIVE[format];
  if (mime && decode.auto_rotate && !decode.color_space_override) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    if (await canDisplay(url)) return url;
    URL.revokeObjectURL(url);
  }
  const png = await call<Uint8Array>("convert", [
    bytes, "png", decode,
    { compression: "Lossless", bit_depth: "Eight", metadata_retention: { exif: false, iptc: false, xmp: false } },
  ]);
  return URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" }));
}
