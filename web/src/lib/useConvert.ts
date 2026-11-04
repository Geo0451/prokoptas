import { useCallback, useEffect, useRef, useState } from "react";
import { call, toCoreError, type CoreError } from "@/lib/core";
import type { Format, FormatValue } from "@/lib/formats";
import { makePreview } from "@/lib/preview";
import { buildDecode, buildEncode, type Availability, type Capability, type DecodeOptions, type Settings } from "@/lib/settings";

export type ConvertResult = { url: string; name: string; size: number; seconds: number };

export function useConvert(target: FormatValue) {
  const [info, setInfo] = useState<{ version: string; threads: number } | null>(null);
  const [capability, setCapability] = useState<Capability | null>(null);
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
  const beforeKey = useRef("");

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

  useEffect(() => {
    let live = true;
    call<Capability>("losslessCapability", [target])
      .then((v) => live && setCapability(v))
      .catch(() => live && setCapability(null));
    return () => { live = false; };
  }, [target]);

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
    setFile(null); setDetected(null); setBeforeUrl(null); setBusy(false);
    clearResult();
  }, [clearResult]);

  const selectFile = useCallback(async (next: File, decode: DecodeOptions) => {
    const id = ++session.current;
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
      const url = await makePreview(data, format, decode);
      if (id !== session.current) { URL.revokeObjectURL(url); return; }
      beforeKey.current = JSON.stringify(decode);
      setBeforeUrl(url);
      setStatus(`Detected ${format.toUpperCase()} input.`);
    } catch (e) {
      if (id === session.current) { setError(toCoreError(e)); setStatus(""); }
    }
  }, [clearResult]);

  const convert = useCallback(async (s: Settings, a: Availability, format: Format) => {
    const data = bytes.current;
    if (!data || !file || !detected) return;
    const id = session.current;
    setBusy(true); clearResult();
    setStatus("Converting locally…");
    try {
      const decode = buildDecode(s);
      const encode = buildEncode(s, a);
      const key = JSON.stringify(decode);
      const beforeJob = key === beforeKey.current && beforeUrl ? Promise.resolve(null) : makePreview(data, detected, decode);
      beforeJob.catch(() => {});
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
      try {
        const [nextBefore, after] = await Promise.all([
          beforeJob,
          makePreview(out, format.value, { auto_rotate: true, color_space_override: null, memory_limit_mb: decode.memory_limit_mb }),
        ]);
        if (id !== session.current) { URL.revokeObjectURL(after); return; }
        if (nextBefore) { beforeKey.current = key; setBeforeUrl(nextBefore); }
        setAfterUrl(after);
        setStatus("Ready. Drag the divider to compare the converted result.");
      } catch (e) {
        setStatus(`Converted. Preview unavailable: ${toCoreError(e).message}`);
      }
    } catch (e) {
      if (id === session.current) { setError(toCoreError(e)); setStatus(""); }
    } finally {
      if (id === session.current) setBusy(false);
    }
  }, [file, detected, beforeUrl, clearResult]);

  return { info, coreFailed, capability, file, detected, beforeUrl, afterUrl, result, busy, status, error, selectFile, convert, clear, clearResult };
}
