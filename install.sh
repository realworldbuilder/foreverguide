#!/bin/bash
# Forever Guide installer for Mac. One line in Terminal:
#
#   curl -fsSL https://realworldbuilder.github.io/foreverguide/install.sh | bash
#
# It puts the addon in the game, asks which AI you use and signs you in, checks the AI answers, and starts a
# small background planner that writes a fresh path each time you log out or /reload. Everything it adds
# lives in ~/ForeverGuide plus one login item; `... | bash -s -- --uninstall` takes it all away again.
#
# Settings for testing (not needed by players): FG_BASE (where the wheel is), FG_WHEEL (a local wheel file),
# FG_WOW (the game folder), FG_HOME (instead of ~/ForeverGuide), FG_NO_AGENT=1 (no login item), FG_LABEL.

set -u

BASE="${FG_BASE:-https://realworldbuilder.github.io/foreverguide}"
WHEEL_NAME="foreverguide-0.2.1-py3-none-any.whl"
FGHOME="${FG_HOME:-$HOME/ForeverGuide}"
BIN="$FGHOME/bin"
LABEL="${FG_LABEL:-com.foreverguide.watch}"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
TTY="${FG_TTY:-/dev/tty}"   # FG_TTY: a file of answers, for testing

B=$'\033[1m'; G=$'\033[32m'; R=$'\033[31m'; Y=$'\033[33m'; D=$'\033[2m'; N=$'\033[0m'
say()  { printf '%s\n' "$*"; }
step() { printf '\n%s==> %s%s\n' "$B" "$*" "$N"; }
ok()   { printf '%s  ✓ %s%s\n' "$G" "$*" "$N"; }
warn() { printf '%s  ! %s%s\n' "$Y" "$*" "$N"; }
die()  { printf '\n%s  ✗ %s%s\n\n' "$R" "$*" "$N"; say "Stuck? Message @wowforeverguide on Instagram with a photo of this window."; exit 1; }
ask()  { printf '%s' "$1" >&2; IFS= read -r REPLY <&3 || die "No answer came, so I stopped. Run the line again."; }
yes_no() { ask "$1 [Y/n] "; case "$REPLY" in [nN]*) return 1;; *) return 0;; esac; }

export FOREVERGUIDE_HOME="$FGHOME"
export UV_TOOL_DIR="$FGHOME/tools" UV_TOOL_BIN_DIR="$BIN" UV_PYTHON_INSTALL_DIR="$FGHOME/python"
export PATH="$BIN:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

# ---------------------------------------------------------------------------------------------- uninstall
if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
  rm -f "$PLIST"
  rm -rf "$FGHOME"
  say "Forever Guide's planner and ~/ForeverGuide are gone. The addon itself stays in the game's AddOns folder;"
  say "delete the ForeverGuide folder there if you want it gone too."
  exit 0
fi

[ "$(uname)" = "Darwin" ] || die "This is the Mac installer. On Windows, use the PowerShell line on the setup page."
exec 3<"$TTY" 2>/dev/null || die "This installer needs to ask you a question, so run it in the Terminal app."

say ""
say "${B}Forever Guide${N} ${D}· free leveling guide for World of Warcraft: Forever · @wowforeverguide${N}"
say "This takes about two minutes. You will answer one question."

# ------------------------------------------------------------------------------------------------- the game
step "Finding World of Warcraft"
WOW=""
pick_flavor() {   # $1 = a WoW root or flavour folder -> echo the flavour folder
  local d="$1"
  [ -d "$d" ] || return 1
  if [ -d "$d/Interface" ] || [ -d "$d/WTF" ] || [ -f "$d/.flavor.info" ]; then echo "$d"; return 0; fi
  for f in _forever_ _classic_beta_ _beta_; do
    [ -d "$d/$f" ] && { echo "$d/$f"; return 0; }
  done
  return 1
}
if [ -n "${FG_WOW:-}" ]; then
  WOW="$(pick_flavor "$FG_WOW")" || WOW="$FG_WOW"
