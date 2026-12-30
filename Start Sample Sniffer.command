#!/bin/bash
set -eu
cd "$(dirname "$0")"
source ./bridge/preflight.sh
echo "Sample Sniffer · Mac studio"
check_previous_launcher
if ! find_node "Open offline"; then
  echo "Opening the offline studio without Codex."
  if [ -f dist/index.html ]; then open "$PWD/dist/index.html"; else open "$PWD/index.html"; fi
  exit 0
fi
codex_ready=0
if setup_codex "Use local tools"; then
  codex_ready=1
else
  echo "Opening the studio with local tools. Reopen this launcher to connect Codex."
fi
status=$(health)
if [ "$status" = "$ready" ] && has_studio; then
  echo "The Mac studio and ChatGPT Site already share the first connector. Keep its window open."
  open "$studio_url"
  exit 0
fi
if [ -n "$status" ]; then
  ask "Port 8787 is in use. If the smaller Sample Sniffer connector is running, close its window. Choose Retry to start the full studio on the same port." "Retry" || exit 0
  [ -z "$(health)" ] || fail "Port 8787 is still in use. Close the previous launcher and reopen this file."
fi
if [ "$codex_ready" = 1 ] && ask "Allow the Sample Sniffer Site to start Codex investigations on this Mac while the studio is open? The two studios share one connection. Their crates stay separate." "Connect both" "Mac only"; then
  export SNIFFER_SITE=1
  echo "The Mac studio and sample-sniffer-studio.terminallylazy.chatgpt.site can use this Codex connection, one investigation at a time."
else
  echo "Mac studio only. The ChatGPT Site cannot use this connection."
fi
start_relay
open "$studio_url"
keep_open
