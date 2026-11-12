/**
 * G6 Entry doorbell → Protect AI speakers (tone + spoken lobby prompt).
 * Desk Talk phone ring stays in pa-sip.ts; this module is campus horns only.
 *
 * During Sunday/Wednesday service windows: soft tone on Lobby only @ ~40%
 * (security cue — no voice, no Fellowship, no desk phones).
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { withActionVolume } from "./protect.js";
import { isServiceWindow } from "./service-window.js";
import { startTalkback } from "./talkback.js";

/** Lobby + Fellowship hall — front door announce (no hallway horns). */
const DEFAULT_DOORBELL_SPEAKER_IDS = [
  "6a3b3da90010b103e4341d80", // Lobby
  "6a3b06950026b103e4329ce6", // Fellowship hall
];

function parseCsvIds(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return [
    ...new Set(
      raw
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter((id) => /^[a-f0-9]{16,32}$/i.test(id)),
    ),
  ];
}

export function doorbellSpeakerIds(): string[] {
  const fromEnv = parseCsvIds(process.env.DOORBELL_SPEAKER_IDS);
  if (fromEnv.length) return fromEnv;
  // Fall back to first two PA speakers if doorbell list unset.
  const pa = parseCsvIds(process.env.PA_SPEAKER_IDS);
  if (pa.length >= 2) return pa.slice(0, 2);
  if (pa.length === 1) return pa;
  return DEFAULT_DOORBELL_SPEAKER_IDS;
}

/** Lobby only — first DOORBELL_SPEAKER_IDS entry, or explicit override. */
export function doorbellLobbySpeakerId(): string | null {
  const override = parseCsvIds(process.env.DOORBELL_SERVICE_SPEAKER_ID);
  if (override[0]) return override[0];
  return doorbellSpeakerIds()[0] || DEFAULT_DOORBELL_SPEAKER_IDS[0] || null;
}

export function doorbellVolume(): number {
  const n = Number(process.env.DOORBELL_VOLUME ?? 60);
  if (!Number.isFinite(n)) return 60;
  return Math.max(10, Math.min(100, Math.round(n)));
}

/** Soft security cue during gathering windows (default 40%). */
export function doorbellServiceVolume(): number {
  const n = Number(process.env.DOORBELL_SERVICE_VOLUME ?? 40);
  if (!Number.isFinite(n)) return 40;
  return Math.max(10, Math.min(100, Math.round(n)));
}

function resolveAudioCandidate(name: "tone" | "voice" | "service"): string | null {
  const fromEnvKey =
    name === "tone"
      ? process.env.DOORBELL_TONE_FILE
      : name === "voice"
        ? process.env.DOORBELL_VOICE_FILE
        : process.env.DOORBELL_SERVICE_TONE_FILE;
  if (fromEnvKey?.trim() && existsSync(fromEnvKey.trim())) {
    return fromEnvKey.trim();
  }
  const defaults =
    name === "tone" || name === "service"
      ? [
          ...(name === "service" ? ["Doorbell_Service_Tone.mp3"] : []),
          "Doorbell_Tone.mp3",
          "Start_Bell_Tone.mp3",
          "Test_Start_Tone.mp3",
        ]
      : [
          "Doorbell_Lobby_Voice.mp3",
          "Doorbell_Lobby_Voice.ogg",
          "Doorbell_Voice.mp3",
        ];
  const dirs = [
    process.env.AUDIO_DIR?.trim(),
    join(homedir(), ".config/uamp/audio"),
    join(homedir(), "unifi-alarm-manager-pro/apps/gateway/audio"),
  ].filter(Boolean) as string[];
  for (const dir of dirs) {
    for (const file of defaults) {
      const path = join(dir, file);
      if (existsSync(path)) return path;
    }
  }
  return null;
}

export function getDoorbellSpeakerStatus() {
  const speakerIds = doorbellSpeakerIds();
  const tone = resolveAudioCandidate("tone");
  const voice = resolveAudioCandidate("voice");
  const serviceTone = resolveAudioCandidate("service");
  const lobbyId = doorbellLobbySpeakerId();
  return {
    enabled: process.env.DOORBELL_SPEAKERS !== "0",
    volume: doorbellVolume(),
    speakerIds,
    toneFile: tone,
    voiceFile: voice,
    ready: Boolean(tone || voice),
    service: {
      softCue: process.env.DOORBELL_SERVICE_SOFT !== "0",
      volume: doorbellServiceVolume(),
      speakerId: lobbyId,
      toneFile: serviceTone,
    },
  };
}

