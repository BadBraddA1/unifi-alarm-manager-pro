# Security notes

## Secrets

| Secret | Where | Notes |
|---|---|---|
| `SESSION_SECRET` | Worker only | Cookie signing |
| `PLAY_JWT_SECRET` | Worker + Pi | Same value; rotates require both sides |
| `GATEWAY_POLL_SECRET` | Worker + Pi | Remote poll, Ably token, `/agent` |
| `FOB_WEBHOOK_SECRET` | Pi + Protect Alarm Manager URLs | Treat like a password |
| `PROTECT_API_KEY` / local admin | Pi only | NVR access |
| Pushover tokens | `~/.config/uamp/pushover.env` | Door-ajar pushes |
| Ably key | Worker | Remote realtime |

Never commit `.env`, `gateway.env`, `.dev.vars`, or real speaker/sensor inventories tied to a live site.

## Network

- Do **not** port-forward `:8787` to the internet.
- Prefer site LAN + Tailscale for ops.
- Alarm Manager webhooks should target the Pi **LAN** IP (or Tailscale if Protect can reach it).

## PIN scopes

- **remote** is never implied by admin — add deliberately.
- Revoke temp / contractor PINs from Desk → Staff.
- Arm/disarm is admin-only; unarmed still audits “held” plays.

## SIP / PA

- Convenience PA is **not** an emergency path. Train staff: codes via app or armed fob.
- Softphone **test** extension must stay speaker-silent (`PA_TEST_EXT`).

## Ops endpoints

`/agent` is powerful (env, logs, sync). Protect with `GATEWAY_POLL_SECRET` and keep it off the public internet. Optional `scripts/pi-ops-sudo.sh` only allows restart/status — still use sparingly.

## Audio / privacy

Door-ajar Talk calls may speak door names. Named PCM clips and Pushover titles should match your privacy policy (don’t put sensitive room names in public repos).

## Disclosure

If you find a vulnerability in this project, email **Hello@Braddcorp.com**. Do not file a public issue with exploit details. See the root [SECURITY.md](../SECURITY.md) for the full policy.
