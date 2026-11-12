#!/usr/bin/env bash
# Render 8 kHz mono s16le PCM clips for speaker-check desk notify (macOS say + ffmpeg).
# Usage:
#   bash scripts/render-notify-pcm.sh notify
#   bash scripts/render-notify-pcm.sh delay
#   bash scripts/render-notify-pcm.sh goodbye
#   bash scripts/render-notify-pcm.sh doorbell
#   bash scripts/render-notify-pcm.sh door-ajar
#   bash scripts/render-notify-pcm.sh door-ajar-named
set -euo pipefail

OUT_DIR="${1:-${HOME}/.config/uamp/audio}"
MODE="${2:-all}"
mkdir -p "$OUT_DIR"

# Campus SuperLink entry sensors (must match Protect names / door-ajar-speech.ts)
DOOR_NAMES=(
  "Front entry door left"
  "Front entry door right"
  "Side entrance"
  "Fellowship hall entrance"
  "Emergency exit 2"
  "Emergency exit 5"
  "Emergency exit 6"
  "Emergency exit 7 L"
  "Emergency exit 7 R"
  "Emergency exit 8"
)

slugify() {
  echo "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//'
}

spoken_door() {
  local n="$1"
  n="${n//7 L/7 left}"
  n="${n//7 R/7 right}"
  echo "$n"
}

render() {
  local name="$1"
  local text="$2"
  local aiff="/tmp/unifi-alarm-manager-pro-${name}.aiff"
  local pcm="${OUT_DIR}/${name}.pcm"
  echo "==> ${name}: ${text}"
  say -o "$aiff" "$text"
  ffmpeg -y -loglevel error -i "$aiff" -ar 8000 -ac 1 -f s16le "$pcm"
  rm -f "$aiff"
  echo "    wrote ${pcm}"
}

render_door_named() {
  local door door_spoken slug
  for door in "${DOOR_NAMES[@]}"; do
    door_spoken="$(spoken_door "$door")"
    slug="$(slugify "$door")"
    render "pa-sip-door-ajar-${slug}" \
      "${door_spoken} has been left open on campus. Please check that door."
    render "pa-sip-door-ajar-${slug}-still" \
      "${door_spoken} is still open on campus. Please close it now."
  done
}

case "$MODE" in
  notify)
    render "pa-sip-test-notify" \
      "Stand by for a speaker test on campus. Press zero to delay the test."
    ;;
  delay)
    render "pa-sip-test-delay" \
      "Okay. Delaying the speaker test for a few minutes."
    ;;
  goodbye)
    render "pa-sip-goodbye" "Goodbye."
    ;;
  doorbell)
    render "pa-sip-doorbell" \
      "Someone is at the front lobby door."
    # Talkback clip for AI speakers (tone stays Start_Bell_Tone / Doorbell_Tone.mp3)
    aiff="/tmp/unifi-alarm-manager-pro-doorbell-lobby.aiff"
    mp3="${OUT_DIR}/Doorbell_Lobby_Voice.mp3"
    echo "==> Doorbell_Lobby_Voice.mp3"
    say -o "$aiff" "Someone is at the front lobby door."
    ffmpeg -y -loglevel error -i "$aiff" -ar 44100 -ac 1 "$mp3"
    rm -f "$aiff"
    echo "    wrote ${mp3}"
    ;;
  door-ajar)
    render "pa-sip-door-ajar" \
      "A door has been left open on campus. Please check the door alert."
    ;;
  door-ajar-named)
    render "pa-sip-door-ajar" \
      "A door has been left open on campus. Please check the door alert."
    render_door_named
    ;;
  all)
    render "pa-sip-test-notify" \
      "Stand by for a speaker test on campus. Press zero to delay the test."
    render "pa-sip-test-delay" \
      "Okay. Delaying the speaker test for a few minutes."
    render "pa-sip-goodbye" "Goodbye."
    render "pa-sip-doorbell" \
      "Someone is at the front lobby door."
    render "pa-sip-door-ajar" \
      "A door has been left open on campus. Please check the door alert."
    render_door_named
    aiff="/tmp/unifi-alarm-manager-pro-doorbell-lobby.aiff"
    mp3="${OUT_DIR}/Doorbell_Lobby_Voice.mp3"
    echo "==> Doorbell_Lobby_Voice.mp3"
    say -o "$aiff" "Someone is at the front lobby door."
    ffmpeg -y -loglevel error -i "$aiff" -ar 44100 -ac 1 "$mp3"
    rm -f "$aiff"
    echo "    wrote ${mp3}"
    ;;
  *)
    echo "Usage: $0 [out-dir] notify|delay|goodbye|doorbell|door-ajar|door-ajar-named|all" >&2
    exit 1
    ;;
esac

echo "Done. Set on the Pi if needed:"
echo "  TEST_NOTIFY_PROMPT=${OUT_DIR}/pa-sip-test-notify.pcm"
echo "  TEST_NOTIFY_DELAY_PROMPT=${OUT_DIR}/pa-sip-test-delay.pcm"
echo "  DOORBELL_VOICE_FILE=${OUT_DIR}/Doorbell_Lobby_Voice.mp3"
echo "  DOOR_AJAR_PROMPT=${OUT_DIR}/pa-sip-door-ajar.pcm"
echo "Named door clips: ${OUT_DIR}/pa-sip-door-ajar-<slug>.pcm"
echo "Sync to Pi: scp ${OUT_DIR}/pa-sip-door-ajar*.pcm USER@alarm-gw:~/.config/uamp/audio/"