export type DoorbellSpeakerReport = {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  mode?: "full" | "service_soft";
  volume?: number;
  speakerIds?: string[];
  files?: string[];
  error?: string;
};

async function playFilesOnSpeakers(input: {
  actionId: string;
  files: string[];
  speakerIds: string[];
  volume: number;
  gapMs?: number;
  mode: "full" | "service_soft";
}): Promise<DoorbellSpeakerReport> {
  const { actionId, files, speakerIds, volume, gapMs, mode } = input;
  console.log(
    `[doorbell] ${mode} → ${speakerIds.join(",")} @ ${volume}% files=${files.map((f) => f.split("/").pop()).join("+")}`,
  );
  try {
    await withActionVolume(
      actionId,
      () =>
        startTalkback({
          actionId,
          files,
          speakerIds,
          awaitDone: true,
          gapMs: gapMs ?? 350,
        }),
      { speakerIds, settleMs: mode === "service_soft" ? 600 : 1200, volume },
    );
    return { ok: true, mode, volume, speakerIds, files };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[doorbell] ${mode} failed:`, message);
    return { ok: false, mode, volume, speakerIds, files, error: message };
  }
}

/**
 * Soft security cue: Lobby speaker only, tone only, ~40%.
 * No voice, no Fellowship, no desk phones (phones stay blocked in pa-sip).
 */
export async function playDoorbellServiceSoftCue(): Promise<DoorbellSpeakerReport> {
  if (process.env.DOORBELL_SPEAKERS === "0") {
    return { ok: true, skipped: true, reason: "DOORBELL_SPEAKERS=0" };
  }
  if (process.env.DOORBELL_SERVICE_SOFT === "0") {
    console.log("[doorbell] service soft cue disabled — DOORBELL_SERVICE_SOFT=0");
    return { ok: true, skipped: true, reason: "service_window" };
  }

  const lobbyId = doorbellLobbySpeakerId();
  if (!lobbyId) {
    return {
      ok: false,
      skipped: true,
      reason: "no_speakers",
      error: "No lobby speaker for service soft cue",
    };
  }

  const tone = resolveAudioCandidate("service");
  if (!tone) {
    return {
      ok: false,
      skipped: true,
      reason: "no_audio",
      error: "Missing Doorbell_Tone.mp3 for service soft cue",
    };
  }

  return playFilesOnSpeakers({
    actionId: "doorbell.service",
    files: [tone],
    speakerIds: [lobbyId],
    volume: doorbellServiceVolume(),
    gapMs: 0,
    mode: "service_soft",
  });
}

/**
 * Play doorbell tone + “Someone is at the front lobby door.” on configured AI speakers.
 * During service windows → soft Lobby-only cue instead of full announce.
 */
export async function playDoorbellOnSpeakers(meta?: {
  force?: boolean;
  /** Force soft Lobby cue (mid-week test); also used during real service windows. */
  soft?: boolean;
}): Promise<DoorbellSpeakerReport> {
  if (meta?.soft || isServiceWindow()) {
    return playDoorbellServiceSoftCue();
  }
  if (process.env.DOORBELL_SPEAKERS === "0") {
    return { ok: true, skipped: true, reason: "DOORBELL_SPEAKERS=0" };
  }

  const speakerIds = doorbellSpeakerIds();
  if (!speakerIds.length) {
    return {
      ok: false,
      skipped: true,
      reason: "no_speakers",
      error: "DOORBELL_SPEAKER_IDS empty",
    };
  }

  const tone = resolveAudioCandidate("tone");
  const voice = resolveAudioCandidate("voice");
  const files = [tone, voice].filter(Boolean) as string[];
  if (!files.length) {
    return {
      ok: false,
      skipped: true,
      reason: "no_audio",
      error:
        "Missing Doorbell_Lobby_Voice.mp3 / Start_Bell_Tone.mp3 under ~/.config/uamp/audio",
    };
  }

  return playFilesOnSpeakers({
    actionId: "doorbell.ring",
    files,
    speakerIds,
    volume: doorbellVolume(),
    gapMs: 350,
    mode: "full",
  });
}
