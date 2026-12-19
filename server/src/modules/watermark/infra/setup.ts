import { whichBin } from "./bin";

// npm run watermark:check   checks all CLI tools (ffmpeg, ffprobe) without modifying anything

type CheckRow = {
  name: string;
  required: boolean;
  ok: boolean;
  detail: string;
  hint?: string;
};

function runChecks(): CheckRow[] {
  const rows: CheckRow[] = [];
  const ffmpeg: string | null = whichBin("ffmpeg");
  rows.push({
    name: "FFmpeg",
    required: true,
    ok: Boolean(ffmpeg),
    detail: ffmpeg ?? "not found on PATH or ffmpeg-static",
    hint: "Run npm install in server/ to restore ffmpeg-static, or install FFmpeg on PATH.",
  });

  const ffprobe: string | null = whichBin("ffprobe");
  rows.push({
    name: "FFprobe",
    required: true,
    ok: Boolean(ffprobe),
    detail: ffprobe ?? "not found on PATH or ffprobe-static",
    hint: "Run npm install in server/ to restore ffprobe-static, or install FFprobe on PATH.",
  });

  return rows;
}

function printReport(rows: CheckRow[]): boolean {
  console.log("\nWatermark tool status:");
  for (const row of rows) {
    const icon: "✓" | "✕" = row.ok ? "✓" : "✕";
    console.log(`  [${icon}] ${row.name.padEnd(12)} (required)  ${row.detail}`);
    if (!row.ok && row.hint) console.log(`      -> ${row.hint}`);
  }
  const missingReq: CheckRow[] = rows.filter((row) => row.required && !row.ok);
  console.log("");
  if (missingReq.length) {
    console.log(`Missing ${missingReq.length} required tool(s). Fix the items marked [✕] above.`);
    return false;
  }
  console.log("All required watermark tools (Node.js + FFmpeg/FFprobe) are ready.");
  return true;
}

const ok: boolean = printReport(runChecks());
process.exit(ok ? 0 : 1);
