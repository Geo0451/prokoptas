const $ = (selector) => document.querySelector(selector);
const elements = {
  runtimeDot: $("#runtime-dot"),
  runtimeLabel: $("#runtime-label"),
  input: $("#file-input"),
  dropzone: $("#dropzone"),
  browse: $("#browse-file"),
  clear: $("#clear-file"),
  fileSummary: $("#file-summary"),
  fileName: $("#file-name"),
  fileMeta: $("#file-meta"),
  inputFormat: $("#input-format"),
  comparePanel: $("#compare-panel"),
  compareToolbar: $(".compare-toolbar"),
  compareStage: $("#compare-stage"),
  compareDivider: $("#compare-divider"),
  zoomLayer: $("#zoom-layer"),
  zoomOut: $("#zoom-out"),
  zoomIn: $("#zoom-in"),
  zoomFit: $("#zoom-fit"),
  zoomOutput: $("#zoom-output"),
  beforePreview: $("#before-preview"),
  afterPreview: $("#after-preview"),
  compareOutput: $("#compare-output"),
  target: $("#target-format"),
  capability: $("#capability-text"),
  capabilityIndicator: $(".capability-indicator"),
  preset: $("#preset"),
  presetHint: $("#preset-hint"),
  compression: $("#compression"),
  quality: $("#quality"),
  qualityOutput: $("#quality-output"),
  effort: $("#effort"),
  effortOutput: $("#effort-output"),
  chromaBlock: $("#chroma-block"),
  chroma: $("#chroma"),
  bitdepth: $("#bitdepth"),
  pngFilterBlock: $("#png-filter-block"),
  pngFilter: $("#png-filter"),
  jxlControls: $("#jxl-controls"),
  jxlNoise: $("#jxl-noise"),
  jxlGaborish: $("#jxl-gaborish"),
  keepExif: $("#keep-exif"),
  keepXmp: $("#keep-xmp"),
  autoRotate: $("#auto-rotate"),
  strictMetadata: $("#strict-metadata"),
  memoryLimit: $("#memory-limit"),
  resizeEdge: $("#resize-edge"),
  crop: $("#crop"),
  colorOverride: $("#color-override"),
  demosaic: $("#demosaic"),
  convert: $("#convert-button"),
  error: $("#error-message"),
  status: $("#status-message"),
  result: $("#result-panel"),
  resultMeta: $("#result-meta"),
  download: $("#download-result"),
};

const formats = {
  png: { extension: "png", label: "PNG" },
  jpeg: { extension: "jpg", label: "JPEG" },
  tiff: { extension: "tiff", label: "TIFF" },
  bmp: { extension: "bmp", label: "BMP" },
  webp: { extension: "webp", label: "WebP" },
  avif: { extension: "avif", label: "AVIF" },
  jxl: { extension: "jxl", label: "JPEG XL" },
};

// Formats every modern browser can display itself; previews of these skip WASM.
const NATIVE_MIME = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
};

// Worker 0 = real conversions, worker 1 = probing + previews (runs in parallel).
const WORKER_COUNT = 2;
const workers = [];
const capabilities = {};
let ready = false;

let selectedFile;
let selectedBytes;
let detectedFormat;
let capability = "never";
let outputBytes;
let outputName;
let afterPreviewUrl;
let beforeCache; // { key, promise<url> }
let session = 0; // bumped on file change/clear so stale async work is ignored
let zoomLevel = 1;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 64;
let panX = 0;
let panY = 0;
let activeDrag;
let spaceHeld = false;

/* ---------- worker plumbing ---------- */

function spawnWorker(index) {
  const worker = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
    name: index === 0 ? "convert" : "preview",
  });
  const entry = { worker, pending: new Map(), nextId: 1 };
  worker.onmessage = ({ data }) => {
    const pending = entry.pending.get(data.id);
    if (!pending) return;
    entry.pending.delete(data.id);
    if ("error" in data) pending.reject(data.error);
    else pending.resolve(data.result);
  };
  worker.onerror = (event) => {
    const error = {
      code: "worker_error",
      message: event.message || "Worker failed to load",
    };
    for (const pending of entry.pending.values()) pending.reject(error);
    entry.pending.clear();
  };
  return entry;
}

