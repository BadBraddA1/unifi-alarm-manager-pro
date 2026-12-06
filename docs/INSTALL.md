# Install — UniFi Alarm Manager Pro

End-to-end setup for a **new site**. Do the Pi first so speaker tests work before the cloud UI is live.

## 0. Checklist

- [ ] Protect NVR IP + local admin (or Integration API key)
- [ ] List of AI speaker IDs (Protect → Devices → each speaker → copy ID from URL/API)
- [ ] Audio files: bell, Code Red, Code Blue, All clear, doorbell tone/voice, optional test tone
- [ ] Cloudflare account + a custom domain (do not use a public Worker preview hostname in production)
- [ ] Optional: UniFi Talk console IP + third-party SIP extension
- [ ] Optional: Ably app for remote play
- [ ] Optional: Pushover app for door-ajar

## 1. Raspberry Pi — bootstrap

On the Pi (keyboard or temporary SSH):

```bash
# Optional: install your ops SSH key during bootstrap
SSH_PUBKEY='ssh-ed25519 AAAA… you@laptop' \
TZ_WANT=America/Chicago \
  bash <(curl -fsSL https://raw.githubusercontent.com/BadBraddA1/unifi-alarm-manager-pro/main/scripts/pi-bootstrap.sh)
```

This enables SSH, sets hostname `alarm-gw`, installs Tailscale (optional remote), and sets timezone.

## 2. Gateway install

```bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/unifi-alarm-manager-pro/main/apps/gateway/scripts/install.sh | bash
```

Creates:

| Item | Path |
|---|---|
| Repo | `~/unifi-alarm-manager-pro` |
| Config | `~/.config/uamp/gateway.env` |
| systemd | `uamp-gateway.service` |

```bash
curl -s http://127.0.0.1:8787/health
# edit config
nano ~/.config/uamp/gateway.env
sudo systemctl restart uamp-gateway
journalctl -u uamp-gateway -f
```

### Minimum `gateway.env`

```bash
PORT=8787
PLAY_JWT_SECRET=long-random-shared-with-worker
PROTECT_HOST=192.168.1.10
PROTECT_API_KEY=…
# or PROTECT_USER= / PROTECT_PASS= for a local Protect admin (needed for talkback)
AUDIO_DIR=~/.config/uamp/audio
ACTIONS={"bells.first":{"kind":"talkback","file":"Start_Bell_Tone.mp3","speakerIds":["YOUR_SPEAKER_ID"]}}
CORS_ORIGIN=https://alarm.example.com
```

Copy example clips into `AUDIO_DIR` (your recordings — this repo does not ship proprietary campus audio).

### Find speaker IDs

From the Pi (after Protect creds work):

```bash
# health / speakers endpoints once gateway can auth to Protect
curl -s http://127.0.0.1:8787/health | jq .
```

Or use Protect’s Integration API / UI device pages. IDs look like `6a3b…`.

## 3. Cloudflare Worker (staff UI)

On a Mac/dev machine with Wrangler logged in:

```bash
git clone https://github.com/BadBraddA1/unifi-alarm-manager-pro.git
cd unifi-alarm-manager-pro/apps/web
pnpm install

wrangler d1 create unifi-alarm-manager-pro
# paste database_id into wrangler.jsonc

# optional custom domain — uncomment routes in wrangler.jsonc

pnpm db:migrate

wrangler secret put SESSION_SECRET      # random
wrangler secret put PLAY_JWT_SECRET     # MUST match Pi
wrangler secret put GATEWAY_POLL_SECRET # for remote queue / agent
# if using Ably:
# wrangler secret put ABLY_API_KEY

# set vars in wrangler.jsonc: GATEWAY_URL (LAN), BELL_ACTIONS, EVACUATE_ACTIONS
pnpm deploy
```

Create the first **admin PIN** via your preferred bootstrap path (desk PIN admin after first admin exists — seed via D1 or temporary script; see `docs/CONFIG.md` → Staff PINs).