else
  for root in "/Applications/World of Warcraft" "$HOME/Applications/World of Warcraft"; do
    WOW="$(pick_flavor "$root")" && break || WOW=""
  done
  if [ -z "$WOW" ]; then   # anywhere Spotlight knows a _forever_ folder
    while IFS= read -r hit; do
      WOW="$(pick_flavor "$hit")" && break || WOW=""
    done < <(mdfind "kMDItemFSName == '_forever_'" 2>/dev/null | head -5)
  fi
  if [ -z "$WOW" ]; then
    warn "I could not find the game in Applications."
    say  "  A window will open: pick your ${B}World of Warcraft${N} folder (the one with _forever_ inside)."
    ask  "  Press Return to open it. "
    picked="$(osascript -e 'POSIX path of (choose folder with prompt "Pick your World of Warcraft folder")' 2>/dev/null)"
    picked="${picked%/}"
    [ -n "$picked" ] || die "No folder picked. Run the line again when you know where the game is."
    WOW="$(pick_flavor "$picked")" || die "There is no _forever_ folder in $picked. Start WoW: Forever once from Battle.net, then run the line again."
  fi
fi
ok "Game: $WOW"

# ------------------------------------------------------------------------------------------- the companion
step "Getting the Forever Guide app"
mkdir -p "$BIN" || die "Could not make $BIN."
if ! command -v uv >/dev/null 2>&1; then
  say "  ${D}(first a small Python runner called uv, into ~/ForeverGuide only)${N}"
  curl -LsSf https://astral.sh/uv/install.sh \
    | env UV_INSTALL_DIR="$BIN" UV_NO_MODIFY_PATH=1 INSTALLER_NO_MODIFY_PATH=1 sh -s -- -q >/dev/null 2>&1 \
    || die "Could not download uv. Check your internet connection and run the line again."