function callWorker(index, fn, args = []) {
  const entry = workers[index];
  const id = entry.nextId++;
  return new Promise((resolve, reject) => {
    entry.pending.set(id, { resolve, reject });
    entry.worker.postMessage({ id, fn, args });
  }).catch((error) => {
    // A wasm trap (panic=abort) can leave the instance unusable; start fresh.
    if (error?.code === "internal_error" && workers[index] === entry) {
      entry.worker.terminate();
      workers[index] = spawnWorker(index);
    }
    throw error;
  });
}

/* ---------- ui helpers ---------- */

function setStatus(message = "") {
  elements.status.textContent = message;
}

function setError(error) {
  if (!error) {
    elements.error.hidden = true;
    elements.error.textContent = "";
    return;
  }
  const code = typeof error === "object" && error.code ? `${error.code}: ` : "";
  const message =
    typeof error === "object" && error.message ? error.message : String(error);
  elements.error.textContent = `${code}${message}`;
  elements.error.hidden = false;
}

function errorMessage(error) {
  return typeof error === "object" && error?.message
    ? error.message
    : String(error);
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function updateCapability() {
  if (!ready) return;
  const target = elements.target.value;
  const reported = capabilities[target];
  setError(null);
  if (reported) {
    capability = reported;
    elements.capability.textContent = {
      always: "This format is lossless-only",
      never: "Lossy only · no true lossless encoder",
      configurable: "Lossy and lossless supported",
    }[capability];
    elements.capabilityIndicator.className = `capability-indicator ${capability}`;
  } else {
    capability = "never";
    elements.capability.textContent = "Encoder unavailable for this target";
    elements.capabilityIndicator.className = "capability-indicator never";
    setError({
      code: "unsupported_format",
      message: `No encoder reported for ${target}.`,
    });
  }
  if (capability === "always") elements.compression.value = "lossless";
  if (capability === "never") elements.compression.value = "lossy";
  elements.compression.disabled = capability !== "configurable";
  updateControlAvailability();
  updatePresetAvailability();
}

function updateControlAvailability() {
  const target = elements.target.value;
  const lossless =
    capability === "always" || elements.compression.value === "lossless";
  elements.quality.disabled = lossless;
  elements.qualityOutput.textContent = elements.quality.value;
  elements.chromaBlock.hidden = target !== "jpeg";
  elements.chroma.disabled = target !== "jpeg" || lossless;
  elements.bitdepth.querySelector('option[value="Ten"]').disabled = true;
  elements.bitdepth.querySelector('option[value="Twelve"]').disabled = true;
  elements.bitdepth.querySelector('option[value="Sixteen"]').disabled = ![
    "png",
    "tiff",
  ].includes(target);
  if (
    !["png", "tiff"].includes(target) &&
    elements.bitdepth.value === "Sixteen"
  ) {
    elements.bitdepth.value = "Eight";
  }
  elements.pngFilterBlock.hidden = target !== "png";
  elements.pngFilter.disabled = target !== "png";
  elements.jxlControls.hidden = target !== "jxl";
  elements.jxlNoise.disabled = target !== "jxl" || lossless;
  elements.jxlGaborish.disabled = target !== "jxl" || lossless;

  const canKeepExif = ["png", "webp", "avif"].includes(target);
  const canKeepXmp = ["webp", "avif"].includes(target);
  elements.keepExif.disabled = !canKeepExif;
  elements.keepXmp.disabled = !canKeepXmp;
  if (!canKeepExif) elements.keepExif.checked = false;
  if (!canKeepXmp) elements.keepXmp.checked = false;
  elements.demosaic.value = "Fast";
}

function updatePresetAvailability() {
  const target = elements.target.value;
  const available = {
    "web-optimized": ["webp", "avif"].includes(target),
    "max-quality-archive": ["png", "tiff", "bmp", "webp", "jxl"].includes(
      target,
    ),
    "social-media": target === "jpeg",
  };
  for (const option of elements.preset.options) {
    if (option.value !== "none") option.disabled = !available[option.value];
  }
  if (elements.preset.value !== "none" && !available[elements.preset.value]) {
    elements.preset.value = "none";
    elements.presetHint.textContent =
      "That preset is not available for this target.";
  } else {
    elements.presetHint.textContent =
      "Presets set Core encode options; all use the same conversion path.";
  }
}

function applyPreset() {
  const target = elements.target.value;
  const preset = elements.preset.value;
  elements.keepExif.checked = false;
  elements.keepXmp.checked = false;
  elements.resizeEdge.value = "";

  if (preset === "web-optimized") {
    elements.compression.value = "lossy";
    elements.quality.value = "75";
    elements.bitdepth.value = "Eight";
  } else if (preset === "max-quality-archive") {
    elements.compression.value = "lossless";
    elements.quality.value = "75";
    elements.effort.value = "10";
    elements.bitdepth.value = ["png", "tiff"].includes(target)
      ? "Sixteen"
      : "Eight";
    elements.keepExif.checked = ["png", "webp"].includes(target);
    elements.keepXmp.checked = target === "webp";
  } else if (preset === "social-media") {
    elements.compression.value = "lossy";
    elements.quality.value = "82";
    elements.bitdepth.value = "Eight";
    elements.resizeEdge.value = "1350";
  }
  updateCapability();
}

/* ---------- options ---------- */

function encodeOptions() {
  const compression =
    elements.compression.value === "lossless"
      ? "Lossless"
      : { Lossy: { quality: Number(elements.quality.value) } };
  const cropText = elements.crop.value.trim();
  let crop = null;
  if (cropText) {
    const values = cropText
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (
      values.length !== 4 ||
      values.some((value) => !Number.isInteger(value) || value < 0)
    ) {
      throw {
        code: "invalid_options",
        message:
          "Crop must be four non-negative integers: x, y, width, height.",
      };
    }
    crop = { x: values[0], y: values[1], width: values[2], height: values[3] };
  }
  return {
    compression,
    bit_depth: elements.bitdepth.value,
    chroma_subsampling: elements.chroma.value || null,
    png_filter: elements.pngFilter.value || null,
    effort: Number(elements.effort.value),
    jxl_noise_synthesis: elements.jxlNoise.checked,
    jxl_gaborish: elements.jxlGaborish.checked,
    metadata_retention: {
      exif: elements.keepExif.checked,
      iptc: false,
      xmp: elements.keepXmp.checked,
    },
    resize_long_edge: elements.resizeEdge.value
      ? Number(elements.resizeEdge.value)
      : null,
    crop,
  };
}

function decodeOptions() {
  return {
    strict_metadata: elements.strictMetadata.checked,
    color_space_override: elements.colorOverride.value || null,
    auto_rotate: elements.autoRotate.checked,
    demosaic_quality: elements.demosaic.value,
    memory_limit_mb: elements.memoryLimit.value
      ? Number(elements.memoryLimit.value)
      : null,
  };
}

function previewEncodeOptions() {
  return {
    compression: "Lossless",
    bit_depth: "Eight",
    metadata_retention: { exif: false, iptc: false, xmp: false },
  };
}

/* ---------- previews ---------- */

function canDisplay(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(
    () => true,
    () => false,
  );
}

// Browser-native formats are shown directly (no WASM work). Everything else,
// or anything the browser fails to decode, goes through Core -> PNG in a worker.
async function makePreview(bytes, format, decode, workerIndex) {
  const mime = NATIVE_MIME[format];
  const nativeOk = mime && decode.auto_rotate && !decode.color_space_override;
  if (nativeOk) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    if (await canDisplay(url)) return url;
    URL.revokeObjectURL(url);
  }
  const png = await callWorker(workerIndex, "convert", [
    bytes,
    "png",
    decode,
    previewEncodeOptions(),
  ]);
  return URL.createObjectURL(new Blob([png], { type: "image/png" }));
}

