# UniFi Alarm Manager Pro

White-label **campus / facility alarm stack** for UniFi Protect AI Speakers.

PIN-gated mobile + desk consoles in the cloud, a Raspberry Pi gateway on site, and Protect talkback for:

| Feature | What it does |
|---|---|
| **Emergency codes** | Code Red / Code Blue / All clear — looping talkback until cleared |
| **Class bells** | First / second bell + schedule at building time |
| **Arm / disarm** | Hold commands silent while unarmed; audit still logs |
| **Convenience PA** | UniFi Talk SIP dial-in → live page on speakers |
| **Physical fobs** | Protect Alarm Manager webhooks → same audio as the app |
| **Doorbell** | G6 Entry (or similar) ring → tone + voice on chosen speakers |
| **Door held open** | Poll SuperLink / door sensors; warn at 1 min, siren at 3 min; Pushover + Talk call that speaks the door name |
| **Remote play** | Off-LAN via Ably push (D1 poll fallback) for scoped PINs |

Built for people who will **install, operate, and maintain** it — not a demo.

> Not affiliated with Ubiquiti. “UniFi” / “Protect” / “Alarm Manager” are Ubiquiti product names. This project is a community gateway that drives Protect speakers and Alarm Manager webhooks.

## Architecture

```
Phone / desk  →  Cloudflare Worker + D1 (PINs, queue, audit)
                     │
                     ├─ on-site Wi‑Fi → Pi :8787/play (JWT)
                     └─ remote PIN    → Ably push → Pi (D1 poll fallback)
Pi gateway    →  UniFi Protect NVR  →  AI speakers
              ←  Alarm Manager webhooks (fob, doorbell)
              ←  sensor poll (door held open)
              ↔  UniFi Talk (PA + desk notify + door-ajar calls)
```

| Piece | Path |
|---|---|
| Web (Worker + UI) | `apps/web/` |
| Pi gateway | `apps/gateway/` |
| Install scripts | `scripts/`, `apps/gateway/scripts/` |
| Docs | `docs/` |

## Quick start

1. **[Install](docs/INSTALL.md)** — Pi bootstrap → gateway → Worker → first speaker test  
2. **[Configure](docs/CONFIG.md)** — `ACTIONS`, audio, doorbell, door-ajar, Talk, fobs  
3. **[Architecture](docs/ARCHITECTURE.md)** — how the pieces talk  
4. **[Security](docs/SECURITY.md)** — secrets, scopes, what not to expose  

```bash
# Pi
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/unifi-alarm-manager-pro/main/scripts/pi-bootstrap.sh | bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/unifi-alarm-manager-pro/main/apps/gateway/scripts/install.sh | bash
# then edit ~/.config/uamp/gateway.env

# Cloud (from a Mac/dev machine)
cd apps/web
pnpm install
wrangler d1 create unifi-alarm-manager-pro   # paste id into wrangler.jsonc
pnpm db:migrate
# wrangler secret put SESSION_SECRET PLAY_JWT_SECRET GATEWAY_POLL_SECRET …
pnpm deploy
```

Config lives at **`~/.config/uamp/gateway.env`** on the Pi. Audio clips under **`~/.config/uamp/audio/`**.

## Make it yours

| Knob | Where |
|---|---|
| Site name / PWA title | `apps/web/public/manifest.webmanifest`, `index.html`, desk HTML |
| Domain | `wrangler.jsonc` routes + `CORS_ORIGIN` / `CLOUD_*` URLs |
| Speakers & clips | `ACTIONS` JSON + files in `AUDIO_DIR` |
| Desk phones | `TEST_NOTIFY_*`, `DOOR_AJAR_NOTIFY_EXTS`, `DOORBELL_*` |
| Quiet hours (doorbell soft cue) | `apps/gateway/src/service-window.ts` or env overrides |
| Emergency SOP | Your own staff doc — see `docs/EMERGENCY-SOP.template.md` |

Keep a **private overlay** (or fork) for production IPs, speaker IDs, PINs, and SOP. This public repo stays example-shaped.

## Requirements

- UniFi Protect NVR with **AI Speakers** (talkback)
- Raspberry Pi (or any always-on LAN Linux box) with Node 22+
- Cloudflare account (Worker + D1) for the staff UI
- Optional: UniFi Talk (PA / desk notify / door-ajar calls), Ably (fast remote play), Pushover (door-ajar push)

## License

MIT — see [LICENSE](LICENSE).

## Status

Extracted from a production campus deployment and white-labeled for reuse. Expect to bring your own audio files, Protect Integration API key, and speaker IDs.
