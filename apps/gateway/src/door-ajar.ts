/**
 * SuperLink USL-Entry door-held-open monitor.
 *
 * Protect Alarm Manager cannot natively wait “open for X minutes”, so the Pi
 * polls sensors and:
 *   1 min → Pushover (named door) + call Talk ext(s) — optional UniFi webhook
 *   3 min → siren on nearest AI speaker (+ optional second Pushover / phone)
 *
 * Close resets the timers / flags for that door.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  fireAlarmManagerWebhook,
  listProtectSensors,
  withActionVolume,
  type ProtectSensor,
} from "./protect.js";
import { getPushoverStatus, sendPushover } from "./pushover.js";
import {
  getDoorAjarNotifyStatus,
  notifyDeskPhonesOfDoorAjar,
} from "./pa-sip.js";
import { startTalkback } from "./talkback.js";

const LOBBY = "6a3b3da90010b103e4341d80";
const FELLOWSHIP = "6a3b06950026b103e4329ce6";
const HALL_100 = "6a3b38450023b103e433fcab";
const HALL_200 = "6a3eee6d0024b103e44959f2";

/** Name substring → nearest speaker (first match wins). */
const DEFAULT_SPEAKER_BY_NAME: Array<{ match: RegExp; speakerId: string }> = [
  { match: /fellowship/i, speakerId: FELLOWSHIP },
  { match: /front entry/i, speakerId: LOBBY },
  { match: /side entrance/i, speakerId: LOBBY },
  { match: /emergency exit\s*2\b/i, speakerId: HALL_100 },
  { match: /emergency exit\s*[56]\b/i, speakerId: HALL_100 },
  { match: /emergency exit\s*7/i, speakerId: HALL_200 },
  { match: /emergency exit\s*8\b/i, speakerId: HALL_200 },
];

type DoorState = {
  id: string;
  name: string;
  openSince: number;
  warned: boolean;
  sirened: boolean;
  speakerId: string | null;
};

let doorStates = new Map<string, DoorState>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
let tickInFlight: Promise<void> | null = null;
let lastError: string | null = null;
let lastPollAt: number | null = null;
let sirenInFlight = false;

function warnMs(): number {
  const n = Number(process.env.DOOR_AJAR_WARN_MS ?? 60_000);
  return Number.isFinite(n) && n >= 5_000 ? n : 60_000;
}

function sirenMs(): number {
  const n = Number(process.env.DOOR_AJAR_SIREN_MS ?? 180_000);
  return Number.isFinite(n) && n >= 10_000 ? n : 180_000;
}

function pollMs(): number {
  const n = Number(process.env.DOOR_AJAR_POLL_MS ?? 15_000);
  return Number.isFinite(n) && n >= 5_000 ? Math.min(60_000, n) : 15_000;
}

function sirenVolume(): number {
  const n = Number(process.env.DOOR_AJAR_SIREN_VOLUME ?? 85);
  if (!Number.isFinite(n)) return 85;
  return Math.max(20, Math.min(100, Math.round(n)));
}

function enabled(): boolean {
  return !/^(0|false|no|off)$/i.test(
    (process.env.DOOR_AJAR_ENABLED || "1").trim(),
  );
}

/** Speaker siren at 3 min. Default on; set 0 for push-only (no campus audio). */
function sirenAudioEnabled(): boolean {
  return !/^(0|false|no|off)$/i.test(
    (process.env.DOOR_AJAR_SIREN_AUDIO || "1").trim(),
  );
}

function parseSpeakerMap(): Record<string, string> {
  try {
    const raw = (process.env.DOOR_AJAR_SPEAKER_MAP || "").trim();
    if (!raw) return {};
    const obj = JSON.parse(raw) as Record<string, string>;
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    console.warn("[door-ajar] invalid DOOR_AJAR_SPEAKER_MAP JSON");
    return {};
  }
}

