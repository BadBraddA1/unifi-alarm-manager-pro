# Configuration reference

Primary file: **`~/.config/uamp/gateway.env`** (systemd `EnvironmentFile`).  
Template: [`apps/gateway/.env.example`](../apps/gateway/.env.example).

Worker secrets/vars: Wrangler secrets + `apps/web/wrangler.jsonc` `vars`.

## Core

| Variable | Purpose |
|---|---|
| `PORT` | Gateway HTTP (default `8787`) |
| `PLAY_JWT_SECRET` | Shared with Worker — signs `/play` JWTs |
| `PROTECT_HOST` | NVR LAN IP/hostname |
| `PROTECT_API_KEY` | Integration API key (preferred) |
| `PROTECT_USER` / `PROTECT_PASS` | Local Protect admin for talkback |
| `ACTIONS` | JSON map `actionId` → play definition |
| `AUDIO_DIR` | Directory of mp3/ogg/pcm assets |
| `CORS_ORIGIN` | Staff site origin |

### `ACTIONS` kinds

| `kind` | Behavior |
|---|---|
| `talkback` | Stream `file` to `speakerIds` (`loop` optional) |
| `sequence` | Ordered `steps`: talkback / wait / ringtone / testSound |
| `ringtone` | Protect ringtone ID (prefer talkback — bad IDs return HTTP 200 with silence) |
| `webhook` / `alarmWebhook` / `automation` | Trigger Protect-side objects |

Example second bell:

```json
{
  "kind": "sequence",
  "steps": [
    { "kind": "talkback", "file": "Start_Bell_Tone.mp3", "speakerIds": ["…"] },
    { "kind": "wait", "ms": 1500 },
    { "kind": "talkback", "file": "Start_Bell_Tone.mp3", "speakerIds": ["…"] }
  ]
}
```

## Cloud / remote

| Variable | Purpose |
|---|---|
| `GATEWAY_POLL_SECRET` | Auth for poll, Ably token, `/agent` |
| `CLOUD_POLL_URL` | `https://YOUR_HOST/api/gateway/poll` |
| `CLOUD_ABLY_TOKEN_URL` | Ably token endpoint |
| `CLOUD_ABLY_PUSH` | `1` enable / `0` disable |
| `CLOUD_POLL_MS` | Fallback poll interval (default 60s) |

## Talk / PA

| Variable | Purpose |
|---|---|
| `PA_ENABLED` | `1` to start SIP UA |
| `PA_EXT` / `PA_TEST_EXT` | Live PA vs earpiece test |
| `PA_TALK_HOST` / `PA_TALK_USER` / `PA_TALK_PASS` | Register to Talk |
| `PA_TALK_MODE` | `menu` (IVR) or `pa` (straight page) |
| `PA_SPEAKER_IDS` | Comma-separated speaker IDs for live page |
| `TEST_NOTIFY_EXTS` / `TEST_NOTIFY_LABELS` | Desk phones before speaker check |

Typical IVR (menu mode): **1** page, **2** phone test, **3** PIN alarm, **4** arm fob, **5** system arm/disarm.

## Fobs

| Variable | Purpose |
|---|---|
| `FOB_WEBHOOK_SECRET` | Shared with Alarm Manager webhook URLs |
| `FOB_REQUIRE_LEASE` | Require app/Talk arm window (default on) |
| `FOB_MAP` | Optional alias → actionId JSON |

## Doorbell

| Variable | Purpose |
|---|---|
| `DOORBELL_SPEAKERS` | `1` play on speakers |
| `DOORBELL_VOLUME` | Percent for the announce stitch |
| `DOORBELL_SPEAKER_IDS` | Where tone/voice play |
| `DOORBELL_TONE_FILE` / `DOORBELL_VOICE_FILE` | Clips |
| `DOORBELL_PHONES` / `DOORBELL_NOTIFY_EXTS` | Optional Talk ring |
| `DOORBELL_COOLDOWN_MS` | Ignore rapid re-rings |
| `DOORBELL_SERVICE_SOFT` | Quiet-hours Lobby-only soft tone |
| `DOORBELL_ALLOW_DURING_SERVICE` | Full announce even in quiet window |

Quiet hours default in `service-window.ts` — edit for your gathering schedule.

**Protect alarm:** trigger Doorbell Ring → webhook  
`http://PI_LAN_IP:8787/doorbell/ring?secret=YOUR_FOB_SECRET`

## Door held open

| Variable | Purpose |
|---|---|
| `DOOR_AJAR_ENABLED` | Master switch |
| `DOOR_AJAR_WARN_MS` | First notify (default 60s) |
| `DOOR_AJAR_SIREN_MS` | Siren stage (default 180s) |
| `DOOR_AJAR_POLL_MS` | Sensor poll interval |
| `DOOR_AJAR_PUSHOVER` | Named-door Pushover |
| `DOOR_AJAR_PHONES` / `DOOR_AJAR_NOTIFY_EXTS` | Talk call at warn |
| `DOOR_AJAR_PROMPT` | Generic PCM if no named clip |
| `DOOR_AJAR_SIREN_AUDIO` | Campus siren on/off |
| `DOOR_AJAR_SIREN_FILE` / `VOLUME` / `REPEAT` | Siren clip behavior |
| `DOOR_AJAR_SPEAKER_MAP` | `sensorId → speakerId` JSON |
| `DOOR_AJAR_PUSH_WEBHOOK_MAP` | Optional Protect push webhooks |

Pushover keys: `~/.config/uamp/pushover.env` (see `docs/pushover.env.example`).

Named speech clips: `pa-sip-door-ajar-<slug>.pcm` via `render-notify-pcm.sh`.

Inventory spreadsheet template: [`door-ajar-alarms.example.csv`](door-ajar-alarms.example.csv).

## Staff PINs (Worker / desk)

Scopes (internal ids):

| Scope | Can do |
|---|---|
| `bells` | Class bells only |
| `evacuate` | Emergency codes + fobs |
| `admin` | Desk console, arm/disarm, PIN admin |
| `remote` | Queue plays off campus (grant sparingly) |

Temp PINs can force change-on-first-login. Sessions / fob leases default to **3 hours**.

## Branding

| File | Change |
|---|---|
| `apps/web/public/manifest.webmanifest` | PWA name |
| `apps/web/public/index.html` / desk HTML | Titles, OG |
| `apps/web/public/app.js` / `desk/desk.js` | On-screen brand |
| `wrangler.jsonc` | Worker name, domain, D1 |

Keep production speaker IDs and secrets out of the public git history.
