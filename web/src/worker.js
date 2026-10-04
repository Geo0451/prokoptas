import * as core from "../pkg/prok_wasm.js";

const hardware = self.navigator?.hardwareConcurrency ?? 4;
// The "convert" worker gets the big pool; the "preview" worker stays small.
const wantedThreads =
  self.name === "preview" ? 2 : Math.max(2, Math.min(hardware, 16));
let threads = 1;

const ready = (async () => {
  const exports = await core.default();
  const diag = {
    worker: self.name,
    isolated: self.crossOriginIsolated === true,
    sharedArrayBuffer: typeof SharedArrayBuffer,
    memoryExported: Boolean(exports?.memory),
    threadedBuild: typeof core.initThreadPool === "function",
  };
  console.info("[prok worker]", diag);

  if (!diag.threadedBuild) return; // single-threaded build: nothing to start

  if (!diag.isolated) {
    throw {
      code: "threads_unavailable",
      message: `Threaded build loaded but page is not cross-origin isolated: ${JSON.stringify(diag)}`,
    };
  }
  try {
    await core.initThreadPool(wantedThreads);
    threads = wantedThreads;
  } catch (error) {
    throw {
      code: "thread_pool_failed",
      message: `${error?.message ?? error} (${JSON.stringify(diag)})`,
    };
  }
})();
ready.catch(() => {});

const api = {
  info: () => ({ version: core.version(), threads }),
  version: () => core.version(),
  probeFormat: (bytes) => core.probeFormat(bytes),
  losslessCapability: (format) => core.losslessCapability(format),
  convert: (bytes, target, decode, encode) =>
    core.convert(bytes, target, decode, encode),
};

function normalizeError(error) {
  if (error && typeof error === "object" && typeof error.code === "string") {
    return { code: error.code, message: String(error.message ?? "") };
  }
  return { code: "internal_error", message: String(error?.message ?? error) };
}

self.onmessage = async ({ data: { id, fn, args } }) => {
  try {
    await ready;
    const handler = api[fn];
    if (!handler)
      throw { code: "invalid_options", message: `unknown worker call: ${fn}` };
    const result = handler(...args);
    if (result instanceof Uint8Array) {
      self.postMessage({ id, result }, [result.buffer]);
    } else {
      self.postMessage({ id, result });
    }
  } catch (error) {
    self.postMessage({ id, error: normalizeError(error) });
  }
};