function speakerForSensor(sensor: ProtectSensor): string | null {
  const map = parseSpeakerMap();
  if (map[sensor.id]) return map[sensor.id];
  if (map[sensor.name]) return map[sensor.name];
  for (const row of DEFAULT_SPEAKER_BY_NAME) {
    if (row.match.test(sensor.name)) return row.speakerId;
  }
  return LOBBY;
}

function resolveSirenFile(): string | null {
  const fromEnv = process.env.DOOR_AJAR_SIREN_FILE?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const dirs = [
    process.env.AUDIO_DIR?.trim(),
    join(homedir(), ".config/uamp/audio"),
    join(homedir(), "unifi-alarm-manager-pro/apps/gateway/audio"),
  ].filter(Boolean) as string[];
  for (const dir of dirs) {
    for (const file of ["Bell_1.mp3", "Start_Bell_Tone.mp3", "Test_Start_Tone.mp3"]) {
      const path = join(dir, file);
      if (existsSync(path)) return path;
    }
  }
  return null;
}

function entrySensors(list: ProtectSensor[]): ProtectSensor[] {
  return list.filter(
    (s) =>
      /USL-Entry/i.test(s.type) ||
      (typeof s.isOpened === "boolean" && /entry|door|exit/i.test(s.name)),
  );
}

function parseWebhookMap(): Record<string, string> {
  try {
    const raw = (process.env.DOOR_AJAR_PUSH_WEBHOOK_MAP || "").trim();
    if (!raw) return {};
    const obj = JSON.parse(raw) as Record<string, string>;
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    console.warn("[door-ajar] invalid DOOR_AJAR_PUSH_WEBHOOK_MAP JSON");
    return {};
  }
}

/** Per-door webhook id, else global DOOR_AJAR_PUSH_WEBHOOK_ID. */
function webhookIdForSensor(sensor: ProtectSensor, kind: "warn" | "siren"): string {
  const map = parseWebhookMap();
  const mapped = (map[sensor.id] || map[sensor.name] || "").trim();
  if (mapped) return mapped;
  if (kind === "siren") {
    return (
      process.env.DOOR_AJAR_SIREN_PUSH_WEBHOOK_ID ||
      process.env.DOOR_AJAR_PUSH_WEBHOOK_ID ||
      ""
    ).trim();
  }
  return (process.env.DOOR_AJAR_PUSH_WEBHOOK_ID || "").trim();
}

function unifiPushEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test(
    (process.env.DOOR_AJAR_UNIFI_PUSH || "0").trim(),
  );
}

function pushoverEnabled(): boolean {
  return !/^(0|false|no|off)$/i.test(
    (process.env.DOOR_AJAR_PUSHOVER || "1").trim(),
  );
}

/** Ring Talk phones at 1‑min warn. Default on; set DOOR_AJAR_PHONES=0 to disable. */
function phoneNotifyEnabled(): boolean {
  return !/^(0|false|no|off)$/i.test(
    (process.env.DOOR_AJAR_PHONES || "1").trim(),
  );
}

/** Also ring at 3‑min siren. Default off (warn call is enough). */
function phoneNotifyOnSiren(): boolean {
  return /^(1|true|yes|on)$/i.test(
    (process.env.DOOR_AJAR_PHONE_SIREN || "0").trim(),
  );
}

