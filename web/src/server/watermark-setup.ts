import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findAgyExecutable, findPythonExecutable, whichBin } from "../infra/watermark-acp";

// npm run watermark:setup   installs Python packages from requirements-watermark.txt and verifies host tools
// npm run watermark:check   checks all CLI tools and Python packages without modifying anything

const ROOT = join(import.meta.dirname, "../..");
const REQ_FILE = join(ROOT, "requirements-watermark.txt");

interface CheckRow {
  name: string;
  required: boolean;
  ok: boolean;
  detail: string;
  hint?: string;
}

function checkPythonModule(pythonExe: string, mod: string): boolean {
  const res = spawnSync(
    pythonExe,
    ["-c", `import importlib.util, sys; sys.exit(0 if importlib.util.find_spec(${JSON.stringify(mod)}) else 1)`],
    { encoding: "utf8", timeout: 10_000, windowsHide: true },
  );
  return res.status === 0;
}

function inVirtualEnv(pythonExe: string): boolean {
  const res = spawnSync(
    pythonExe,
    ["-c", "import sys; sys.exit(0 if sys.prefix != sys.base_prefix else 1)"],
    { encoding: "utf8", timeout: 10_000, windowsHide: true },
  );
  return res.status === 0;
}

function runChecks(): CheckRow[] {
  const rows: CheckRow[] = [];
  const agy = findAgyExecutable();
  rows.push({
    name: "Antigravity CLI (agy)",
    required: true,
    ok: Boolean(agy),
    detail: agy ?? "not found on PATH",
    hint: "Install Antigravity CLI (https://antigravity.google) or set ANTIGRAVITY_CLI.",
  });

  const ffmpeg = whichBin("ffmpeg");
  rows.push({
    name: "FFmpeg",
    required: true,
    ok: Boolean(ffmpeg),
    detail: ffmpeg ?? "not found on PATH",
    hint: process.platform === "win32" ? "winget install --id Gyan.FFmpeg -e" : "brew install ffmpeg",
  });

  const ffprobe = whichBin("ffprobe");
  rows.push({
    name: "FFprobe",
    required: true,
    ok: Boolean(ffprobe),
    detail: ffprobe ?? "not found on PATH",
    hint: "Included with FFmpeg.",
  });

  const py = findPythonExecutable();
  rows.push({
    name: "Python 3",
    required: true,
    ok: Boolean(py),
    detail: py ?? "not found on PATH",
    hint: process.platform === "win32" ? "winget install --id Python.Python.3.12 -e" : "brew install python@3.12",
  });

  const pyPackages: Array<{ mod: string; pkg: string; required: boolean; desc: string }> = [
    { mod: "yt_dlp", pkg: "yt-dlp", required: true, desc: "URL downloads (YouTube, Facebook, etc.)" },
    { mod: "numpy", pkg: "numpy", required: true, desc: "frame/pixel math in repair.py" },
    { mod: "PIL", pkg: "pillow", required: false, desc: "image editing in repair.py" },
    { mod: "cv2", pkg: "opencv-python-headless", required: false, desc: "cv2.inpaint & video/image repair" },
  ];

  for (const p of pyPackages) {
    const ok = Boolean(py && checkPythonModule(py, p.mod));
    rows.push({
      name: `Python: ${p.pkg}`,
      required: p.required,
      ok,
      detail: ok ? `installed (${p.desc})` : `missing (${p.desc})`,
      hint: "Run: npm run watermark:setup",
    });
  }
  return rows;
}

function printReport(rows: CheckRow[]): boolean {
  console.log("\nWatermark tool status:");
  for (const r of rows) {
    const icon = r.ok ? "✓" : r.required ? "✕" : "!";
    const tag = r.required ? "required" : "optional";
    console.log(`  [${icon}] ${r.name.padEnd(28)} (${tag})  ${r.detail}`);
    if (!r.ok && r.hint) console.log(`      -> ${r.hint}`);
  }
  const missingReq = rows.filter((r) => r.required && !r.ok);
  const missingOpt = rows.filter((r) => !r.required && !r.ok);
  console.log("");
  if (missingReq.length) {
    console.log(`Missing ${missingReq.length} required tool(s). Fix the items marked [✕] above.`);
    return false;
  }
  if (missingOpt.length) {
    console.log(`All required tools are ready (${missingOpt.length} recommended Python package(s) optional).`);
  } else {
    console.log("All required and recommended watermark tools are ready.");
  }
  return true;
}

function installPythonDeps(): void {
  const py = findPythonExecutable();
  if (!py) {
    console.error("Python 3 was not found on PATH. Install Python 3.12+ first, then re-run npm run watermark:setup.");
    process.exit(1);
  }
  if (!existsSync(REQ_FILE)) {
    console.error(`Missing requirements file: ${REQ_FILE}`);
    process.exit(1);
  }
  const userFlag = inVirtualEnv(py) ? [] : ["--user"];
  const args = ["-m", "pip", "install", ...userFlag, "-r", REQ_FILE];
  console.log(`Installing Python packages from requirements-watermark.txt using ${py}...`);
  const res = spawnSync(py, args, { stdio: "inherit" });
  if (res.status !== 0) {
    console.error("pip install failed. Check the output above and try again.");
    process.exit(res.status ?? 1);
  }
}

const checkOnly = process.argv.includes("--check");
if (!checkOnly) {
  installPythonDeps();
}
const ok = printReport(runChecks());
process.exit(ok ? 0 : 1);
