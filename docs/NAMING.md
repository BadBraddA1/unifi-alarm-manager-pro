# Naming — white-label guide

**Product name:** UniFi Alarm Manager Pro  
**Short:** Alarm Manager Pro / UAMP  
**Config dir:** `~/.config/uamp`  
**systemd:** `uamp-gateway`  
**Default hostname:** `alarm-gw`

## Suggested staff-facing labels

| Surface | Label |
|---|---|
| Mobile PWA | Alarm Manager Pro |
| Desk console | Desk |
| Emergency panel | Emergency |
| Class bells | Bells |
| PA line | Page line (not for emergency) |
| Fobs | Fobs |
| Door held open | Door ajar / Door held open |

## Emergency language

Keep **Code Red / Code Blue / All clear** unless your jurisdiction uses different standard terms — first responders already know these.

## Engineering ids (keep stable)

Action ids in `ACTIONS` and Worker vars (`bells.first`, `evacuate.code_red`, …) should stay stable once PINs and fobs reference them. Rename UI strings freely; rename action ids only with a migration plan.

## Trademark note

This project is not affiliated with Ubiquiti Inc. Avoid implying official Ubiquiti endorsement in marketing copy.
