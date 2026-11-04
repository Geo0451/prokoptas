#!/usr/bin/env python3
"""
prok_perf - performance analyser for Prokoptas: native CLI vs browser (WASM).
ls
Python 3.8+, standard library only. Per-thread CPU sampling needs Linux (/proc);
elsewhere wall-clock/rusage numbers still work and sampling is skipped with a note.

  prok_perf.py env                          system info + benchmark preflight warnings
  prok_perf.py cli  --input F --format avif run the native CLI: time, CPU, cores, threads, scaling
  prok_perf.py watch                        sample your browser while YOU convert in the web app
  prok_perf.py serve --input F              in-browser benchmark page + CPU sampling of the browser
  prok_perf.py compare cli.json web.json    side-by-side report (terminal + optional HTML)
  prok_perf.py full --input F --format avif everything above in one command

Glossary
  wall         elapsed seconds (what you wait)
  cpu          CPU-seconds actually burned across all threads ("total work done")
  cores        cpu / wall = average number of cores kept busy
  peak busy    most threads simultaneously running (>= --busy-threshold of a core)
  <=1 thr %    share of wall time with at most one busy thread (serial or idle stretches)
  identity     wall_ratio = cpu_ratio * (cores_cli / cores_browser): splits "browser is slower"
               into extra work (WASM overhead) vs lost parallelism
"""

from __future__ import annotations

import argparse, collections, html, itertools, json, os, re, shlex, shutil, statistics
import struct, subprocess, sys, tempfile, threading, time, webbrowser, platform
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

HERE = Path(__file__).resolve().parent
IS_LINUX = sys.platform.startswith("linux") and Path("/proc/self/task").is_dir()
HZ = os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100
PAGE = os.sysconf("SC_PAGE_SIZE") if hasattr(os, "sysconf") else 4096
EXT = {
    "png": "png",
    "jpeg": "jpg",
    "jpg": "jpg",
    "tiff": "tiff",
    "bmp": "bmp",
    "webp": "webp",
    "avif": "avif",
    "jxl": "jxl",
}
LOSSLESS_ONLY, LOSSY_ONLY = {"png", "bmp", "tiff"}, {"jpeg", "jpg", "avif"}
WORKER_RE = re.compile(r"(?i)worker|rayon|wasm")
BROWSER_RE = re.compile(
    r"(?i)(firefox|chrome|chromium|brave|msedge|vivaldi|opera|librewolf|zen-browser)"
)
SCHEMA = 1


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def stats(xs):
    xs = [x for x in xs if x is not None]
    if not xs:
        return None
    return {
        "median": statistics.median(xs),
        "min": min(xs),
        "max": max(xs),
        "mean": statistics.fmean(xs),
        "stdev": statistics.stdev(xs) if len(xs) > 1 else 0.0,
        "n": len(xs),
    }


def num(x, d=2, dash="-"):
    return dash if x is None else f"{x:.{d}f}"


def table(headers, rows):
    rows = [[str(c) for c in r] for r in rows]
    w = [
        max(len(h), *(len(r[i]) for r in rows)) if rows else len(h)
        for i, h in enumerate(headers)
    ]
    line = lambda r: "  ".join(
        c.rjust(w[i]) if i else c.ljust(w[i]) for i, c in enumerate(r)
    )
    return "\n".join(
        [line(headers), "  ".join("-" * x for x in w)] + [line(r) for r in rows]
    )


# ----------------------------------------------------------------------------- system info
def read(path, default=None):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return default


def sysinfo():
    info = {
        "platform": platform.platform(),
        "python": platform.python_version(),
        "logical_cpus": os.cpu_count() or 1,
    }
    if not IS_LINUX:
        return info
    cpu = read("/proc/cpuinfo", "")
    m = re.search(r"model name\s*:\s*(.+)", cpu)
    info["cpu_model"] = m.group(1) if m else None
    pairs = set()
    for d in Path("/sys/devices/system/cpu").glob("cpu[0-9]*"):
        c, p = read(d / "topology/core_id"), read(d / "topology/physical_package_id")
        if c is not None:
            pairs.add((p, c))
    info["physical_cores"] = len(pairs) or info["logical_cpus"]
    f = Path("/sys/devices/system/cpu/cpu0/cpufreq")
    info["governor"] = read(f / "scaling_governor")
    info["epp"] = read(f / "energy_performance_preference")
    cur, mx = read(f / "scaling_cur_freq"), read(f / "cpuinfo_max_freq")
    info["freq_mhz_now"] = int(cur) // 1000 if cur and cur.isdigit() else None
    info["freq_mhz_max"] = int(mx) // 1000 if mx and mx.isdigit() else None
    info["platform_profile"] = read("/sys/firmware/acpi/platform_profile")
    mem = dict(re.findall(r"(\w+):\s+(\d+) kB", read("/proc/meminfo", "")))
    info["mem_total_mb"] = int(mem.get("MemTotal", 0)) // 1024
    info["mem_available_mb"] = int(mem.get("MemAvailable", 0)) // 1024
    la = (read("/proc/loadavg", "0 0 0")).split()
    info["loadavg"] = [float(x) for x in la[:3]]
    bats = [read(b / "status") for b in Path("/sys/class/power_supply").glob("BAT*")]
    info["battery"] = bats[0] if bats else None
    return info


def preflight(info):
    w = []
    n, phys = info["logical_cpus"], info.get("physical_cores", info["logical_cpus"])
    if info.get("governor") == "powersave" and info.get("epp") not in ("performance",):
        w.append(
            f"CPU governor is 'powersave' (EPP={info.get('epp')}): clocks may stay low; results will be pessimistic."
        )
    if info.get("platform_profile") in ("low-power", "quiet", "cool"):
        w.append(
            f"Power profile is '{info['platform_profile']}': switch to 'balanced' or 'performance' for fair numbers."
        )
    if info.get("battery") == "Discharging":
        w.append("Running on battery: plug in; many laptops cap CPU power off-AC.")
    if info.get("loadavg") and info["loadavg"][0] > 0.35 * n:
        w.append(
            f"System is busy (load {info['loadavg'][0]:.1f} on {n} CPUs): close other apps for clean numbers."
        )
    if info.get("mem_available_mb") is not None and info["mem_available_mb"] < 2048:
        w.append(
            f"Only {info['mem_available_mb']} MB RAM free: swapping will distort timings."
        )
    if n > phys:
        w.append(
            f"{n} logical CPUs but {phys} physical cores (SMT): a thread pool larger than {phys} gains little, "
            f"so ~{phys * 1.25:.1f} core-equivalents is the realistic ceiling, not {n}."
        )
    if not IS_LINUX:
        w.append(
            "Not Linux: per-thread sampling is disabled (wall time and rusage only)."
        )
    return w