## 4. Wire remote play (optional but recommended)

On Pi `gateway.env`:

```bash
GATEWAY_POLL_SECRET=same-as-worker
CLOUD_POLL_URL=https://alarm.example.com/api/gateway/poll
CLOUD_ABLY_TOKEN_URL=https://alarm.example.com/api/gateway/ably-token
CLOUD_ABLY_PUSH=1
CORS_ORIGIN=https://alarm.example.com
```

Grant **remote** scope only to PINs that should fire speakers from cellular.

## 5. Feature packs (enable what you need)

### A. Emergency + bells

1. Put files in `AUDIO_DIR`.
2. Fill `ACTIONS` for `bells.*` and `evacuate.*`.
3. From the mobile UI (on LAN or remote PIN): First bell → walk the building.

### B. Doorbell

1. Set `DOORBELL_*` in `gateway.env` (speakers, volume, tone/voice files).
2. Protect → **Alarm Manager** → alarm on **Doorbell Ring** → Webhook  
   `http://PI_LAN_IP:8787/doorbell/ring?secret=FOB_WEBHOOK_SECRET`
3. Press the button; confirm speakers (and optional Talk phones).

### C. Door held open

Protect Alarm Manager cannot natively do “open longer than X minutes,” so the **Pi polls** sensors.

1. `DOOR_AJAR_ENABLED=1` plus warn/siren timings.
2. Map sensors → speakers / webhooks (`DOOR_AJAR_SPEAKER_MAP`, optional Pushover).
3. Optional Talk: `DOOR_AJAR_PHONES=1`, `DOOR_AJAR_NOTIFY_EXTS=…` — calls speak the door name when clips exist.
4. Inventory template: [`door-ajar-alarms.example.csv`](door-ajar-alarms.example.csv).
5. Test:

```bash
curl -s "http://127.0.0.1:8787/door-ajar?secret=FOB_SECRET"
curl -s "http://127.0.0.1:8787/door-ajar/test?secret=FOB_SECRET&stage=warn"
curl -s "http://127.0.0.1:8787/door-ajar/test?secret=FOB_SECRET&stage=siren"
```

### D. Fobs

1. Set `FOB_WEBHOOK_SECRET`.
2. Alarm Manager webhooks → `http://PI:8787/fob/…?secret=…` (see desk **System → Fobs** once UI is up).
3. Staff must **Arm fob** (app or Talk menu) before physical buttons fire (lease window).

### E. UniFi Talk PA

1. Talk → Third-Party SIP / device pointing at the Pi.
2. `PA_ENABLED=1`, `PA_TALK_*`, `PA_SPEAKER_IDS`.
3. Softphone test extension (speakers silent) before live PA.
4. Helper: `bash apps/gateway/scripts/install-pa.sh`

Details: [`CONFIG.md`](CONFIG.md).

## 6. Empty-building verification

1. Bell on each horn at bell volume.  
2. Short Code Blue → All clear.  
3. Doorbell webhook force.  
4. Door-ajar warn + siren tests.  
5. Remote queue from cellular (remote PIN).

## 7. Upgrades

```bash
cd ~/unifi-alarm-manager-pro
git pull --ff-only
cd apps/gateway && pnpm install && pnpm build
sudo systemctl restart uamp-gateway
```

Worker: `cd apps/web && pnpm deploy` (+ `pnpm db:migrate` if migrations added).

## Ops helpers

| Script | Purpose |
|---|---|
| `scripts/pi-ops-sudo.sh` | Passwordless `systemctl restart uamp-gateway` (optional) |
| `scripts/agent-pi.sh` | Hit Pi `/agent` with poll secret (`UAMP_PI_URL=…`) |
| `scripts/pi-sync-notify.sh` | Pull + merge desk-notify env + rebuild |
| `apps/gateway/scripts/render-notify-pcm.sh` | Generate Talk prompt PCM on a Mac |
