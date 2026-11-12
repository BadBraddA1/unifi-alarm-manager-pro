/**
 * Spoken door-ajar prompts for Talk phone notify.
 *
 * Prefer pre-rendered 8 kHz mono s16le PCM (Mac `say` via render-notify-pcm.sh).
 * Optional runtime fallback: espeak-ng/espeak + ffmpeg → cache under audio dir.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Campus SuperLink entry sensors (Protect names). */
export const CAMPUS_DOOR_NAMES = [
  "Front entry door left",
  "Front entry door right",
  "Side entrance",
  "Fellowship hall entrance",
  "Emergency exit 2",
  "Emergency exit 5",
  "Emergency exit 6",
  "Emergency exit 7 L",
  "Emergency exit 7 R",
  "Emergency exit 8",
] as const;

export function slugDoorName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Expand Protect short labels so TTS sounds natural. */
export function spokenDoorLabel(name: string): string {
  return name
    .replace(/\b7\s*L\b/gi, "7 left")
    .replace(/\b7\s*R\b/gi, "7 right")
    .replace(/\bL\b/g, "left")
    .replace(/\bR\b/g, "right")
    .replace(/\s+/g, " ")
    .trim();
}

export function doorAjarSpeech(
  doorName: string,
  stage: "warn" | "siren" = "warn",
): string {
  const door = spokenDoorLabel(doorName || "a campus door");
  if (stage === "siren") {
    return `${door} is still open on campus. Please close it now.`;
  }
  return `${door} has been left open on campus. Please check that door.`;
}

function audioDirs(): string[] {
  const dirs = [
    process.env.DOOR_AJAR_AUDIO_DIR?.trim(),
    process.env.AUDIO_DIR?.trim(),
    join(homedir(), ".config/uamp/audio"),
    join(process.cwd(), "assets"),
  ].filter(Boolean) as string[];
  return [...new Set(dirs)];
}

function namedPromptFile(doorName: string, stage: "warn" | "siren"): string {
  const slug = slugDoorName(doorName);
  if (stage === "siren") return `pa-sip-door-ajar-${slug}-still.pcm`;
  return `pa-sip-door-ajar-${slug}.pcm`;
}

function findPcm(fileName: string): Buffer | null {
  for (const dir of audioDirs()) {
    const path = join(dir, fileName);
    if (existsSync(path)) {
      const buf = readFileSync(path);
      if (buf.length) return buf;
    }
  }
  return null;
}

function which(bin: string): string | null {
  const r = spawnSync("which", [bin], { encoding: "utf8" });
  const path = (r.stdout || "").trim();
  return r.status === 0 && path ? path : null;
}

/**
 * Best-effort runtime TTS when a pre-rendered clip is missing.
 * Caches under ~/.config/uamp/audio/cache/.
 */
function synthesizeDoorAjarPcm(
  doorName: string,
  stage: "warn" | "siren",
): Buffer | null {
  const espeak = which("espeak-ng") || which("espeak");
  const ffmpeg = which("ffmpeg");
  if (!espeak || !ffmpeg) return null;

  const text = doorAjarSpeech(doorName, stage);
  const cacheDir = join(homedir(), ".config/uamp/audio/cache");
  try {
    mkdirSync(cacheDir, { recursive: true });
  } catch {
    return null;
  }
  const fileName = namedPromptFile(doorName, stage);
  const outPath = join(cacheDir, fileName);
  if (existsSync(outPath)) {
    const cached = readFileSync(outPath);
    if (cached.length) return cached;
  }

  const wavPath = join(cacheDir, `${fileName}.wav`);
  const speak = spawnSync(
    espeak,
    ["-v", "en-us", "-s", "150", "-w", wavPath, text],
    { encoding: "utf8" },
  );
  if (speak.status !== 0 || !existsSync(wavPath)) {
    console.warn(
      `[door-ajar] espeak failed: ${(speak.stderr || speak.error || "").toString().slice(0, 200)}`,
    );
    return null;
  }
  const pcm = spawnSync(
    ffmpeg,
    ["-y", "-loglevel", "error", "-i", wavPath, "-ar", "8000", "-ac", "1", "-f", "s16le", outPath],
    { encoding: "utf8" },
  );
  if (pcm.status !== 0 || !existsSync(outPath)) {
    console.warn(
      `[door-ajar] ffmpeg pcm failed: ${(pcm.stderr || pcm.error || "").toString().slice(0, 200)}`,
    );
    return null;
  }
  const buf = readFileSync(outPath);
  console.log(`[door-ajar] synthesized phone prompt for "${doorName}" (${stage})`);
  return buf.length ? buf : null;
}

export function loadDoorAjarSpokenPcm(
  doorName: string,
  stage: "warn" | "siren" = "warn",
): { pcm: Buffer; source: "named" | "tts" | "generic" | "none"; speech: string } {
  const speech = doorAjarSpeech(doorName, stage);
  const named = findPcm(namedPromptFile(doorName, stage));
  if (named) return { pcm: named, source: "named", speech };

  // Warn clip can stand in for siren if still-clip missing.
  if (stage === "siren") {
    const warnClip = findPcm(namedPromptFile(doorName, "warn"));
    if (warnClip) return { pcm: warnClip, source: "named", speech };
  }

  const tts = synthesizeDoorAjarPcm(doorName, stage);
  if (tts) return { pcm: tts, source: "tts", speech };

  const generic =
    findPcm("pa-sip-door-ajar.pcm") ||
    (() => {
      const fromEnv = process.env.DOOR_AJAR_PROMPT?.trim();
      if (fromEnv && existsSync(fromEnv)) return readFileSync(fromEnv);
      return null;
    })();
  if (generic?.length) return { pcm: generic, source: "generic", speech };

  return { pcm: Buffer.alloc(0), source: "none", speech };
}

export function listNamedDoorAjarPrompts(): Array<{
  door: string;
  slug: string;
  warn: boolean;
  still: boolean;
}> {
  return CAMPUS_DOOR_NAMES.map((door) => ({
    door,
    slug: slugDoorName(door),
    warn: Boolean(findPcm(namedPromptFile(door, "warn"))),
    still: Boolean(findPcm(namedPromptFile(door, "siren"))),
  }));
}