function getBeforePreview(decode) {
  const key = JSON.stringify(decode);
  if (beforeCache?.key === key) return beforeCache.promise;
  releaseBefore();
  const promise = makePreview(selectedBytes, detectedFormat, decode, 1);
  const entry = { key, promise };
  beforeCache = entry;
  promise.catch(() => {
    if (beforeCache === entry) beforeCache = undefined;
  });
  return promise;
}

function releaseBefore() {
  const old = beforeCache;
  beforeCache = undefined;
  old?.promise.then(
    (url) => URL.revokeObjectURL(url),
    () => {},
  );
}

function clearBefore() {
  releaseBefore();
  elements.beforePreview.removeAttribute("src");
}

function clearAfter() {
  if (afterPreviewUrl) URL.revokeObjectURL(afterPreviewUrl);
  afterPreviewUrl = undefined;
  elements.afterPreview.removeAttribute("src");
  elements.compareStage.classList.remove("has-result");
  elements.comparePanel.classList.remove("comparing");
  elements.compareStage.setAttribute("role", "img");
  elements.compareStage.setAttribute("tabindex", "-1");
  elements.compareStage.setAttribute("aria-disabled", "true");
}

/* ---------- file selection + conversion ---------- */

async function selectFile(file) {
  if (!file) return;
  const current = ++session;
  clearBefore();
  clearAfter();
  setError(null);
  elements.result.hidden = true;
  elements.convert.disabled = true;
  resetZoom();
  elements.dropzone.hidden = true;
  setStatus("Reading file…");
  selectedFile = file;
  selectedBytes = undefined;
  detectedFormat = undefined;
  outputBytes = undefined;

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (current !== session) return;
  selectedBytes = bytes;

  let format = null;
  if (ready) {
    try {
      format = (await callWorker(1, "probeFormat", [bytes])) || null;
    } catch (error) {
      setError(error);
    }
    if (current !== session) return;
  }
  detectedFormat = format || undefined;

  elements.fileName.textContent = file.name;
  elements.fileMeta.textContent = `${formatSize(file.size)} · ${file.type || "image file"}`;
  elements.inputFormat.textContent = detectedFormat || "unknown";
  elements.fileSummary.hidden = false;
  elements.clear.disabled = false;
  elements.convert.disabled = !detectedFormat || !ready;

  if (!ready) {
    elements.comparePanel.hidden = true;
    setStatus("Waiting for Core to finish starting…");
    return;
  }
  if (!detectedFormat) {
    elements.comparePanel.hidden = true;
    setStatus("");
    setError({
      code: "unsupported_format",
      message: "Core could not identify this image format.",
    });
    return;
  }

  setStatus(
    `Detected ${detectedFormat.toUpperCase()} input. Rendering preview…`,
  );
  try {
    const url = await getBeforePreview(decodeOptions());
    if (current !== session) return;
    elements.beforePreview.src = url;
    elements.comparePanel.hidden = false;
    updateComparison(50);
    setStatus(`Detected ${detectedFormat.toUpperCase()} input.`);
  } catch (error) {
    if (current !== session) return;
    elements.comparePanel.hidden = true;
    setStatus("");
    setError(error);
  }
}

