import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findAgyExecutable, findPythonExecutable, whichBin } from "./acp";

// npm run watermark:setup   installs Python packages from requirements-watermark.txt and verifies host tools
// npm run watermark:check   checks all CLI tools and Python packages without modifying anything

const ROOT: string = join(import.meta.dirname, "..");
const REQ_FILE: string = join(ROOT, "requirements.txt");

type CheckRow = {
  name: string;
  required: boolean;
  ok: boolean;
  detail: string;
  hint?: string;
};

function checkPythonModule(pythonExe: string, moduleName: string): boolean {
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
    pythonExe,
    ["-c", `import importlib.util, sys; sys.exit(0 if importlib.util.find_spec(${JSON.stringify(moduleName)}) else 1)`],
    { encoding: "utf8", timeout: 10_000, windowsHide: true },
  );
  return result.status === 0;
}

function inVirtualEnv(pythonExe: string): boolean {
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
    pythonExe,
    ["-c", "import sys; sys.exit(0 if sys.prefix != sys.base_prefix else 1)"],
    { encoding: "utf8", timeout: 10_000, windowsHide: true },
  );
  return result.status === 0;
}

function runChecks(): CheckRow[] {
  const rows: CheckRow[] = [];
  const agy: string | null = findAgyExecutable();
  rows.push({
    name: "Antigravity CLI (agy)",
    required: true,
    ok: Boolean(agy),
    detail: agy ?? "not found on PATH",
    hint: "Install Antigravity CLI (https://antigravity.google) or set ANTIGRAVITY_CLI.",
  });

  const ffmpeg: string | null = whichBin("ffmpeg");
  rows.push({
    name: "FFmpeg",
    required: true,
    ok: Boolean(ffmpeg),
    detail: ffmpeg ?? "not found on PATH",
    hint: process.platform === "win32" ? "winget install --id Gyan.FFmpeg -e" : "brew install ffmpeg",
  });

  const ffprobe: string | null = whichBin("ffprobe");
  rows.push({
    name: "FFprobe",
    required: true,
    ok: Boolean(ffprobe),
    detail: ffprobe ?? "not found on PATH",
    hint: "Included with FFmpeg.",
  });

  const pythonExe: string | null = findPythonExecutable();
  rows.push({
    name: "Python 3",
    required: true,
    ok: Boolean(pythonExe),
    detail: pythonExe ?? "not found on PATH",
    hint: process.platform === "win32" ? "winget install --id Python.Python.3.12 -e" : "brew install python@3.12",
  });

  const pyPackages: Array<{ mod: string; pkg: string; required: boolean; desc: string }> = [
    { mod: "yt_dlp", pkg: "yt-dlp", required: true, desc: "URL downloads (YouTube, Facebook, etc.)" },
    { mod: "numpy", pkg: "numpy", required: true, desc: "frame/pixel math in repair.py" },
    { mod: "PIL", pkg: "pillow", required: false, desc: "image editing in repair.py" },
    { mod: "cv2", pkg: "opencv-python-headless", required: false, desc: "cv2.inpaint & video/image repair" },
  ];

  for (const pkg of pyPackages) {
    const installed: boolean = Boolean(pythonExe && checkPythonModule(pythonExe, pkg.mod));
    rows.push({
      name: `Python: ${pkg.pkg}`,
      required: pkg.required,
      ok: installed,
      detail: installed ? `installed (${pkg.desc})` : `missing (${pkg.desc})`,
      hint: "Run: npm run watermark:setup",
    });
  }
  return rows;
}

function printReport(rows: CheckRow[]): boolean {
  console.log("\nWatermark tool status:");
  for (const row of rows) {
    const icon: "✓" | "✕" | "!" = row.ok ? "✓" : row.required ? "✕" : "!";
    const tag: "required" | "optional" = row.required ? "required" : "optional";
    console.log(`  [${icon}] ${row.name.padEnd(28)} (${tag})  ${row.detail}`);
    if (!row.ok && row.hint) console.log(`      -> ${row.hint}`);
  }
  const missingReq: CheckRow[] = rows.filter((row) => row.required && !row.ok);
  const missingOpt: CheckRow[] = rows.filter((row) => !row.required && !row.ok);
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
  const pythonExe: string | null = findPythonExecutable();
  if (!pythonExe) {
    console.error("Python 3 was not found on PATH. Install Python 3.12+ first, then re-run npm run watermark:setup.");
    process.exit(1);
  }
  if (!existsSync(REQ_FILE)) {
    console.error(`Missing requirements file: ${REQ_FILE}`);
    process.exit(1);
  }
  const userFlag: string[] = inVirtualEnv(pythonExe) ? [] : ["--user"];
  const args: string[] = ["-m", "pip", "install", ...userFlag, "-r", REQ_FILE];
  console.log(`Installing Python packages from requirements-watermark.txt using ${pythonExe}...`);
  const result: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(pythonExe, args, {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error("pip install failed. Check the output above and try again.");
    process.exit(result.status ?? 1);
  }
}

const checkOnly: boolean = process.argv.includes("--check");
if (!checkOnly) {
  installPythonDeps();
}
const allReady: boolean = printReport(runChecks());
process.exit(allReady ? 0 : 1);