def print_env(info):
    print("== System ==")
    for k, v in info.items():
        print(f"  {k:18} {v}")
    for w in preflight(info):
        print("  WARNING:", w)


# ----------------------------------------------------------------------------- /proc sampling
Sample = collections.namedtuple("Sample", "t dt deltas names rss")


def threads_of(pid):
    out, base = [], f"/proc/{pid}/task"
    try:
        tids = os.listdir(base)
    except OSError:
        return out
    for tid in tids:
        try:
            s = open(f"{base}/{tid}/stat").read()
            l, r = s.index("("), s.rindex(")")
            f = s[r + 2 :].split()
            out.append((int(tid), s[l + 1 : r], int(f[11]) + int(f[12])))
        except (OSError, ValueError, IndexError):
            continue
    return out


def rss_mb(pid):
    try:
        return int(open(f"/proc/{pid}/statm").read().split()[1]) * PAGE / 1048576
    except (OSError, ValueError, IndexError):
        return 0.0


class Sampler(threading.Thread):
    """Polls per-thread CPU ticks of the selected processes; stores per-interval deltas."""

    def __init__(self, select, interval=0.1, keep=40000):
        super().__init__(daemon=True)
        self.select, self.interval = select, interval
        self.samples = collections.deque(maxlen=keep)
        self.lock, self.halt, self.prev, self.last_t = (
            threading.Lock(),
            threading.Event(),
            None,
            None,
        )

    def run(self):
        while not self.halt.is_set():
            self.tick()
            self.halt.wait(self.interval)

    def tick(self):
        now, cur, names, rss = time.perf_counter(), {}, {}, 0.0
        for pid in self.select():
            for tid, name, ticks in threads_of(pid):
                cur[(pid, tid)], names[(pid, tid)] = ticks, name
            rss += rss_mb(pid)
        if self.prev is not None:
            deltas = {
                k: v - self.prev.get(k, 0)
                for k, v in cur.items()
                if v - self.prev.get(k, 0) > 0
            }
            with self.lock:
                self.samples.append(Sample(now, now - self.last_t, deltas, names, rss))
        self.prev, self.last_t = cur, now

    def snapshot(self):
        with self.lock:
            return list(self.samples)

    def stop(self):
        self.halt.set()


def analyze(samples, t0, t1, thr=0.5, subset=None):
    """Aggregate samples overlapping [t0, t1]. subset = regex on thread names (None = all threads)."""
    cpu, hist, groups, peak, active, bw, rss, tpeak, tl = (
        0.0,
        {},
        {},
        0,
        0.0,
        0.0,
        0.0,
        0,
        [],
    )
    for s in samples:
        if s.t <= t0 or s.t - s.dt >= t1 or s.dt <= 0:
            continue
        w = min(s.t, t1) - max(s.t - s.dt, t0)
        f = w / s.dt
        keys = [k for k in s.deltas if subset is None or subset.search(s.names[k])]
        c = sum(s.deltas[k] for k in keys) / HZ
        cpu += c * f
        active = sum(1 for k in keys if s.deltas[k] / HZ / s.dt > 0.05)
        eff = min(
            thr, 0.8 * (os.cpu_count() or 1) / max(active, 1)
        )  # fair share when threads outnumber CPUs
        busy = sum(1 for k in keys if s.deltas[k] / HZ / s.dt >= eff)
        hist[busy] = hist.get(busy, 0) + w
        peak = max(peak, busy)
        if busy:
            active, bw = active + w, bw + busy * w
        for k in keys:
            g = re.sub(r"[\s_\-:]*\d+$", "", s.names[k]) or s.names[k]
            groups[g] = groups.get(g, 0) + s.deltas[k] / HZ * f
        rss, tl = max(rss, s.rss), tl + [(round(s.t - t0, 3), round(c / s.dt, 3))]
        tpeak = max(
            tpeak,
            sum(1 for k in s.names if subset is None or subset.search(s.names[k])),
        )
    wall, tot = max(t1 - t0, 1e-9), sum(hist.values()) or 1.0
    return {
        "wall": wall,
        "cpu_s": cpu,
        "avg_cores": cpu / wall,
        "peak_busy": peak,
        "mean_busy_active": bw / active if active else 0.0,
        "time_le1_pct": 100 * (hist.get(0, 0) + hist.get(1, 0)) / tot,
        "hist_pct": {str(k): round(100 * v / tot, 1) for k, v in sorted(hist.items())},
        "threads_peak": tpeak,
        "rss_peak_mb": rss,
        "samples": len(tl),
        "groups": dict(sorted(groups.items(), key=lambda kv: -kv[1])[:8]),
        "timeline": tl[:3000],
    }


def mk_run(wall, cpu, rss, a, **extra):
    return {
        "wall": wall,
        "cpu": cpu,
        "cores": cpu / wall if wall else 0,
        "peak_busy": a["peak_busy"],
        "mean_busy": a["mean_busy_active"],
        "serial_pct": a["time_le1_pct"],
        "hist": a["hist_pct"],
        "threads_peak": a["threads_peak"],
        "rss_mb": rss,
        "groups": a["groups"],
        "timeline": a["timeline"][:600],
        **extra,
    }


def summarize(runs):
    walls = [r["wall"] for r in runs]
    ws = stats(walls)
    return {
        "wall": ws,
        "cpu": stats([r["cpu"] for r in runs]),
        "cores": stats([r["cores"] for r in runs]),
        "rss_mb": stats([r.get("rss_mb") for r in runs]),
        "peak_busy": max((r["peak_busy"] for r in runs), default=0),
        "serial_pct": statistics.median([r["serial_pct"] for r in runs])
        if runs
        else None,
        "out_bytes": runs[0].get("out_bytes") if runs else None,
        "cv_pct": (100 * ws["stdev"] / ws["mean"]) if ws and ws["mean"] else None,
    }