async function convert() {
  if (!selectedBytes || !ready || !detectedFormat) return;
  const current = session;
  clearAfter();
  setError(null);
  elements.convert.disabled = true;
  elements.result.hidden = true;
  setStatus("Converting locally…");
  try {
    const target = elements.target.value;
    const decode = decodeOptions();
    const options = encodeOptions();

    // Start the "before" preview on the second worker while the real conversion runs.
    const beforePromise = getBeforePreview(decode);
    beforePromise.catch(() => {});

    const started = performance.now();
    const result = await callWorker(0, "convert", [
      selectedBytes,
      target,
      decode,
      options,
    ]);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    if (current !== session) return;
    outputBytes =
      result instanceof Uint8Array ? result : new Uint8Array(result);
    outputName = `${selectedFile.name.replace(/\.[^.]+$/, "")}.${formats[target].extension}`;
    elements.resultMeta.textContent = `${formats[target].label} · ${formatSize(outputBytes.byteLength)} · ${seconds}s`;
    elements.result.hidden = false;
    setStatus("Rendering preview…");

    try {
      const [beforeUrl, afterUrl] = await Promise.all([
        beforePromise,
        makePreview(
          outputBytes,
          target,
          {
            auto_rotate: true,
            color_space_override: null,
            memory_limit_mb: decode.memory_limit_mb,
          },
          1,
        ),
      ]);
      if (current !== session) {
        URL.revokeObjectURL(afterUrl);
        return;
      }
      afterPreviewUrl = afterUrl;
      elements.beforePreview.src = beforeUrl;
      elements.afterPreview.src = afterUrl;
      elements.comparePanel.hidden = false;
      elements.comparePanel.classList.add("comparing");
      elements.compareStage.classList.add("has-result");
      elements.compareStage.setAttribute("role", "slider");
      elements.compareStage.setAttribute("tabindex", "0");
      elements.compareStage.setAttribute("aria-disabled", "false");
      resetZoom();
      updateComparison();
      setStatus("Ready. Drag the divider to compare the converted result.");
    } catch (previewError) {
      if (current !== session) return;
      clearAfter();
      setStatus(
        `Converted. Preview unavailable: ${errorMessage(previewError)}`,
      );
    }
  } catch (error) {
    if (current !== session) return;
    setStatus("");
    setError(error);
  } finally {
    if (current === session) elements.convert.disabled = !detectedFormat;
  }
}