async function fireUniFiAppPush(sensor: ProtectSensor, kind: "warn" | "siren") {
  if (!unifiPushEnabled()) {
    return { ok: true, skipped: true as const, reason: "unifi_push_off" };
  }
  const id = webhookIdForSensor(sensor, kind);
  if (!id) {
    return { ok: false, reason: "no_webhook_id" as const };
  }
  try {
    await fireAlarmManagerWebhook(id);
    console.log(
      `[door-ajar] ${kind} UniFi webhook fired for "${sensor.name}" (${id.slice(0, 8)}…)`,
    );
    return { ok: true as const, webhookId: id };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[door-ajar] UniFi webhook failed:`, message);
    return { ok: false, reason: message };
  }
}

async function fireDoorAjarNotify(
  sensor: ProtectSensor,
  kind: "warn" | "siren",
  heldSec: number,
) {
  const title =
    kind === "siren"
      ? `Door still open — ${sensor.name}`
      : `Door held open — ${sensor.name}`;
  const message =
    kind === "siren"
      ? `${sensor.name} has been open for ${heldSec}s. Campus siren sounding on nearest speaker.`
      : `${sensor.name} has been open for ${heldSec}s (threshold ${Math.round(warnMs() / 1000)}s).`;

  const results: Record<string, unknown> = {};

  if (pushoverEnabled()) {
    const push = await sendPushover({
      title,
      message,
      priority: kind === "siren" ? 1 : 1,
      sound: kind === "siren" ? "siren" : "pushover",
    });
    results.pushover = push;
    if (push.ok) {
      console.log(
        `[door-ajar] ${kind} Pushover ok for "${sensor.name}" (sent ${push.sent})`,
      );
    } else {
      console.warn(
        `[door-ajar] ${kind} Pushover failed for "${sensor.name}":`,
        push.errors.join("; ") || "not configured",
      );
    }
  }

  const shouldCall =
    phoneNotifyEnabled() && (kind === "warn" || phoneNotifyOnSiren());
  if (shouldCall) {
    try {
      results.phones = await notifyDeskPhonesOfDoorAjar({
        requestedBy: `door-ajar.${kind}`,
        doorName: sensor.name,
        stage: kind,
      });
    } catch (err) {
      const messagePhone = err instanceof Error ? err.message : String(err);
      console.error(`[door-ajar] ${kind} phone notify failed:`, messagePhone);
      results.phones = { ok: false, error: messagePhone };
    }
  }

  results.unifi = await fireUniFiAppPush(sensor, kind);
  return results;
}

async function playSirenNear(sensor: ProtectSensor, speakerId: string) {
  if (!sirenAudioEnabled()) {
    console.log(`[door-ajar] siren audio off — push only for "${sensor.name}"`);
    return;
  }
  if (sirenInFlight) {
    console.log(`[door-ajar] siren skipped (already playing) for "${sensor.name}"`);
    return;
  }
  const file = resolveSirenFile();
  if (!file) {
    console.error("[door-ajar] no siren audio file found");
    return;
  }
  const volume = sirenVolume();
  const repeat = Math.max(1, Math.min(6, Number(process.env.DOOR_AJAR_SIREN_REPEAT || 3)));
  sirenInFlight = true;
  console.log(
    `[door-ajar] SIREN "${sensor.name}" → speaker ${speakerId} @ ${volume}% ×${repeat}`,
  );
  try {
    const files = Array.from({ length: repeat }, () => file);
    await withActionVolume(
      "door-ajar.siren",
      () =>
        startTalkback({
          actionId: "door-ajar.siren",
          files,
          speakerIds: [speakerId],
          awaitDone: true,
          gapMs: 250,
        }),
      { speakerIds: [speakerId], settleMs: 800, volume },
    );
  } catch (err) {
    console.error(
      "[door-ajar] siren failed:",
      err instanceof Error ? err.message : err,
    );
  } finally {
    sirenInFlight = false;
  }
}

async function tickOnce(): Promise<void> {
  if (!enabled()) return;
  const sensors = entrySensors(await listProtectSensors());
  lastPollAt = Date.now();
  lastError = null;
  const openIds = new Set<string>();

  for (const sensor of sensors) {
    if (sensor.isOpened !== true) continue;
    openIds.add(sensor.id);
    const openSince =
      sensor.openStatusChangedAt && sensor.openStatusChangedAt > 0
        ? sensor.openStatusChangedAt
        : Date.now();
    let state = doorStates.get(sensor.id);
    if (!state) {
      state = {
        id: sensor.id,
        name: sensor.name,
        openSince,
        warned: false,
        sirened: false,
        speakerId: speakerForSensor(sensor),
      };
      doorStates.set(sensor.id, state);
      console.log(
        `[door-ajar] open "${sensor.name}" since ${new Date(openSince).toISOString()} → speaker ${state.speakerId}`,
      );
    } else {
      // Protect sometimes refreshes openStatusChangedAt; keep earliest open for this episode.
      if (openSince < state.openSince) state.openSince = openSince;
      state.name = sensor.name;
      state.speakerId = state.speakerId || speakerForSensor(sensor);
    }

    const held = Date.now() - state.openSince;
    if (!state.warned && held >= warnMs()) {
      state.warned = true;
      const heldSec = Math.round(held / 1000);
      console.log(`[door-ajar] WARN 1m "${sensor.name}" held ${heldSec}s`);
      await fireDoorAjarNotify(sensor, "warn", heldSec);
    }
    if (!state.sirened && held >= sirenMs()) {
      state.sirened = true;
      const heldSec = Math.round(held / 1000);
      console.log(`[door-ajar] SIREN 3m "${sensor.name}" held ${heldSec}s`);
      await fireDoorAjarNotify(sensor, "siren", heldSec);
      if (state.speakerId) {
        await playSirenNear(sensor, state.speakerId);
      }
    }
  }

  for (const [id, state] of [...doorStates.entries()]) {
    if (openIds.has(id)) continue;
    console.log(`[door-ajar] closed "${state.name}"`);
    doorStates.delete(id);
  }
}

export function getDoorAjarStatus() {
  const open = [...doorStates.values()].map((d) => ({
    id: d.id,
    name: d.name,
    openSince: d.openSince,
    heldSec: Math.round((Date.now() - d.openSince) / 1000),
    warned: d.warned,
    sirened: d.sirened,
    speakerId: d.speakerId,
  }));
  return {
    enabled: enabled(),
    warnMs: warnMs(),
    sirenMs: sirenMs(),
    pollMs: pollMs(),
    sirenAudio: sirenAudioEnabled(),
    pushover: getPushoverStatus(),
    phones: getDoorAjarNotifyStatus(),
    unifiPush: unifiPushEnabled(),
    pushWebhookConfigured: Boolean(
      (process.env.DOOR_AJAR_PUSH_WEBHOOK_ID || "").trim() ||
        Object.keys(parseWebhookMap()).length,
    ),
    pushWebhookMappedDoors: Object.keys(parseWebhookMap()).length,
    lastPollAt,
    lastError,
    open,
  };
}

/** Manual test: pretend a sensor has been open long enough for warn or siren. */
export async function testDoorAjar(stage: "warn" | "siren", sensorId?: string) {
  const sensors = entrySensors(await listProtectSensors());
  const sensor =
    (sensorId ? sensors.find((s) => s.id === sensorId || s.name === sensorId) : null) ||
    sensors.find((s) => /front entry door left/i.test(s.name)) ||
    sensors[0];
  if (!sensor) throw new Error("No entry sensors found");
  const speakerId = speakerForSensor(sensor);
  const heldSec = stage === "siren" ? Math.round(sirenMs() / 1000) : Math.round(warnMs() / 1000);
  const notify = await fireDoorAjarNotify(sensor, stage, heldSec);
  if (stage === "warn") {
    return {
      sensor: { id: sensor.id, name: sensor.name },
      notify,
    };
  }
  if (speakerId) await playSirenNear(sensor, speakerId);
  return {
    sensor: { id: sensor.id, name: sensor.name },
    speakerId,
    siren: true,
    notify,
  };
}

export function startDoorAjarMonitor() {
  if (!enabled()) {
    console.log("[door-ajar] disabled (DOOR_AJAR_ENABLED=0)");
    return;
  }
  if (pollTimer) return;
  console.log(
    `[door-ajar] monitor on — warn ${warnMs() / 1000}s, siren ${sirenMs() / 1000}s, poll ${pollMs() / 1000}s, audio ${sirenAudioEnabled() ? "on" : "off (push only)"}`,
  );
  const run = () => {
    if (tickInFlight) return;
    tickInFlight = tickOnce()
      .catch((err) => {
        lastError = err instanceof Error ? err.message : String(err);
        console.error("[door-ajar] poll failed:", lastError);
      })
      .finally(() => {
        tickInFlight = null;
      });
  };
  run();
  pollTimer = setInterval(run, pollMs());
}
