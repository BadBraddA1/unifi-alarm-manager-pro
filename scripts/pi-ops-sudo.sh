#!/usr/bin/env bash
# Optional: allow passwordless restart of the gateway service for ops scripts.
# Does NOT install SSH keys. Pass your own key via SSH_PUBKEY if desired.
set -euo pipefail

USER_NAME="${SUDO_USER:-$USER}"
USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"

if [[ -n "${SSH_PUBKEY:-}" ]]; then
  mkdir -p "$USER_HOME/.ssh"
  chmod 700 "$USER_HOME/.ssh"
  AUTH="$USER_HOME/.ssh/authorized_keys"
  touch "$AUTH"
  chmod 600 "$AUTH"
  if ! grep -Fq "$SSH_PUBKEY" "$AUTH" 2>/dev/null; then
    echo "$SSH_PUBKEY" >> "$AUTH"
  fi
  chown -R "$USER_NAME:$USER_NAME" "$USER_HOME/.ssh"
  echo "==> SSH_PUBKEY installed"
fi

SUDOERS="/etc/sudoers.d/uamp-agent"
sudo tee "$SUDOERS" >/dev/null <<EOF
# Ops sync/restart (no full root shell)
${USER_NAME} ALL=(ALL) NOPASSWD: /bin/systemctl restart uamp-gateway, /bin/systemctl status uamp-gateway
EOF
sudo chmod 440 "$SUDOERS"

echo "==> NOPASSWD systemctl restart/status uamp-gateway for $USER_NAME"