# ----------------------------------------------------------------------------- input / binary discovery
def image_info(path):
    try:
        d = Path(path).read_bytes()
    except OSError:
        return {}
    size = len(d)
    if d[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", d[16:24])
    elif d[:2] == b"\xff\xd8":
        i, w, h = 2, None, None
        while i + 9 < len(d):
            if d[i] != 0xFF:
                i += 1
                continue
            m = d[i + 1]
            if m == 0xD8 or m == 0x01 or 0xD0 <= m <= 0xD7 or m == 0xFF:
                i += 1 if m == 0xFF else 2
                continue
            if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack(">HH", d[i + 5 : i + 9])
                break
            i += 2 + struct.unpack(">H", d[i + 2 : i + 4])[0]
    else:
        w = h = None
    return {
        "bytes": size,
        "width": w,
        "height": h,
        "megapixels": round(w * h / 1e6, 2) if w and h else None,
    }


def find_root():
    for start in (Path.cwd(), HERE):
        for p in [start, *start.parents]:
            if (p / "Cargo.toml").exists() and (p / "crates" / "prok-cli").exists():
                return p
    return None


def find_prok(arg):
    root, cands = find_root(), []
    if arg:
        cands.append(Path(arg))
    if root:
        cands += [root / "target/release/prok", root / "target/debug/prok"]
    w = shutil.which("prok")
    if w:
        cands.append(Path(w))
    for c in cands:
        if c.is_file() and os.access(c, os.X_OK):
            return c
    sys.exit(
        "ERROR: prok binary not found. Build it:  cargo build --release -p prok-cli   (or pass --prok PATH)"
    )


# ----------------------------------------------------------------------------- native CLI benchmark
def parse_list(s, cast=str):
    return [cast(x) for x in str(s).split(",") if x.strip()]


def thread_plan(spec, info):
    n, phys = info["logical_cpus"], info.get("physical_cores", info["logical_cpus"])
    if spec == "default":
        return ["default"]
    if spec == "auto":
        return ["default"] + sorted({t for t in (1, 2, 4, phys, n) if 1 <= t <= n})
    return [("default" if x == "default" else int(x)) for x in parse_list(spec)]


def run_once(cmd, env, interval, timeout):
    err = tempfile.TemporaryFile()
    t0 = time.perf_counter()
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=err)
    killer = threading.Timer(timeout, p.kill)
    killer.start()
    smp = Sampler(lambda: [p.pid], interval) if IS_LINUX else None
    if smp:
        smp.start()
    _, status, ru = os.wait4(p.pid, 0)
    wall = time.perf_counter() - t0
    killer.cancel()
    code = (
        os.waitstatus_to_exitcode(status)
        if hasattr(os, "waitstatus_to_exitcode")
        else status >> 8
    )
    p.returncode = code
    if smp:
        smp.stop()
        smp.join()
    err.seek(0)
    msg = err.read().decode("utf8", "ignore").strip()[-300:]
    a = analyze(smp.snapshot(), t0, t0 + wall, 0.5) if smp else None
    return wall, ru.ru_utime + ru.ru_stime, ru.ru_maxrss / 1024, code, msg, a


def cmd_cli(args, quiet_header=False):
    info = sysinfo()
    prok, inp = find_prok(args.prok), Path(args.input)
    if not inp.is_file():
        sys.exit(f"ERROR: input not found: {inp}")
    if "debug" in prok.parts:
        log(
            "WARNING: using a DEBUG build of prok; timings are meaningless. Build with --release."
        )
    if not quiet_header:
        print_env(info)
    meta = image_info(inp)
    formats = parse_list(args.format)
    efforts = parse_list(args.effort, int)
    quals = parse_list(args.quality, int)
    plans = thread_plan(args.threads, info)
    configs = []
    for fmt, eff, thr in itertools.product(formats, efforts, plans):
        if fmt not in EXT:
            sys.exit(f"ERROR: unknown format '{fmt}'. Choose from: {', '.join(EXT)}")
        for q in (
            [None]
            if fmt in LOSSLESS_ONLY or (args.lossless and fmt not in LOSSY_ONLY)
            else quals
        ):
            configs.append(
                {
                    "format": fmt,
                    "effort": eff,
                    "quality": q,
                    "lossless": q is None,
                    "threads": thr,
                }
            )
    total = len(configs) * (args.runs + args.warmup)
    log(
        f"\nPlan: {len(configs)} configs x ({args.warmup} warm-up + {args.runs} runs) = {total} process runs. Ctrl-C saves partial results."
    )
    out_dir = Path(tempfile.mkdtemp(prefix="prok_perf_"))
    results, t_start = [], time.time()
    try:
        for i, cfg in enumerate(configs, 1):
            out = out_dir / f"out.{EXT[cfg['format']]}"
            cmd = [
                str(prok),
                str(inp),
                str(out),
                "--quiet",
                "--enc-speed",
                str(cfg["effort"]),
            ]
            cmd += (
                ["--enc-lossless"]
                if cfg["lossless"] and cfg["format"] not in LOSSLESS_ONLY
                else []
            )
            cmd += (
                ["--enc-quality", str(cfg["quality"])]
                if cfg["quality"] is not None
                else []
            )
            cmd += shlex.split(args.extra or "")
            env = dict(os.environ)
            env.pop("RAYON_NUM_THREADS", None)
            if cfg["threads"] != "default":
                env["RAYON_NUM_THREADS"] = str(cfg["threads"])
            runs, problem = [], None
            for k in range(args.warmup + args.runs):
                wall, cpu, rss, code, msg, a = run_once(
                    cmd, env, args.interval, args.timeout
                )
                if code != 0:
                    problem = f"exit {code}: {msg}"
                    break
                if k >= args.warmup:
                    runs.append(
                        mk_run(
                            wall,
                            cpu,
                            rss,
                            a or analyze([], 0, wall),
                            out_bytes=out.stat().st_size,
                            exit=code,
                        )
                    )
            verify = None
            if not problem and args.verify:
                v = subprocess.run(
                    [str(prok), str(out), str(out_dir / "verify.png"), "--quiet"],
                    capture_output=True,
                    text=True,
                )
                verify = {
                    "ok": v.returncode == 0,
                    "msg": (v.stderr or "").strip()[-200:],
                }
            entry = {
                "config": cfg,
                "runs": runs,
                "summary": summarize(runs) if runs else None,
                "verify": verify,
                "error": problem,
            }
            results.append(entry)
            s = entry["summary"]
            tag = f"[{i}/{len(configs)}] {cfg['format']} e{cfg['effort']} q{cfg['quality'] or 'lossless'} thr={cfg['threads']}"
            if problem:
                log(f"{tag}  FAILED {problem}")
            else:
                bad = (
                    ""
                    if not verify or verify["ok"]
                    else "  !! OUTPUT DOES NOT DECODE: " + verify["msg"]
                )
                log(
                    f"{tag}  wall {s['wall']['median']:.2f}s  cpu {s['cpu']['median']:.1f}s  cores {s['cores']['median']:.1f}  peak {s['peak_busy']}{bad}"
                )
    except KeyboardInterrupt:
        log("\nInterrupted: saving partial results.")
    finally:
        shutil.rmtree(out_dir, ignore_errors=True)
    doc = {
        "tool": "prok_perf",
        "schema": SCHEMA,
        "kind": "cli",
        "when": datetime.now().isoformat(timespec="seconds"),
        "prok": str(prok),
        "env": info,
        "input": {"path": str(inp), **meta},
        "duration_s": round(time.time() - t_start, 1),
        "sampling": IS_LINUX,
        "runs": results,
    }
    path = save(doc, args.out, "cli")
    print_cli_report(doc)
    log(f"\nSaved: {path}")
    return doc, path


