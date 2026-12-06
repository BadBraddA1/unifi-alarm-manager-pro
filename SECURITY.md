# Security policy

## Supported versions

This project is pre-1.0. **Only the `main` branch is supported.** Older commits and unreleased branches do not receive security fixes.

## Reporting a vulnerability

Please report suspected vulnerabilities to **Hello@Braddcorp.com**. Do not open a public issue for an unpatched vulnerability. Include steps to reproduce and the affected version, and never include real secrets in a report. We aim to acknowledge reports within 7 days (best effort).

## Threat model (summary)

UniFi Alarm Manager Pro drives on-site UniFi Protect AI speakers from a PIN-gated cloud console and a Raspberry Pi gateway. It assumes:

- **The LAN is trusted more than the internet.** The Pi play endpoint must stay off the public internet.
- **PINs are credentials.** Anyone with a valid PIN can fire the actions in that PIN’s scope, including (if you grant it) remote play from cellular.
- **Speaker audio is public in the building.** Do not put sensitive room names or personal data in talkback clips or notification titles you later commit or share.

## What this project does

- PINs and session secrets are stored hashed or as Worker secrets, not in the repo.
- Example env files use placeholders (`alarm.example.com`, empty passwords, `SPEAKER_ID_1`).
- Arm/disarm and remote-play scope are explicit; remote is never implied by admin alone.

## What it does NOT do

- It does not hide the Pi from your LAN, and it does not replace a firewall or VPN.
- Webhook and SIP/PA paths are as strong as the secrets you set. Empty or example secrets are not safe.
- There is no cloud-side audit export or guaranteed retention policy beyond what you configure.

## Operator hygiene and hardening

- Never commit `.env`, `gateway.env`, `.dev.vars`, Pushover tokens, Protect API keys, speaker or sensor inventories, or real site hostnames.
- Put secrets in a secrets manager or root-only files (`chmod 600`). Inject Worker secrets with `wrangler secret put` (stdin), not files in git.
- Do **not** port-forward the Pi `:8787` play or `/agent` endpoints to the internet. Prefer site LAN plus Tailscale (or similar) for ops.
- Change every example secret (`PLAY_JWT_SECRET=change-me-shared-with-web`, webhook secrets, session secret) before going live.
- Grant **remote** PIN scope deliberately. Revoke contractor/temp PINs from the desk console.
- Treat convenience PA / SIP as a non-emergency path. Keep the softphone test extension speaker-silent.
- Keep `workers_dev` and preview URLs off in production, or put Cloudflare Access (or a similar authenticating proxy) in front.
- Run a secret scanner (gitleaks or trufflehog) over your fork before publishing it.

Product-specific notes (endpoints, PIN scopes, SIP, audio privacy) are in [docs/SECURITY.md](docs/SECURITY.md).
