/**
 * Pushover notifier for campus alerts (door-ajar, etc.).
 *
 * Config (prefer ~/.config/uamp/pushover.env via systemd EnvironmentFile):
 *   PUSHOVER_APP_TOKEN=…          # dedicated “Campus” app on pushover.net
 *   PUSHOVER_USER_KEYS=user1,user2  # comma-separated — add staff keys anytime
 *   PUSHOVER_USER_KEY=…           # optional single-user alias
 *   PUSHOVER_DEVICE=…             # optional device filter
 *   PUSHOVER_PRIORITY=1           # -2..2 (2 = emergency, needs retry/expire)
 */

export type PushoverSendResult = {
  ok: boolean;
  sent: number;
  failed: number;
  errors: string[];
};

function appToken(): string {
  return (
    process.env.DOOR_AJAR_PUSHOVER_TOKEN ||
    process.env.PUSHOVER_APP_TOKEN ||
    process.env.PUSHOVER_TOKEN ||
    ""
  ).trim();
}

/** All recipient user keys (deduped). */
export function pushoverUserKeys(): string[] {
  const raw = [
    process.env.DOOR_AJAR_PUSHOVER_USER_KEYS,
    process.env.PUSHOVER_USER_KEYS,
    process.env.PUSHOVER_USER_KEY,
  ]
    .filter(Boolean)
    .join(",");
  return [
    ...new Set(
      raw
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

export function getPushoverStatus() {
  const users = pushoverUserKeys();
  return {
    configured: Boolean(appToken() && users.length),
    appTokenSet: Boolean(appToken()),
    userCount: users.length,
  };
}

async function postPushover(params: Record<string, string>): Promise<{
  ok: boolean;
  status: number;
  body: string;
}> {
  const body = new URLSearchParams(params).toString();
  const res = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, body: text };
}

/**
 * Send one message to every configured user key.
 * Safe no-op if token/users missing.
 */
export async function sendPushover(input: {
  title: string;
  message: string;
  priority?: number;
  url?: string;
  urlTitle?: string;
  sound?: string;
}): Promise<PushoverSendResult> {
  const token = appToken();
  const users = pushoverUserKeys();
  if (!token || !users.length) {
    return {
      ok: false,
      sent: 0,
      failed: 0,
      errors: ["Pushover not configured (APP_TOKEN + USER_KEYS)"],
    };
  }

  let priority = Number(
    input.priority ?? process.env.PUSHOVER_PRIORITY ?? 1,
  );
  if (!Number.isFinite(priority)) priority = 1;
  priority = Math.max(-2, Math.min(2, Math.round(priority)));

  const device = (process.env.PUSHOVER_DEVICE || "").trim();
  const errors: string[] = [];
  let sent = 0;

  for (const user of users) {
    const params: Record<string, string> = {
      token,
      user,
      title: input.title.slice(0, 250),
      message: input.message.slice(0, 1024),
      priority: String(priority),
    };
    if (device) params.device = device;
    if (input.url) params.url = input.url;
    if (input.urlTitle) params.url_title = input.urlTitle;
    if (input.sound) params.sound = input.sound;
    // Emergency priority requires retry/expire
    if (priority === 2) {
      params.retry = String(
        Math.max(30, Number(process.env.PUSHOVER_RETRY_SEC || 60)),
      );
      params.expire = String(
        Math.max(60, Number(process.env.PUSHOVER_EXPIRE_SEC || 600)),
      );
    }

    try {
      const res = await postPushover(params);
      if (res.ok) {
        sent += 1;
      } else {
        errors.push(`${user.slice(0, 6)}…: HTTP ${res.status} ${res.body.slice(0, 120)}`);
      }
    } catch (err) {
      errors.push(
        `${user.slice(0, 6)}…: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return {
    ok: sent > 0 && errors.length === 0,
    sent,
    failed: errors.length,
    errors,
  };
}