/* ---------- comparison + zoom ---------- */

function updateComparison(
  beforePercent = Number(elements.compareStage.dataset.split || 50),
) {
  beforePercent = Math.max(0, Math.min(100, Math.round(beforePercent)));
  const afterPercent = 100 - beforePercent;
  elements.compareStage.dataset.split = String(beforePercent);
  elements.compareStage.style.setProperty("--split", `${beforePercent}%`);
  elements.compareStage.setAttribute("aria-valuenow", String(beforePercent));
  elements.compareStage.setAttribute(
    "aria-valuetext",
    `${beforePercent} percent before, ${afterPercent} percent after`,
  );
  elements.compareOutput.textContent = `${beforePercent}% / ${afterPercent}%`;
  updateDividerPosition();
}

function moveComparisonTo(clientX) {
  const bounds = elements.compareStage.getBoundingClientRect();
  if (bounds.width === 0) return;
  const centerX = bounds.left + bounds.width / 2 + panX;
  updateComparison(
    50 + ((clientX - centerX) / (bounds.width * zoomLevel)) * 100,
  );
}

function clampPan() {
  const bounds = elements.compareStage.getBoundingClientRect();
  if (zoomLevel <= 1) {
    panX = 0;
    panY = 0;
    return;
  }
  const maxPanX = ((zoomLevel - 1) * bounds.width) / 2;
  const maxPanY = ((zoomLevel - 1) * bounds.height) / 2;
  panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
  panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
}

function updateZoom() {
  clampPan();
  elements.zoomLayer.style.setProperty("--zoom", String(zoomLevel));
  elements.zoomLayer.style.setProperty("--pan-x", `${panX}px`);
  elements.zoomLayer.style.setProperty("--pan-y", `${panY}px`);
  elements.zoomOutput.textContent = `${Math.round(zoomLevel * 100)}%`;
  elements.zoomOut.disabled = zoomLevel <= MIN_ZOOM;
  elements.zoomIn.disabled = zoomLevel >= MAX_ZOOM;
  elements.compareStage.classList.toggle(
    "panning",
    Boolean(activeDrag?.mode === "pan"),
  );
  updateDividerPosition();
}