def key_of(cfg):
    return (
        cfg.get("format"),
        cfg.get("effort"),
        "lossless" if cfg.get("lossless") else cfg.get("quality"),
    )


def scaling_rows(entries):
    """Rows for one (format, effort, quality) group, ordered by thread count."""
    ok = [e for e in entries if e.get("summary")]
    nums = sorted(
        (e for e in ok if isinstance(e["config"].get("threads"), int)),
        key=lambda e: e["config"]["threads"],
    )
    base = nums[0] if nums else None
    rows = []
    for e in sorted(
        ok,
        key=lambda e: (
            not isinstance(e["config"].get("threads"), int),
            e["config"].get("threads") or 0,
        ),
    ):
        s, t = e["summary"], e["config"].get("threads")
        sp = eff = kf = infl = None
        if (
            base
            and isinstance(t, int)
            and base["summary"]["wall"]["median"]
            and s["wall"]["median"]
        ):
            b = base["config"]["threads"]
            sp = base["summary"]["wall"]["median"] / s["wall"]["median"] * 1.0
            eff = sp / (t / b) * 100
            if t > b:
                kf = ((1 / sp) - (b / t)) / (1 - (b / t)) * 100 if sp else None
            infl = (
                s["cpu"]["median"] / base["summary"]["cpu"]["median"]
                if base["summary"]["cpu"]["median"]
                else None
            )
        rows.append(
            [
                t if t is not None else "-",
                num(s["wall"]["median"]),
                num(s["cpu"]["median"], 1),
                num(s["cores"]["median"], 1),
                s["peak_busy"],
                num(s["serial_pct"], 0),
                num(s["rss_mb"]["median"] if s["rss_mb"] else None, 0),
                num((s["out_bytes"] or 0) / 1024, 0),
                num(s["cv_pct"], 1),
                num(sp),
                num(eff, 0),
                num(kf, 0),
                num(infl),
            ]
        )
    return rows


SCALE_HEAD = [
    "threads",
    "wall s",
    "cpu s",
    "cores",
    "peak",
    "<=1thr%",
    "rss MB",
    "out KB",
    "+-wall%",
    "speedup",
    "eff%",
    "serial%",
    "cpu x",
]


def print_cli_report(doc):
    groups = collections.OrderedDict()
    for e in doc["runs"]:
        groups.setdefault(key_of(e["config"]), []).append(e)
    inp = doc["input"]
    print(
        f"\n== Native CLI results ==  input: {inp.get('path')}  ({inp.get('megapixels') or '?'} MP, {(inp.get('bytes') or 0) / 1e6:.1f} MB)"
    )
    for (fmt, eff, q), es in groups.items():
        print(
            f"\n-- {fmt}  effort {eff}  {'lossless' if q == 'lossless' else 'quality ' + str(q)} --"
        )
        print(table(SCALE_HEAD, scaling_rows(es)))
        for e in es:
            if e.get("error"):
                print(f"  FAILED threads={e['config']['threads']}: {e['error']}")
            if e.get("verify") and not e["verify"]["ok"]:
                print(
                    f"  !! threads={e['config']['threads']}: output does NOT decode ({e['verify']['msg']})"
                )
        for line in insights_scaling(es, doc["env"]):
            print("  *", line)
    print(
        "\nColumns: cores = cpu/wall; peak = most threads busy at once; <=1thr% = time with <=1 busy thread; eff% = speedup / ideal; "
        "serial% = Karp-Flatt serial fraction; cpu x = total work vs the 1-thread run."
    )


def insights_scaling(entries, env):
    out, ok = [], [e for e in entries if e.get("summary")]
    nums = [e for e in ok if isinstance(e["config"]["threads"], int)]
    if nums:
        top = max(nums, key=lambda e: e["config"]["threads"])
        s, t = top["summary"], top["config"]["threads"]
        n, phys = env.get("logical_cpus", t), env.get("physical_cores")
        if t > n:
            out.append(
                f"{t} threads on {n} CPUs: oversubscribed, so speedup beyond {n} is not possible on this machine."
            )
        elif t > 1 and s["cores"]["median"] < 0.6 * t:
            out.append(
                f"At {t} threads only {s['cores']['median']:.1f} cores were kept busy (peak {s['peak_busy']}): the encoder cannot use the extra threads."
            )
        if phys and phys < t <= n:
            out.append(
                f"{t} threads > {phys} physical cores (SMT): the last threads share cores and add little."
            )
    for e in ok:
        cv = e["summary"]["cv_pct"]
        if cv and cv > 15:
            out.append(
                f"threads={e['config']['threads']}: run-to-run spread {cv:.0f}% is high; repeat with --runs 5 on an idle machine."
            )
    d = next((e for e in ok if e["config"]["threads"] == "default"), None)
    if d and d["summary"]["serial_pct"] is not None and d["summary"]["serial_pct"] > 25:
        out.append(
            f"{d['summary']['serial_pct']:.0f}% of the default run had <=1 busy thread (decode/convert/finish stages run serially)."
        )
    return out


# ----------------------------------------------------------------------------- browser process selection
class BrowserPids:
    def __init__(self, rx=BROWSER_RE, pid=None):
        self.rx, self.pid, self.cache, self.t = rx, pid, [], 0.0

    def __call__(self):
        if time.time() - self.t < 1.0:
            return self.cache
        me, pids = {os.getpid(), os.getppid()}, []
        if self.pid:
            pids = [self.pid] + children_of(self.pid)
        else:
            for d in os.listdir("/proc"):
                if not d.isdigit() or int(d) in me:
                    continue
                try:
                    cmd = (
                        open(f"/proc/{d}/cmdline", "rb")
                        .read(400)
                        .replace(b"\0", b" ")
                        .decode("utf8", "ignore")
                    )
                except OSError:
                    continue
                if (
                    cmd
                    and self.rx.search(cmd)
                    and "prok_perf" not in cmd
                    and "pgrep" not in cmd
                ):
                    pids.append(int(d))
        self.cache, self.t = pids, time.time()
        return pids


def children_of(root):
    kids, parent = [], {}
    for d in os.listdir("/proc"):
        if d.isdigit():
            try:
                parent[int(d)] = int(
                    open(f"/proc/{d}/stat").read().rsplit(")", 1)[1].split()[1]
                )
            except (OSError, ValueError, IndexError):
                pass
    todo = [root]
    while todo:
        cur = todo.pop()
        for p, pp in parent.items():
            if pp == cur and p not in kids:
                kids.append(p)
                todo.append(p)
    return kids