fi
UV="$(command -v uv)" || die "uv did not install."
WHEEL="${FG_WHEEL:-$BASE/download/$WHEEL_NAME}"
case "$WHEEL" in /*) WHEEL="file://$WHEEL" ;; esac
# [anthropic]: the official Anthropic SDK, for players who bring an Anthropic API key
"$UV" tool install --quiet --force --python 3.12 "foreverguide[anthropic] @ $WHEEL" >/dev/null 2>"$FGHOME/install-error.txt" \
  || { cat "$FGHOME/install-error.txt"; die "Could not install the Forever Guide app."; }
FG="$BIN/fg"
[ -x "$FG" ] || die "The app installed, but $FG is missing."
ok "App installed in ~/ForeverGuide"

# the game folder goes in the settings file, so everything below (and the background planner) finds it
mkdir -p "$FGHOME"
CONF="$FGHOME/config.toml"
write_conf() {   # $1 = provider (may be empty)
  {
    say "# Written by the Forever Guide installer. Run it again to change anything."
    say "[wow]"
    say "dir = '$WOW'"
    if [ -n "$1" ]; then say "[ai]"; say "provider = '$1'"; fi
  } > "$CONF"
}
write_conf ""

step "Putting the addon in the game"
"$FG" install >/dev/null 2>"$FGHOME/install-error.txt" \
  || { cat "$FGHOME/install-error.txt"; die "Could not copy the addon into $WOW/Interface/AddOns."; }
ok "Addon in $WOW/Interface/AddOns/ForeverGuide"

# -------------------------------------------------------------------------------------------- which AI
find_claude() {
  for c in "$(command -v claude 2>/dev/null)" "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" \
           /opt/homebrew/bin/claude /usr/local/bin/claude; do
    [ -n "$c" ] && [ -x "$c" ] && { echo "$c"; return 0; }
  done
  return 1
}

setup_claude() {
  local claude
  claude="$(find_claude)"
  if [ -z "$claude" ]; then
    say "  Forever Guide talks to Claude through Claude Code, Anthropic's own app. It is not on this Mac yet."
    yes_no "  Install Claude Code now (free, from claude.ai)?" || return 1
    curl -fsSL https://claude.ai/install.sh | bash || { warn "Claude Code did not install."; return 1; }
    claude="$(find_claude)" || { warn "Claude Code installed, but I cannot find it."; return 1; }
  fi
  ok "Claude Code: $claude"
  CLAUDE="$claude"
  CLAUDE_DIR="$(dirname "$claude")"
  write_conf claude_cli
}

setup_key() {
  say ""
  say "  Whose key is it?"
  say "    1) Anthropic (Claude)    2) OpenAI    3) Google Gemini    4) OpenRouter"
  ask "  Type a number: "
  case "$REPLY" in
    1) name=anthropic; prov=anthropic_api ;;
    2) name=openai;    prov=openai_api ;;
    3) name=gemini;    prov=gemini_api ;;
    4) name=openrouter; prov=openrouter ;;
    *) warn "Pick 1, 2, 3 or 4."; return 1 ;;
  esac
  "$FG" connect key "$name" <&3 || return 1
  write_conf "$prov"
}

CLAUDE_DIR=""; CLAUDE=""
while :; do
  step "Which AI do you use?"
  say "  ${B}1${N}) Claude      ${D}your Claude Pro or Max plan (through Claude Code)${N}"
  say "  ${B}2${N}) ChatGPT     ${D}your ChatGPT Plus or Pro plan${N}"
  say "  ${B}3${N}) None yet    ${D}a free OpenRouter account with free models${N}"
  say "  ${B}4${N}) An API key  ${D}Anthropic, OpenAI, Gemini or OpenRouter${N}"
  say "  ${B}5${N}) Ollama      ${D}a model running on this Mac${N}"
  ask "  Type a number and press Return: "
  choice="$REPLY"
  case "$choice" in
    1) setup_claude || continue ;;
    2) say "  Sign in with ChatGPT in the browser window that opens."
       "$FG" connect chatgpt <&3 || { warn "ChatGPT sign-in did not finish."; continue; }
       write_conf chatgpt ;;
    3) say "  Make a free account (or sign in) in the browser window that opens, then press Authorize."
       "$FG" connect openrouter <&3 || { warn "OpenRouter sign-in did not finish."; continue; }
       write_conf openrouter ;;
    4) setup_key || continue ;;
    5) command -v ollama >/dev/null 2>&1 || { warn "Ollama is not installed (ollama.com). Pick another."; continue; }
       write_conf ollama ;;
    *) warn "Type 1, 2, 3, 4 or 5."; continue ;;
  esac

  step "Checking the AI answers"
  out="$("$FG" test 2>&1)"; tested=$?
  if [ $tested -ne 0 ] && [ "$choice" = 1 ] && ! "$CLAUDE" auth status >/dev/null 2>&1; then
    say "  Sign in with your Claude account in the browser window that opens."
    "$CLAUDE" auth login <&3 || warn "Claude sign-in did not finish."
    out="$("$FG" test 2>&1)"; tested=$?
  fi
  if [ $tested -eq 0 ]; then
    ok "$(printf '%s\n' "$out" | grep '^answer:' | sed 's/^answer: //' | head -1)"
    break
  fi
  printf '%s\n' "$out" | tail -3 | sed 's/^/    /'
  warn "That AI did not answer."
  yes_no "  Pick a different one?" || die "The AI is not working yet. Run the line again to try once more."
done

# ------------------------------------------------------------------------------------- background planner
if [ -z "${FG_NO_AGENT:-}" ]; then
  step "Starting the planner"
  mkdir -p "$HOME/Library/LaunchAgents"
  AGENT_PATH="$BIN:${CLAUDE_DIR:+$CLAUDE_DIR:}$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$BIN/fg-watch</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$AGENT_PATH</string>
    <key>FOREVERGUIDE_HOME</key><string>$FGHOME</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
  launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST" 2>/dev/null \
    || die "Could not start the planner."
  ok "Running in the background, and again each time you log in to your Mac"
fi

# ------------------------------------------------------------------------------- a first path if we can
if ls "$WOW"/WTF/Account/*/*/*/SavedVariables/ForeverGuide.lua >/dev/null 2>&1; then
  step "Writing your first path (about a minute)"
  if "$FG" plan >"$FGHOME/first-plan.txt" 2>&1; then
    ok "Path ready. In the game, type /reload to see it."
  else
    tail -3 "$FGHOME/first-plan.txt" | sed 's/^/    /'
    warn "No path this time; the planner tries again next time you log out."
  fi
fi

say ""
say "${G}${B}All set.${N}"
say ""
say "  1. Start WoW: Forever. Already in the game? Log out to the character screen and back in."
say "  2. Type ${B}/fg${N} to open the guide."
say "  3. Play. Each time you log out or type /reload, a fresh path is written for you."
say "     Press ${B}New path${N} in the guide any time to ask for one now."
say ""
say "  ${D}Change the AI: run the same line again. Remove it all: add  -s -- --uninstall  after bash.${N}"
say ""
