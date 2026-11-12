# Architecture

## Components

### `apps/web` — Cloudflare Worker

- **Hono** API + static mobile (`/`) and desk (`/desk/`) UIs
- **D1** — PIN hashes, scopes, play queue, audit, fob leases, arm state, gateway heartbeat
- Sessions via cookie (`uamp_session`); play tokens via JWT shared with the Pi (`PLAY_JWT_SECRET`)
- Optional **Ably** — push play jobs to the gateway; live arm/activity sync to phones

### `apps/gateway` — on-site Node service

systemd unit `uamp-gateway` on the Pi (default port **8787**).

| Module | Role |
|---|---|
| `protect.ts` | Protect Integration / local API — speakers, volumes, talkback |
| `talkback.ts` / `play-local.ts` | Stream files from `AUDIO_DIR` to AI speakers |
| `cloud-jobs.ts` / `ably-push.ts` | Pull/queue remote plays + telemetry |
| `pa-sip.ts` / `talk-register.ts` | UniFi Talk SIP UA — PA menu, PIN codes, fob arm |
| `fob.ts` | Alarm Manager webhook → action play |
| `doorbell.ts` | Doorbell webhook → tone/voice (+ quiet-hours soft cue) |
| `door-ajar.ts` / `door-ajar-speech.ts` | Poll door sensors; warn / siren; Talk + Pushover |
| `test-notify.ts` | Desk phone notify before speaker check |
| `service-window.ts` | Site quiet hours for doorbell soft mode |
| `agent-remote.ts` | Authenticated `/agent` ops over LAN/Tailscale |
| `pushover.ts` | Door-ajar (and similar) pushes |

### Protect Alarm Manager

Used as a **webhook fan-in** for events Protect already understands (doorbell ring, fob buttons, optional push). Timed “door held open” is **not** available in Alarm Manager — that logic lives on the Pi.

## Trust boundaries

```
Internet → Worker (PIN + JWT) → either:
  A) Browser on LAN posts JWT to Pi /play
  B) Worker enqueues job; Pi receives Ably (or polls D1)
Pi → Protect (LAN, often self-signed TLS)
Pi ← Alarm Manager webhooks (shared secret query param)
```

Never expose Pi `:8787` to the public internet without auth. Prefer Tailscale or site LAN only. Webhook secrets must be long and rotated if leaked.

## Data flow — emergency code

1. Staff PIN → Worker validates scope `evacuate`
2. If system **unarmed** → audit “held”; speakers silent
3. If armed → JWT play or cloud job → gateway `ACTIONS["evacuate.code_red"]`
4. Talkback loops until All clear / stop

## Data flow — door held open

1. Gateway polls Protect sensors on `DOOR_AJAR_POLL_MS`
2. Open longer than `DOOR_AJAR_WARN_MS` → Pushover + Talk call (named clip if present)
3. Open longer than `DOOR_AJAR_SIREN_MS` → campus siren talkback (optional) + optional second notify
4. Close resets state

## Why a Pi

Protect talkback and reliable LAN webhooks need an always-on host next to the NVR. The Worker stays off-LAN for staff phones; the Pi is the only process that must reach Protect.