def need_linux():
    if not IS_LINUX:
        sys.exit(
            "ERROR: browser CPU sampling needs Linux (/proc). Use the in-page timings on other systems."
        )


# ----------------------------------------------------------------------------- watch mode
def cmd_watch(args):
    need_linux()
    sel = BrowserPids(re.compile(args.browser, re.I), args.pid)
    smp = Sampler(sel, args.interval)
    smp.start()
    time.sleep(1.0)
    procs = sel()
    if not procs:
        sys.exit(
            f"ERROR: no process matching /{args.browser}/ found. Start your browser, or pass --pid / --browser REGEX."
        )
    log(
        f"Watching {len(procs)} browser processes ({sum(len(threads_of(p)) for p in procs)} threads)."
    )
    base = analyze(
        smp.snapshot(),
        time.perf_counter() - 1.0,
        time.perf_counter(),
        args.busy_threshold,
    )
    log(
        f"Idle baseline: {base['avg_cores']:.2f} cores. Now convert in the web app"
        + (
            f" (recording {args.duration}s)..."
            if args.duration
            else " (auto start/stop)..."
        )
    )
    t_start = t_end = None
    last_active = time.perf_counter()
    try:
        if args.duration:
            t_start = time.perf_counter()
            time.sleep(args.duration)
            t_end = time.perf_counter()
        else:
            deadline = time.perf_counter() + args.wait
            while time.perf_counter() < deadline:
                time.sleep(0.2)
                sn = smp.snapshot()[-3:]
                cores = (
                    sum(sum(s.deltas.values()) / HZ / s.dt for s in sn)
                    / max(len(sn), 1)
                    - base["avg_cores"]
                )
                now = time.perf_counter()
                if t_start is None and cores >= args.start_cores:
                    t_start = sn[0].t - sn[0].dt if sn else now
                    log("  activity detected, recording...")
                if t_start is not None:
                    if cores >= args.stop_cores:
                        last_active = now
                    print(
                        f"\r  {now - t_start:6.1f}s  {max(cores, 0):5.2f} cores busy ",
                        end="",
                        file=sys.stderr,
                        flush=True,
                    )
                    if now - last_active > args.idle:
                        t_end = last_active
                        break
            print(file=sys.stderr)
            if t_start is None:
                sys.exit(
                    f"No activity above {args.start_cores} cores within {args.wait}s. Nothing recorded."
                )
            t_end = t_end or time.perf_counter()
    except KeyboardInterrupt:
        t_end = time.perf_counter()
        if t_start is None:
            sys.exit("Interrupted before any activity.")
    time.sleep(args.interval * 1.5)
    snap = smp.snapshot()
    allt, wk = (
        analyze(snap, t_start, t_end, args.busy_threshold),
        analyze(snap, t_start, t_end, args.busy_threshold, WORKER_RE),
    )
    use, label = (
        (wk, "worker threads")
        if wk["cpu_s"] > 0.05
        else (allt, "all browser threads (no worker threads matched)")
    )
    cpu = (
        use["cpu_s"]
        if use is wk
        else max(0, use["cpu_s"] - base["avg_cores"] * use["wall"])
    )
    run = mk_run(use["wall"], cpu, allt["rss_peak_mb"], use, set=label)
    doc = {
        "tool": "prok_perf",
        "schema": SCHEMA,
        "kind": "browser-watch",
        "when": datetime.now().isoformat(timespec="seconds"),
        "env": sysinfo(),
        "baseline": base,
        "runs": [
            {
                "config": {"label": "watch"},
                "runs": [run],
                "summary": summarize([run]),
                "analysis_all": allt,
                "analysis_workers": wk,
            }
        ],
    }
    print_watch(run, allt, wk, base, label)
    log(f"\nSaved: {save(doc, args.out, 'watch')}")


def print_watch(run, allt, wk, base, label):
    print(f"\n== Browser activity ({label}) ==")
    print(
        table(
            [
                "wall s",
                "cpu s",
                "cores",
                "peak busy",
                "mean busy",
                "<=1thr %",
                "threads",
                "browser RSS MB",
            ],
            [
                [
                    num(run["wall"]),
                    num(run["cpu"], 1),
                    num(run["cores"], 1),
                    run["peak_busy"],
                    num(run["mean_busy"], 1),
                    num(run["serial_pct"], 0),
                    run["threads_peak"],
                    num(allt["rss_peak_mb"], 0),
                ]
            ],
        )
    )
    print(
        "\nTime spent with k busy threads (%):",
        "  ".join(f"{k}:{v}" for k, v in run["hist"].items()),
    )
    print(
        "CPU-seconds by thread type:",
        ", ".join(f"{k} {v:.1f}s" for k, v in (wk["groups"] or allt["groups"]).items()),
    )
    print(
        f"Idle browser baseline was {base['avg_cores']:.2f} cores (subtracted when worker threads could not be isolated)."
    )


# ----------------------------------------------------------------------------- serve (browser benchmark)
def normalize_browser(payload):
    base = (payload.get("baseline") or {}).get("all")
    out = []
    for r in payload.get("runs", []):
        entries = []
        for s in r.get("samples", []):
            a = s.get("analysis") or {}
            wk, al = a.get("workers"), a.get("all")
            if not al:
                continue
            use, is_wk = (wk, True) if wk and wk["cpu_s"] > 0.02 else (al, False)
            cpu = (
                use["cpu_s"]
                if is_wk
                else max(
                    0.0, use["cpu_s"] - (base["avg_cores"] * use["wall"] if base else 0)
                )
            )
            entries.append(
                mk_run(
                    s["wall_s"],
                    cpu,
                    al["rss_peak_mb"],
                    use,
                    out_bytes=s.get("out_bytes"),
                    set="worker threads" if is_wk else "all browser threads minus idle",
                )
            )
        out.append(
            {
                "config": r["config"],
                "init_ms": r.get("init_ms"),
                "runs": entries,
                "summary": summarize(entries) if entries else None,
                "verify": r.get("verify"),
                "error": r.get("error"),
            }
        )
    return out


