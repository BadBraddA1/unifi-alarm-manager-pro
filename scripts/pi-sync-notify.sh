#!/usr/bin/env bash
# Pull latest gateway + enable speaker-check desk notify on the Pi.
# Run ON the Pi: curl -fsSL https://raw.githubusercontent.com/BadBraddA1/unifi-alarm-manager-pro/main/scripts/pi-sync-notify.sh | bash
set -euo pipefail

APP_HOME="${HOME}"
REPO="${APP_HOME}/unifi-alarm-manager-pro"
ENV_FILE="${APP_HOME}/.config/uamp/gateway.env"
AUDIO_DIR="${APP_HOME}/.config/uamp/audio"

# Override for your site: NOTIFY_EXTS=1001,1002 NOTIFY_LABELS=1001:Front desk,1002:Security
NOTIFY_EXTS="${NOTIFY_EXTS:-1001,1002}"
NOTIFY_LABELS="${NOTIFY_LABELS:-1001:Front desk,1002:Security phone}"
NOTIFY_ONLY="${SPEAKER_CHECK_NOTIFY_ONLY:-0}"

merge_env() {
  local key="$1"
  local val="$2"
  mkdir -p "$(dirname "$ENV_FILE")"
  touch "$ENV_FILE"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
  else
    echo "${key}=${val}" >> "$ENV_FILE"
  fi
}

echo "==> UniFi Alarm Manager Pro — sync desk notify on Pi"
echo "    repo=$REPO"
echo "    env=$ENV_FILE"

if [[ ! -d "$REPO/.git" ]]; then
  echo "ERROR: $REPO not found — run apps/gateway/scripts/install.sh first" >&2
  exit 1
fi

cd "$REPO"
git pull --ff-only origin main

merge_env "TEST_NOTIFY_EXTS" "$NOTIFY_EXTS"
merge_env "TEST_NOTIFY_LABELS" "$NOTIFY_LABELS"
merge_env "TEST_NOTIFY_FROM" "${TEST_NOTIFY_FROM:-9090}"
merge_env "PA_MAX_CONCURRENT_CALLS" "${PA_MAX_CONCURRENT_CALLS:-8}"
merge_env "SPEAKER_CHECK_NOTIFY_ONLY" "$NOTIFY_ONLY"
merge_env "TEST_NOTIFY_PROMPT" "${AUDIO_DIR}/pa-sip-test-notify.pcm"
merge_env "TEST_NOTIFY_DELAY_PROMPT" "${AUDIO_DIR}/pa-sip-test-delay.pcm"
# Door held-open → Talk phone(s) at warn stage
merge_env "DOOR_AJAR_PHONES" "${DOOR_AJAR_PHONES:-1}"
merge_env "DOOR_AJAR_NOTIFY_EXTS" "${DOOR_AJAR_NOTIFY_EXTS:-1002}"
merge_env "DOOR_AJAR_PROMPT" "${AUDIO_DIR}/pa-sip-door-ajar.pcm"

mkdir -p "$AUDIO_DIR"
missing=0
for f in pa-sip-test-notify.pcm pa-sip-test-delay.pcm pa-sip-goodbye.pcm pa-sip-door-ajar.pcm; do
  if [[ ! -s "${AUDIO_DIR}/${f}" ]]; then
    echo "MISSING: ${AUDIO_DIR}/${f}"
    missing=1
  fi
done
named_count=$(ls -1 "${AUDIO_DIR}"/pa-sip-door-ajar-*.pcm 2>/dev/null | wc -l | tr -d ' ')
if [[ "${named_count}" -lt 1 ]]; then
  echo "NOTE: no named door-ajar clips in ${AUDIO_DIR} (optional)"
  echo "  Mac: bash apps/gateway/scripts/render-notify-pcm.sh … door-ajar-named"
  echo "  then: scp ~/.config/uamp/audio/pa-sip-door-ajar*.pcm ${USER}@alarm-gw:${AUDIO_DIR}/"
fi
if [[ "$missing" -eq 1 ]]; then
  echo ""
  echo "Copy PCM clips from your Mac (one time):"
  echo "  scp ~/.config/uamp/audio/pa-sip-*.pcm ${USER}@alarm-gw:${AUDIO_DIR}/"
  echo "Or on a Mac: bash apps/gateway/scripts/render-notify-pcm.sh all"
  echo ""
fi

cd "$REPO/apps/gateway"
pnpm install
pnpm run build
sudo systemctl restart uamp-gateway

sleep 2
echo ""
echo "==> Health (look for testNotify.configured=true and promptReady=true):"
curl -s http://127.0.0.1:8787/health | python3 -m json.tool 2>/dev/null | head -40 || curl -s http://127.0.0.1:8787/health | head -c 800
echo ""
echo "Done. Speaker check: ${NOTIFY_EXTS} (notify-only=${NOTIFY_ONLY})."