function updateDividerPosition() {
  if (!elements.compareStage || !elements.compareDivider) return;
  const bounds = elements.compareStage.getBoundingClientRect();
  if (bounds.width === 0) return;
  const split = Number(elements.compareStage.dataset.split || 50) / 100;
  const dividerX =
    bounds.width / 2 + panX + (split - 0.5) * bounds.width * zoomLevel;
  elements.compareDivider.style.setProperty("--divider-x", `${dividerX}px`);
}

function setZoom(nextZoom, anchorX, anchorY) {
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
  if (next === zoomLevel) return;
  const bounds = elements.compareStage.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const x = anchorX ?? centerX;
  const y = anchorY ?? centerY;
  const contentX = (x - centerX - panX) / zoomLevel;
  const contentY = (y - centerY - panY) / zoomLevel;
  panX = x - centerX - contentX * next;
  panY = y - centerY - contentY * next;
  zoomLevel = next;
  updateZoom();
}

function resetZoom() {
  zoomLevel = 1;
  panX = 0;
  panY = 0;
  activeDrag = undefined;
  updateZoom();
}

function download() {
  if (!outputBytes) return;
  const blob = new Blob([outputBytes], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = outputName;
  link.click();
  URL.revokeObjectURL(url);
}

function clearFile() {
  session++;
  clearBefore();
  clearAfter();
  resetZoom();
  selectedFile = undefined;
  selectedBytes = undefined;
  detectedFormat = undefined;
  outputBytes = undefined;
  elements.input.value = "";
  elements.fileSummary.hidden = true;
  elements.dropzone.hidden = false;
  elements.comparePanel.hidden = true;
  elements.result.hidden = true;
  elements.clear.disabled = true;
  elements.convert.disabled = true;
  setError(null);
  setStatus("");
}

/* ---------- events ---------- */

elements.browse.addEventListener("click", () => elements.input.click());
elements.dropzone.addEventListener("click", (event) => {
  if (event.target.closest("button")) return;
  elements.input.click();
});
elements.dropzone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    elements.input.click();
  }
});
elements.input.addEventListener("change", () =>
  selectFile(elements.input.files?.[0]),
);
elements.dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  elements.dropzone.classList.add("dragging");
});
elements.dropzone.addEventListener("dragleave", () =>
  elements.dropzone.classList.remove("dragging"),
);
elements.dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  elements.dropzone.classList.remove("dragging");
  selectFile(event.dataTransfer?.files?.[0]);
});
elements.clear.addEventListener("click", clearFile);
elements.target.addEventListener("change", () => {
  elements.preset.value = "none";
  // AVIF "effort" is really speed (higher = faster); 8 is a good default.
  elements.effort.value = elements.target.value === "avif" ? "8" : "5";
  elements.effortOutput.textContent = elements.effort.value;
  updateCapability();
});
elements.compression.addEventListener("change", updateControlAvailability);
elements.quality.addEventListener("input", () => {
  elements.qualityOutput.textContent = elements.quality.value;
});
elements.effort.addEventListener("input", () => {
  elements.effortOutput.textContent = elements.effort.value;
});
elements.preset.addEventListener("change", applyPreset);
elements.convert.addEventListener("click", convert);
elements.download.addEventListener("click", download);
elements.compareStage.addEventListener("pointerdown", (event) => {
  if (!elements.compareStage.classList.contains("has-result")) return;
  event.preventDefault();
  elements.compareStage.setPointerCapture(event.pointerId);
  if ((spaceHeld || event.shiftKey) && zoomLevel > 1) {
    activeDrag = {
      mode: "pan",
      x: event.clientX,
      y: event.clientY,
      panX,
      panY,
    };
    updateZoom();
  } else {
    activeDrag = { mode: "compare" };
    moveComparisonTo(event.clientX);
  }
});
elements.compareStage.addEventListener("pointermove", (event) => {
  if (
    elements.compareStage.classList.contains("has-result") &&
    elements.compareStage.hasPointerCapture(event.pointerId)
  ) {
    event.preventDefault();
    if (activeDrag?.mode === "pan") {
      panX = activeDrag.panX + event.clientX - activeDrag.x;
      panY = activeDrag.panY + event.clientY - activeDrag.y;
      updateZoom();
    } else {
      moveComparisonTo(event.clientX);
    }
  }
});
elements.compareStage.addEventListener("pointerup", (event) => {
  if (elements.compareStage.hasPointerCapture(event.pointerId)) {
    elements.compareStage.releasePointerCapture(event.pointerId);
  }
  activeDrag = undefined;
  updateZoom();
});
elements.compareStage.addEventListener("pointercancel", () => {
  activeDrag = undefined;
  updateZoom();
});
elements.compareStage.addEventListener(
  "wheel",
  (event) => {
    if (!elements.compareStage.classList.contains("has-result")) return;
    event.preventDefault();
    const delta =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? event.deltaY * 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? event.deltaY * elements.compareStage.clientHeight
          : event.deltaY;
    const factor = Math.exp(-delta * 0.0015);
    setZoom(zoomLevel * factor, event.clientX, event.clientY);
  },
  { passive: false },
);
elements.compareStage.addEventListener("keydown", (event) => {
  if (!elements.compareStage.classList.contains("has-result")) return;
  const current = Number(elements.compareStage.dataset.split || 50);
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
    event.preventDefault();
    updateComparison(current - 5);
  } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
    event.preventDefault();
    updateComparison(current + 5);
  } else if (event.key === "Home") {
    event.preventDefault();
    updateComparison(0);
  } else if (event.key === "End") {
    event.preventDefault();
    updateComparison(100);
  }
});
elements.zoomOut.addEventListener("click", () => setZoom(zoomLevel / 1.2));
elements.zoomIn.addEventListener("click", () => setZoom(zoomLevel * 1.2));
elements.zoomFit.addEventListener("click", resetZoom);
window.addEventListener("keydown", (event) => {
  const target = event.target;
  const interactive =
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName) ||
      target.closest('[role="button"]'));
  if (event.code === "Space" && !interactive && !event.repeat) {
    spaceHeld = true;
    if (zoomLevel > 1 && elements.compareStage.classList.contains("has-result"))
      event.preventDefault();
  }
});
window.addEventListener("keyup", (event) => {
  if (event.code === "Space") spaceHeld = false;
});

/* ---------- startup ---------- */

async function initializeWasm() {
  try {
    for (let index = 0; index < WORKER_COUNT; index++)
      workers.push(spawnWorker(index));
    const [info] = await Promise.all([
      callWorker(0, "info"),
      callWorker(1, "info"),
    ]);
    await Promise.all(
      Object.keys(formats).map(async (target) => {
        try {
          capabilities[target] = await callWorker(0, "losslessCapability", [
            target,
          ]);
        } catch (error) {
          console.error(error);
        }
      }),
    );
    ready = true;
    elements.runtimeDot.classList.add("ready");
    elements.runtimeLabel.textContent = `Core ${info.version} ready · ${info.threads} thread${info.threads === 1 ? "" : "s"}`;
    updateCapability();
    if (selectedFile) selectFile(selectedFile);
  } catch (error) {
    elements.runtimeDot.classList.add("failed");
    elements.runtimeLabel.textContent = "WASM package unavailable";
    setError({
      code: error?.code || "wasm_unavailable",
      message: `Core failed to start: ${errorMessage(error)}`,
    });
    console.error(error);
  }
}

initializeWasm();
