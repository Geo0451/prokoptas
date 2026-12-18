export type CoreError = { code: string; message: string };
type Pending = { resolve: (value: never) => void; reject: (error: CoreError) => void };

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(error: CoreError) {
  pending.forEach((entry) => entry.reject(error));
  pending.clear();
}

function spawn(): Worker {
  const instance = new Worker(new URL("../worker/core.worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = ({ data }: MessageEvent<{ id: number; result?: unknown; error?: CoreError }>) => {
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.error) {
      entry.reject(data.error);
      // A wasm trap can leave the instance unusable; start fresh next call.
      if (data.error.code === "internal_error") {
        instance.terminate();
        if (worker === instance) worker = undefined;
        failAll(data.error);
      }
    } else {
      entry.resolve(data.result as never);
    }
  };
  instance.onerror = (event) => {
    if (worker === instance) worker = undefined;
    instance.terminate();
    failAll({ code: "worker_error", message: event.message || "Worker failed to load" });
  };
  return instance;
}

export function call<T>(fn: string, args: unknown[] = []): Promise<T> {
  worker ??= spawn();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: never) => void, reject });
    try {
      worker!.postMessage({ id, fn, args });
    } catch (error) {
      pending.delete(id);
      reject(toCoreError(error));
    }
  });
}

export const toCoreError = (error: unknown): CoreError =>
  typeof error === "object" && error !== null && "code" in error
    ? (error as CoreError)
    : { code: "unknown", message: String(error) };