def cmd_serve(args):
    args.interval = max(args.interval, 0.1)
    info = sysinfo()
    root = find_root()
    pkg = Path(args.pkg) if args.pkg else (root / "web" / "pkg" if root else None)
    if not pkg or not (pkg / "prok_wasm.js").is_file():
        sys.exit(
            "ERROR: WASM package not found. Build it first (cd web && npm run build:wasm:mt) or pass --pkg DIR."
        )
    threaded = "initThreadPool" in (pkg / "prok_wasm.js").read_text(errors="ignore")
    inp = Path(args.input) if args.input else None
    if inp and not inp.is_file():
        sys.exit(f"ERROR: input not found: {inp}")
    smp = None
    sel = BrowserPids(re.compile(args.browser, re.I), args.pid)
    if IS_LINUX:
        smp = Sampler(sel, args.interval)
        smp.start()
    else:
        log("NOTE: not Linux; CPU/core numbers unavailable, only page timings.")
    marks, done, saved = {}, threading.Event(), {}
    out_dir = Path(args.out_dir or (HERE / "results"))
    out_dir.mkdir(parents=True, exist_ok=True)
    mime = {
        ".js": "text/javascript",
        ".wasm": "application/wasm",
        ".json": "application/json",
        ".html": "text/html",
    }

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def send(self, code, body, ctype="application/json", extra=None):
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
            self.send_response(code)
            for k, v in {
                "Content-Type": ctype,
                "Content-Length": len(body),
                "Cache-Control": "no-store",
                "Cross-Origin-Opener-Policy": "same-origin",
                "Cross-Origin-Embedder-Policy": "require-corp",
                "Cross-Origin-Resource-Policy": "same-origin",
                **(extra or {}),
            }.items():
                self.send_header(k, str(v))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            p = urlparse(self.path).path
            if p in ("/", "/index.html"):
                f = HERE / "browser_bench.html"
                return (
                    self.send(200, f.read_bytes(), "text/html")
                    if f.is_file()
                    else self.send(
                        404,
                        {"error": "browser_bench.html missing next to prok_perf.py"},
                    )
                )
            if p in ("/pkg", "/pkg/"):
                return self.send(
                    200, (pkg / "prok_wasm.js").read_bytes(), "text/javascript"
                )
            if p.startswith("/pkg/"):
                f = (pkg / unquote(p[5:])).resolve()
                if pkg.resolve() in f.parents and f.is_file():
                    return self.send(
                        200,
                        f.read_bytes(),
                        mime.get(f.suffix, "application/octet-stream"),
                    )
                return self.send(404, {"error": "not found"})
            if p == "/input" and inp:
                return self.send(
                    200,
                    inp.read_bytes(),
                    "application/octet-stream",
                    {"X-Filename": inp.name},
                )
            if p == "/api/status":
                procs = sel() if smp else []
                names = collections.Counter(
                    n for pid in procs[:80] for _, n, _ in threads_of(pid)
                )
                return self.send(
                    200,
                    {
                        "sampler": bool(smp),
                        "browser_procs": len(procs),
                        "worker_threads_now": sum(
                            c for n, c in names.items() if WORKER_RE.search(n)
                        ),
                        "input": (
                            {"name": inp.name, **image_info(inp)} if inp else None
                        ),
                        "threaded_build": threaded,
                        "cpus": info["logical_cpus"],
                        "physical": info.get("physical_cores"),
                        "warnings": preflight(info),
                    },
                )
            self.send(404, {"error": "not found"})

        def do_POST(self):
            try:
                body = json.loads(
                    self.rfile.read(int(self.headers.get("Content-Length", 0)) or 0)
                    or b"{}"
                )
            except ValueError:
                return self.send(400, {"error": "bad json"})
            p = urlparse(self.path).path
            if p == "/api/mark":
                if body["event"] == "start":
                    marks[body["id"]] = time.perf_counter()
                    return self.send(200, {"ok": True})
                t0, t1 = marks.pop(body["id"], None), time.perf_counter()
                if t0 is None or not smp:
                    return self.send(200, {"ok": False})
                time.sleep(args.interval * 1.6)
                sn = smp.snapshot()
                return self.send(
                    200,
                    {
                        "ok": True,
                        "all": analyze(sn, t0, t1, args.busy_threshold),
                        "workers": analyze(sn, t0, t1, args.busy_threshold, WORKER_RE),
                    },
                )
            if p == "/api/result":
                doc = {
                    "tool": "prok_perf",
                    "schema": SCHEMA,
                    "kind": "browser",
                    "when": datetime.now().isoformat(timespec="seconds"),
                    "browser": body.get("browser"),
                    "page_env": body.get("env"),
                    "env": info,
                    "sampling": bool(smp),
                    "input": {
                        "path": str(inp) if inp else body.get("input", {}).get("name"),
                        **(image_info(inp) if inp else body.get("input", {})),
                    },
                    "baseline": body.get("baseline"),
                    "runs": normalize_browser(body),
                }
                path = save(
                    doc,
                    str(out_dir / f"browser-{datetime.now():%Y%m%d-%H%M%S}.json"),
                    "browser",
                )
                saved.update(doc=doc, path=path)
                done.set()
                return self.send(200, {"saved": str(path)})
            self.send(404, {"error": "not found"})

    port = args.port
    for _ in range(20):
        try:
            srv = ThreadingHTTPServer(("127.0.0.1", port), H)
            break
        except OSError:
            port += 1
    else:
        sys.exit("ERROR: no free port near " + str(args.port))
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{port}/"
    print(f"\nBrowser benchmark page: {url}")
    print(
        f"  WASM build: {'THREADED' if threaded else 'single-threaded'}   sampler: {'on' if smp else 'off'}   input: {inp or '(choose a file in the page)'}"
    )
    for w in preflight(info):
        print("  WARNING:", w)
    print(
        "Open the URL in the browser you actually use, click 'Run benchmark', and leave the machine alone until it finishes."
    )
    if args.open:
        webbrowser.open(url)
    try:
        done.wait(args.wait_timeout)
    except KeyboardInterrupt:
        pass
    srv.shutdown()
    if smp:
        smp.stop()
    return saved.get("doc"), saved.get("path")


# ----------------------------------------------------------------------------- compare / report
def load(path):
    d = json.loads(Path(path).read_text())
    if d.get("tool") != "prok_perf":
        sys.exit(f"ERROR: {path} is not a prok_perf results file.")
    return d


def index(doc):
    idx = collections.defaultdict(list)
    for e in doc["runs"]:
        if e.get("summary"):
            idx[key_of(e["config"])].append(e)
    return idx


def pick_cli(cands, threads):
    for e in cands:
        if e["config"].get("threads") == threads:
            return e, f"{threads} threads"
    d = [e for e in cands if e["config"].get("threads") == "default"]
    if d:
        return d[0], "default threads"
    nums = [e for e in cands if isinstance(e["config"].get("threads"), int)]
    return (
        (max(nums, key=lambda e: e["config"]["threads"]), "max threads")
        if nums
        else (cands[0], "first")
    )


def pairs(cli, web):
    ci, out = index(cli), []
    for e in web["runs"]:
        if not e.get("summary"):
            continue
        if e["config"].get("label") == "watch":
            for cands in ci.values():
                c, how = pick_cli(cands, None)
                out.append((c, e, how))
            continue
        cands = ci.get(key_of(e["config"]))
        if cands:
            c, how = pick_cli(cands, e["config"].get("threads"))
            out.append((c, e, how))
    return out


