import * as pkg from "../../pkg/prok_wasm.js";

type Wasm = {
  default: () => Promise<unknown>;
  initThreadPool?: (threads: number) => Promise<void>; // only in the threaded build
  version: () => string;
  probeFormat: (bytes: Uint8Array) => string | undefined;
  losslessCapability: (format: string) => string;
  convert: (bytes: Uint8Array, target: string, decode: unknown, encode: unknown) => Uint8Array;
};
const wasm = pkg as unknown as Wasm;

// Minimal worker-scope typing (avoids mixing the DOM and WebWorker libs).
const ctx = self as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<{ id: number; fn: string; args: unknown[] }>) => void) | null;
  crossOriginIsolated: boolean;
  navigator: { hardwareConcurrency?: number };
};

let threads = 1;
const ready = (async () => {
  await wasm.default();
  if (wasm.initThreadPool) {
    if (!ctx.crossOriginIsolated) {
      throw { code: "threads_unavailable", message: "Threaded build needs COOP/COEP headers." };
    }
    const wanted = Math.max(2, Math.min(ctx.navigator.hardwareConcurrency ?? 4, 16));
    try {
      await wasm.initThreadPool(wanted);
    } catch (error) {
      throw { code: "thread_pool_failed", message: `Thread pool failed to start: ${String((error as Error)?.message ?? error)}` };
    }
    threads = wanted;
  }
})();
ready.catch(() => {});

const api: Record<string, (...args: never[]) => unknown> = {
  info: () => ({ version: wasm.version(), threads }),
  probeFormat: (bytes: Uint8Array) => wasm.probeFormat(bytes),
  losslessCapability: (format: string) => wasm.losslessCapability(format),
  convert: (bytes: Uint8Array, target: string, decode: unknown, encode: unknown) =>
    wasm.convert(bytes, target, decode, encode),
};

const normalize = (error: unknown) =>
  typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string"
    ? { code: (error as { code: string }).code, message: String((error as { message?: unknown }).message ?? "") }
    : { code: "internal_error", message: String((error as Error)?.message ?? error) };

ctx.onmessage = async ({ data: { id, fn, args } }) => {
  try {
    await ready;
    const handler = api[fn];
    if (!handler) throw { code: "invalid_options", message: `unknown call: ${fn}` };
    const result = (handler as (...a: unknown[]) => unknown)(...args);
    if (result instanceof Uint8Array) ctx.postMessage({ id, result }, [result.buffer]);
    else ctx.postMessage({ id, result });
  } catch (error) {
    ctx.postMessage({ id, error: normalize(error) });
  }
};
