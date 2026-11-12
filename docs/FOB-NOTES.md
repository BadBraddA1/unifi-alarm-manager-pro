# Physical fobs — setup notes

Alarm Manager webhooks hit the Pi with `FOB_WEBHOOK_SECRET`. Staff must **Arm fob** (app or Talk menu option) before emergency buttons fire when `FOB_REQUIRE_LEASE=1`.

## Suggested button map

| Button | Action |
|--------|--------|
| **1** | Code Red |
| **2** | Code Blue |
| **4** (green) | All clear — or, while “Link my fob” is waiting, assigns that fob + arms the lease (no horns) |

## Register in Desk

Desk → System → Fobs: add a slug/name per device, copy the webhook URL into Protect Alarm Manager for that button/event.

Example slug table for your site:

| Slug | Name |
|------|------|
| `fob1` | FOB 1 |
| `fob2` | FOB 2 |