def decompose(c, b):
    cs, bs = c["summary"], b["summary"]
    wr = bs["wall"]["median"] / cs["wall"]["median"]
    cr = bs["cpu"]["median"] / cs["cpu"]["median"] if cs["cpu"]["median"] else None
    pr = (
        cs["cores"]["median"] / bs["cores"]["median"] if bs["cores"]["median"] else None
    )
    return wr, cr, pr


def verdicts(c, b):
    wr, cr, pr = decompose(c, b)
    out = []
    if cr and pr:
        if wr > 1.15:
            share = (
                (pr - 1) / ((pr - 1) + (cr - 1)) * 100
                if (pr > 1 and cr > 1)
                else (100 if pr > 1 else 0)
            )
            out.append(
                f"Browser is {wr:.2f}x slower = {cr:.2f}x more CPU work (WASM overhead) x {pr:.2f}x fewer busy cores (lost parallelism)."
            )
            if pr > 1.3 and pr > cr:
                out.append(
                    f"Biggest factor is parallelism: browser keeps {b['summary']['cores']['median']:.1f} cores busy vs {c['summary']['cores']['median']:.1f} native. "
                    f"Fixing it could recover up to {wr / cr:.1f}x."
                )
            elif cr > 1.3:
                out.append(
                    f"Biggest factor is extra CPU work ({cr:.2f}x): WASM codegen/SIMD or memory growth, not thread count."
                )
        elif wr < 0.87:
            out.append(
                f"Browser is faster than native by {1 / wr:.2f}x (check the CLI settings match)."
            )
        else:
            out.append(
                f"Browser and native are within {abs(wr - 1) * 100:.0f}% of each other."
            )
    if (
        b["summary"]["serial_pct"] is not None
        and c["summary"]["serial_pct"] is not None
        and b["summary"]["serial_pct"] - c["summary"]["serial_pct"] > 15
    ):
        out.append(
            f"Browser spends {b['summary']['serial_pct']:.0f}% of the time on <=1 busy thread vs {c['summary']['serial_pct']:.0f}% native: more serial or blocked stretches."
        )
    if b["summary"]["peak_busy"] < (c["summary"]["peak_busy"] or 0) * 0.7:
        out.append(
            f"Browser peak busy threads {b['summary']['peak_busy']} vs native {c['summary']['peak_busy']}."
        )
    ob, oc = b["summary"].get("out_bytes"), c["summary"].get("out_bytes")
    if ob and oc and abs(ob / oc - 1) > 0.05:
        out.append(
            f"Output sizes differ ({ob / 1024:.0f} KB browser vs {oc / 1024:.0f} KB native): not the same encoder settings/effort."
        )
    return out


def print_compare(cli, web):
    pr = pairs(cli, web)
    print("\n== Native CLI vs browser ==")
    if not pr:
        print(
            "No matching configurations (format / effort / quality) between the two files."
        )
        return pr
    print(
        f"CLI: {cli['env'].get('cpu_model')}  | browser: {(web.get('browser') or web['kind'])}"
    )
    rows = []
    for c, b, how in pr:
        cs, bs = c["summary"], b["summary"]
        wr, cr, par = decompose(c, b)
        k = key_of(c["config"])
        rows.append(
            [
                f"{k[0]} e{k[1]} q{k[2]}",
                how,
                b["config"].get("threads", "-"),
                num(cs["wall"]["median"]),
                num(bs["wall"]["median"]),
                num(wr) + "x",
                num(cs["cpu"]["median"], 1),
                num(bs["cpu"]["median"], 1),
                num(cr) + "x" if cr else "-",
                num(cs["cores"]["median"], 1),
                num(bs["cores"]["median"], 1),
                num(par) + "x" if par else "-",
                cs["peak_busy"],
                bs["peak_busy"],
            ]
        )
    print(
        table(
            [
                "config",
                "cli used",
                "web thr",
                "cli s",
                "web s",
                "wall x",
                "cli cpu",
                "web cpu",
                "cpu x",
                "cli cores",
                "web cores",
                "core gap",
                "cli pk",
                "web pk",
            ],
            rows,
        )
    )
    for c, b, how in pr:
        v = verdicts(c, b)
        if v:
            k = key_of(c["config"])
            print(
                f"\n{k[0]} e{k[1]} q{k[2]} (web threads {b['config'].get('threads', '-')} vs CLI {how}):"
            )
            for line in v:
                print("  *", line)
    print(
        "\nwall x = browser/CLI time; cpu x = browser/CLI total CPU work; core gap = CLI cores / browser cores. wall x = cpu x * core gap."
    )
    return pr


def write_html(cli, web, pr, path):
    css = (
        "body{font:14px system-ui;margin:2rem;max-width:1100px;color:#222}table{border-collapse:collapse;margin:1rem 0}"
        "td,th{padding:4px 10px;border-bottom:1px solid #ddd;text-align:right}td:first-child,th:first-child{text-align:left}"
        ".bar{height:12px;border-radius:3px;display:inline-block;vertical-align:middle}.c{background:#2f6fd0}.b{background:#d0602f}"
        ".h span{display:inline-block;height:16px}.note{background:#fff6e5;padding:.5rem 1rem;border-left:4px solid #e0a030;margin:.5rem 0}"
    )
    parts = [
        f"<!doctype html><meta charset=utf-8><title>prok_perf report</title><style>{css}</style><h1>Prokoptas performance: native CLI vs browser</h1>",
        f"<p>Generated {datetime.now():%Y-%m-%d %H:%M}. CPU: {html.escape(str(cli['env'].get('cpu_model')))} "
        f"({cli['env'].get('physical_cores')} cores / {cli['env'].get('logical_cpus')} threads). Browser: {html.escape(str(web.get('browser') or web['kind']))}.</p>",
    ]
    for w in preflight(cli["env"]):
        parts.append(f"<div class=note>{html.escape(w)}</div>")
    colors = [
        "#bbb",
        "#9ecae1",
        "#6baed6",
        "#4292c6",
        "#2171b5",
        "#08519c",
        "#08306b",
        "#041f4a",
    ]
    for c, b, how in pr:
        k, cs, bs = key_of(c["config"]), c["summary"], b["summary"]
        parts.append(
            f"<h2>{k[0]} effort {k[1]} {'lossless' if k[2] == 'lossless' else 'q' + str(k[2])}</h2><table><tr><th>metric<th>native CLI ({how})<th>browser ({b['config'].get('threads', '-')} thr)<th>ratio"
        )
        for name, getter, d in (
            ("Wall time (s)", lambda s: s["wall"]["median"], 2),
            ("Total CPU work (s)", lambda s: s["cpu"]["median"], 1),
            ("Avg cores busy", lambda s: s["cores"]["median"], 1),
        ):
            cv, bv = getter(cs), getter(bs)
            m = max(cv, bv) or 1
            parts.append(
                f"<tr><td>{name}<td><span class='bar c' style='width:{cv / m * 160:.0f}px'></span> {cv:.{d}f}<td><span class='bar b' style='width:{bv / m * 160:.0f}px'></span> {bv:.{d}f}<td>{(bv / cv if cv else 0):.2f}x"
            )
        parts.append(
            f"<tr><td>Peak busy threads<td>{cs['peak_busy']}<td>{bs['peak_busy']}<td><tr><td>Time with &le;1 busy thread<td>{num(cs['serial_pct'], 0)}%<td>{num(bs['serial_pct'], 0)}%<td></table>"
        )
        for label, e in (("native", c), ("browser", b)):
            h = e["runs"][0]["hist"]
            parts.append(
                f"<div class=h>{label}: "
                + "".join(
                    f"<span title='{n} busy threads: {p}%' style='width:{p * 3:.0f}px;background:{colors[min(int(n), 7)]}'></span>"
                    for n, p in h.items()
                )
                + " <small>(shade = busy threads, width = % of time)</small></div>"
            )
        for line in verdicts(c, b):
            parts.append(f"<p>&bull; {html.escape(line)}</p>")
    Path(path).write_text("".join(parts))


