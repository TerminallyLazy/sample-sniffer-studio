# Used by the Mac studio and embedded in the downloaded connector.
umask 077
unset NODE_OPTIONS NODE_PATH OPENAI_API_KEY CODEX_API_KEY CODEX_ACCESS_TOKEN SNIFFER_TOKEN
export SNIFFER_PORT=8787 SNIFFER_SITE=0
tools="$HOME/Library/Application Support/Sample Sniffer/Codex"
export PATH="$tools/node_modules/.bin:/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:$HOME/.local/bin:$HOME/.volta/bin:$PATH"
studio_url='http://127.0.0.1:8787/'
ready='{"companion":28,"codex":true}'
work=''
relay=''
cleanup() {
  if [ -n "$relay" ]; then
    kill "$relay" 2>/dev/null || true
    wait "$relay" 2>/dev/null || true
  fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
}
trap cleanup EXIT
trap 'exit 0' HUP INT TERM

ask() {
  osascript - "$1" "$2" "${3:-Cancel}" <<'DIALOG' >/dev/null
on run argv
  set actionLabel to item 2 of argv
  set cancelLabel to item 3 of argv
  activate
  display dialog (item 1 of argv) with title "Sample Sniffer" buttons {cancelLabel, actionLabel} default button 2 cancel button 1
end run
DIALOG
}
fail() {
  echo "$1" >&2
  exit 1
}
find_node() {
  for candidate in "$(command -v node || true)" \
    /opt/homebrew/opt/node@{24,22}/bin/node /usr/local/opt/node@{24,22}/bin/node \
    "$HOME"/.nvm/versions/node/v*/bin/node "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node \
    /Applications/Codex.app/Contents/Resources/node "$HOME"/Applications/Codex.app/Contents/Resources/node
  do
    if [ -x "$candidate" ] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
      export PATH="$(dirname "$candidate"):$PATH"
      return 0
    fi
  done
  if ask "Codex needs Node.js 22 or later. Install the LTS version for macOS, then reopen this launcher." "Get Node.js" "$1"; then
    open "https://nodejs.org/en/download" || true
  fi
  return 1
}
# Every analysis verifies the account again, using the same installation.
codex_path() {
  node --input-type=module -e 'import {resolveCodex} from "./bridge/codex.mjs"; process.stdout.write(resolveCodex() || "")'
}
check_account() {
  node --input-type=module <<'ACCOUNT'
import {checkCodexAccount} from './bridge/codex.mjs'
try { await checkCodexAccount() }
catch (err) {
  if(err.code==='CODEX_SIGN_IN') process.exitCode=10
  else {console.error(err.message);process.exitCode=1}
}
ACCOUNT
}
# Return 2 on cancellation so the Mac studio can still open for local use.
setup_codex() {
  local cli
  cli=$(codex_path) || return 1
  if [ -z "$cli" ]; then
    if ! command -v npm >/dev/null; then
      echo "Install the Codex app for Mac to connect your account." >&2
      return 1
    fi
    ask "Codex was not found. Download the official @openai/codex package from npm to Sample Sniffer in your Library folder? This will only install it for Sample Sniffer." "Install Codex" "$1" || return 2
    echo "Installing Codex for Sample Sniffer…"
    mkdir -p "$tools" || return 1
    npm install --prefix "$tools" --registry=https://registry.npmjs.org --ignore-scripts --no-fund --no-audit --no-save @openai/codex@latest || return 1
    cli=$(codex_path) || return 1
    [ -n "$cli" ] || return 1
  fi
  echo "Checking your ChatGPT Pro connection…"
  check_account || {
    [ "$?" = 10 ] || return 1
    ask "Connect Codex using your ChatGPT Pro account. Your browser will open for sign-in." "Sign in" "$1" || return 2
    "$cli" -c 'cli_auth_credentials_store="auto"' login || return 1
    check_account || return 1
  }
}
health() {
  curl -q -s --max-time 1 --max-filesize 256 --noproxy '*' "${studio_url}bridge/health" 2>/dev/null || true
}
has_studio() {
  curl -q -fs --max-time 2 --noproxy '*' "$studio_url" 2>/dev/null | grep -q '<title>Sample Sniffer — Studio</title>'
}
# Check before opening sign-in or installation prompts. An older process may
# own an active session. Only the user can choose to stop that launcher.
check_previous_launcher() {
  local status
  status=$(health)
  if [ "$status" = '{"companion":13,"codex":true}' ] ||
    [ "$status" = '{"companion":14,"codex":true}' ] ||
    [ "$status" = '{"companion":15,"codex":true}' ] ||
    [ "$status" = '{"companion":16,"codex":true}' ] ||
    [ "$status" = '{"companion":17,"codex":true}' ] ||
    [ "$status" = '{"companion":18,"codex":true}' ] ||
    [ "$status" = '{"companion":19,"codex":true}' ] ||
    [ "$status" = '{"companion":20,"codex":true}' ] ||
    [ "$status" = '{"companion":21,"codex":true}' ] ||
    [ "$status" = '{"companion":22,"codex":true}' ] ||
    [ "$status" = '{"companion":23,"codex":true}' ] ||
    [ "$status" = '{"companion":24,"codex":true}' ] ||
    [ "$status" = '{"companion":25,"codex":true}' ] ||
    [ "$status" = '{"companion":26,"codex":true}' ] ||
    [ "$status" = '{"companion":27,"codex":true}' ] ||
    { [ "$status" = '{"error":"Not found."}' ] && has_studio; }; then
    ask "An older Sample Sniffer helper is running. Finish any active investigation, close the earlier launcher window, then choose Retry to start v28." "Retry" "Keep running" || exit 0
    status=$(health)
    if [ -n "$status" ] && [ "$status" != "$ready" ]; then
      fail "The earlier launcher is still running. Reopen this file once the other window is closed."
    fi
  fi
}
start_relay() {
  local tool missing=''
  for tool in yt-dlp deno ffmpeg; do
    if ! command -v "$tool" >/dev/null 2>&1; then missing="$missing $tool"; fi
  done
  if [ -n "$missing" ]; then
    echo "For optional YouTube imports, install$missing and reopen this launcher."
    echo "With Homebrew you can run brew install yt-dlp deno ffmpeg."
  fi
  node bridge/server.mjs >/dev/null &
  relay=$!
  for i in {1..35}; do
    kill -0 "$relay" 2>/dev/null || fail "Could not start the connector. Check whether another app is using port 8787."
    if [ "$SNIFFER_SITE" = 1 ]; then
      if [ "$(health)" = "$ready" ]; then return 0; fi
    elif has_studio; then
      return 0
    fi
    sleep 0.15
  done
  fail "The connector didn't respond. Reopen this file to try again."
}
keep_open() {
  echo "Keep this window open. Close it or press Control-C to disconnect."
  wait "$relay"
  relay=''
}
