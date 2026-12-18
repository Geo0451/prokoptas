import { useCallback, useEffect, useRef, useState } from "react";
import { call, toCoreError, type CoreError } from "@/lib/core";
import { FORMATS, type Format, type FormatValue } from "@/lib/formats";
import { makePreview } from "@/lib/preview";
import { buildDecode, buildEncode, type Availability, type Capability, type DecodeOptions, type Settings } from "@/lib/settings";

export type ConvertResult = { url: string; name: string; size: number; seconds: number };

export function useConvert(target: FormatValue) {
  const [info, setInfo] = useState<{ version: string; threads: number } | null>(null);
  const [capabilities, setCapabilities] = useState<Partial<Record<FormatValue, Capability>>>({});
  const [file, setFile] = useState<File | null>(null);
  const [detected, setDetected] = useState<string | null>(null);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [coreFailed, setCoreFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<CoreError | null>(null);
  const bytes = useRef<Uint8Array | null>(null);
  const session = useRef(0);
  const shownBefore = useRef<{ key: string; url: string } | null>(null);
  const pendingBefore = useRef<{ key: string; promise: Promise<string> } | null>(null);
  const capability = capabilities[target] ?? null;

  const startPreview = useCallback((data: Uint8Array, format: string, decode: DecodeOptions, key: string) => {
    const pending = pendingBefore.current;
    if (pending?.key === key) return pending.promise;
    const promise = makePreview(data, format, decode);
    pendingBefore.current = { key, promise };
    const clearPending = () => {
      if (pendingBefore.current?.promise === promise) pendingBefore.current = null;
    };
    promise.then(clearPending, clearPending);
    return promise;
  }, []);

  useEffect(() => {
    let live = true;
    call<{ version: string; threads: number }>("info")
      .then((v) => live && setInfo(v))
      .catch((e) => {
        if (!live) return;
        setCoreFailed(true);
        setError(toCoreError(e));
      });
    return () => { live = false; };
  }, []);

  // Query every target once so switching formats never races a pending query.
  useEffect(() => {
    let live = true;
    FORMATS.forEach(({ value }) => {
      call<Capability>("losslessCapability", [value])
        .then((v) => {
          if (!live) return;
          setCapabilities((prev) => (prev[value] === v ? prev : { ...prev, [value]: v }));
        })
        .catch(() => {});
    });
    return () => { live = false; };
  }, []);

  // Revoke object URLs whenever they are replaced or on unmount.
  useEffect(() => () => { if (beforeUrl) URL.revokeObjectURL(beforeUrl); }, [beforeUrl]);
  useEffect(() => () => { if (afterUrl) URL.revokeObjectURL(afterUrl); }, [afterUrl]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const clearResult = useCallback(() => {
    setResult(null); setAfterUrl(null); setError(null); setStatus("");
  }, []);

  const clear = useCallback(() => {
    session.current++;
    bytes.current = null;
    pendingBefore.current = null;
    shownBefore.current = null;
    setFile(null); setDetected(null); setBeforeUrl(null); setBusy(false);
    clearResult();
  }, [clearResult]);

  const selectFile = useCallback(async (next: File, decode: DecodeOptions) => {
    const id = ++session.current;
    pendingBefore.current = null;
    shownBefore.current = null;
    setFile(next); setDetected(null); setBeforeUrl(null); setBusy(false);
    clearResult();
    setStatus("Reading file…");
    try {
      const data = new Uint8Array(await next.arrayBuffer());
      if (id !== session.current) return;
      bytes.current = data;
      const format = (await call<string | undefined>("probeFormat", [data])) ?? null;
      if (id !== session.current) return;
      setDetected(format);
      if (!format) throw { code: "unsupported_format", message: "Core could not identify this image format." };
      setStatus(`Detected ${format.toUpperCase()} input. Rendering preview…`);
      const key = JSON.stringify(decode);
      const url = await startPreview(data, format, decode, key);
      if (id !== session.current) { URL.revokeObjectURL(url); return; }
      shownBefore.current = { key, url };
      setBeforeUrl(url);
      setStatus(`Detected ${format.toUpperCase()} input.`);
    } catch (e) {
      if (id === session.current) { setError(toCoreError(e)); setStatus(""); }
    }
  }, [clearResult, startPreview]);

  const convert = useCallback(async (s: Settings, a: Availability, format: Format) => {
    const data = bytes.current;
    if (!data || !file || !detected) return;
    const id = session.current;
    setBusy(true); clearResult();
    setStatus("Converting locally…");
    try {
      const decode = buildDecode(s);
      const encode = buildEncode(s, a);
      const started = performance.now();
      const out = await call<Uint8Array>("convert", [data, format.value, decode, encode]);
      const seconds = (performance.now() - started) / 1000;
      if (id !== session.current) return;
      setResult({
        url: URL.createObjectURL(new Blob([out as BlobPart], { type: format.mime })),
        name: `${file.name.replace(/\.[^.]+$/, "")}.${format.ext}`,
        size: out.byteLength,
        seconds,
      });
      setStatus("Rendering preview…");
      const key = JSON.stringify(decode);
      const beforeJob =
        shownBefore.current?.key === key
          ? Promise.resolve<string | null>(null)
          : startPreview(data, detected, decode, key);
      const afterJob = makePreview(out, format.value, { auto_rotate: true, color_space_override: null, memory_limit_mb: decode.memory_limit_mb });
      const [beforeRes, afterRes] = await Promise.allSettled([beforeJob, afterJob]);
      if (id !== session.current) {
        if (beforeRes.status === "fulfilled" && beforeRes.value) URL.revokeObjectURL(beforeRes.value);
        if (afterRes.status === "fulfilled") URL.revokeObjectURL(afterRes.value);
        return;
      }
      if (beforeRes.status === "rejected" || afterRes.status === "rejected") {
        if (beforeRes.status === "fulfilled" && beforeRes.value) {
          shownBefore.current = { key, url: beforeRes.value };
          setBeforeUrl(beforeRes.value);
        }
        if (afterRes.status === "fulfilled") URL.revokeObjectURL(afterRes.value);
        const reason = afterRes.status === "rejected" ? afterRes.reason : (beforeRes as PromiseRejectedResult).reason;
        setStatus(`Converted. Preview unavailable: ${toCoreError(reason).message}`);
        return;
      }
      if (beforeRes.value) {
        shownBefore.current = { key, url: beforeRes.value };
        setBeforeUrl(beforeRes.value);
      }
      setAfterUrl(afterRes.value);
      setStatus("Ready. Drag the divider to compare the converted result.");
    } catch (e) {
      if (id === session.current) { setError(toCoreError(e)); setStatus(""); }
    } finally {
      if (id === session.current) setBusy(false);
    }
  }, [file, detected, clearResult, startPreview]);

  return { info, coreFailed, capability, file, detected, beforeUrl, afterUrl, result, busy, status, error, selectFile, convert, clear, clearResult };
}