def cmd_compare(args):
    cli, web = load(args.cli), load(args.browser)
    if cli["kind"] != "cli":
        sys.exit("ERROR: first file must be a CLI results file (kind 'cli').")
    pr = print_compare(cli, web)
    if args.html and pr:
        write_html(cli, web, pr, args.html)
        print(f"\nHTML report: {args.html}")


def save(doc, out, prefix):
    path = (
        Path(out)
        if out
        else HERE / "results" / f"{prefix}-{datetime.now():%Y%m%d-%H%M%S}.json"
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=1))
    return path


def cmd_full(args):
    print_env(sysinfo())
    cli_doc, cli_path = cmd_cli(args, quiet_header=True)
    print("\n" + "=" * 70 + "\nNow the browser side.")
    web_doc, web_path = cmd_serve(args)
    if not web_doc:
        sys.exit("No browser results received.")
    pr = print_compare(cli_doc, web_doc)
    rep = Path(cli_path).with_name(
        "report-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".html"
    )
    if pr:
        write_html(cli_doc, web_doc, pr, rep)
        print(f"\nHTML report: {rep}")


def main():
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common_cli(p):
        p.add_argument(
            "--input",
            required=True,
            help="image to convert (use the SAME file for CLI and browser)",
        )
        p.add_argument(
            "--format",
            default="avif",
            help="comma list: avif,webp,jxl,jpeg,png,tiff,bmp",
        )
        p.add_argument(
            "--effort",
            default="8",
            help="comma list; maps to --enc-speed (AVIF: higher = faster)",
        )
        p.add_argument("--quality", default="80", help="comma list (lossy formats)")
        p.add_argument(
            "--lossless",
            action="store_true",
            help="lossless where the format allows it",
        )
        p.add_argument(
            "--threads",
            default="auto",
            help="auto | default | comma list, e.g. 1,2,4,8,12 (sets RAYON_NUM_THREADS)",
        )
        p.add_argument("--runs", type=int, default=3)
        p.add_argument("--warmup", type=int, default=1)
        p.add_argument(
            "--prok", help="path to prok binary (default: target/release/prok)"
        )
        p.add_argument("--extra", help="extra prok flags, quoted")
        p.add_argument(
            "--interval", type=float, default=0.05, help="sampling interval seconds"
        )
        p.add_argument(
            "--timeout",
            type=float,
            default=900,
            help="kill a single run after N seconds",
        )
        p.add_argument(
            "--no-verify",
            dest="verify",
            action="store_false",
            help="skip decoding the output back",
        )
        p.add_argument("--out", help="results JSON path")

    def common_web(p):
        p.add_argument(
            "--browser",
            default=BROWSER_RE.pattern,
            help="regex matching your browser's command line",
        )
        p.add_argument("--pid", type=int, help="browser main PID (instead of regex)")
        p.add_argument(
            "--busy-threshold",
            type=float,
            default=0.5,
            help="share of a core for a thread to count as busy",
        )

    sub.add_parser("env", help="system info and warnings")
    p = sub.add_parser("cli", help="benchmark the native CLI")
    common_cli(p)
    p = sub.add_parser("watch", help="sample the browser while you use the web app")
    common_web(p)
    p.add_argument(
        "--duration",
        type=float,
        help="record exactly N seconds instead of auto start/stop",
    )
    p.add_argument(
        "--wait",
        type=float,
        default=300,
        help="give up waiting for activity after N seconds",
    )
    p.add_argument("--start-cores", type=float, default=0.8)
    p.add_argument("--stop-cores", type=float, default=0.3)
    p.add_argument(
        "--idle",
        type=float,
        default=2.0,
        help="seconds below stop-cores that end a recording",
    )
    p.add_argument("--interval", type=float, default=0.1)
    p.add_argument("--out")

    def common_serve(p):
        common_web(p)
        p.add_argument("--pkg", help="web/pkg directory (default: <repo>/web/pkg)")
        p.add_argument("--port", type=int, default=8765)
        p.add_argument("--open", action="store_true", help="open the default browser")
        p.add_argument("--out-dir", help="where browser results are written")
        p.add_argument(
            "--wait-timeout",
            type=float,
            default=3600,
            help="stop waiting for browser results after N seconds",
        )

    p = sub.add_parser("serve", help="serve the in-browser benchmark page")
    common_serve(p)
    p.add_argument("--input")
    p.add_argument("--interval", type=float, default=0.1)
    p = sub.add_parser("compare", help="compare CLI and browser results")
    p.add_argument("cli")
    p.add_argument("browser")
    p.add_argument("--html")
    p = sub.add_parser("full", help="CLI sweep, then browser run, then comparison")
    common_cli(p)
    common_serve(p)
    args = ap.parse_args()
    if args.cmd == "full":
        args.interval = 0.05
    try:
        {
            "env": lambda a: print_env(sysinfo()),
            "cli": cmd_cli,
            "watch": cmd_watch,
            "serve": cmd_serve,
            "compare": cmd_compare,
            "full": cmd_full,
        }[args.cmd](args)
    except KeyboardInterrupt:
        sys.exit("\nInterrupted.")


if __name__ == "__main__":
    main()
