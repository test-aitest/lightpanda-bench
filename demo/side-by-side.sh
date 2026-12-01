#!/bin/sh
# Same page(s), two browsers, side by side in tmux: Lightpanda on the left, headless
# Chrome on the right. Both start at the same moment.
# Inside tmux a new window opens; outside tmux a new session starts and attaches.
#
#   demo/side-by-side.sh               one page built with JavaScript (Apple's docs)
#   demo/side-by-side.sh --pages 8     8 pages at once
#   demo/side-by-side.sh <url>         any page
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$ROOT/tmp"
GO="$ROOT/tmp/demo-go-$$"
# tmux runs each pane's command through a shell, so every piece is quoted: a ' inside
# becomes '\'' and a URL can never end the quote and run something else.
q() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
ARGS=""
for a in "$@"; do ARGS="$ARGS $(q "$a")"; done
LEFT="bun $(q "$ROOT/demo/watch.js") lightpanda --go $(q "$GO") $ARGS; read _"
RIGHT="bun $(q "$ROOT/demo/watch.js") chrome --go $(q "$GO") $ARGS; read _"

if [ -n "${TMUX:-}" ]; then
  W=$(tmux new-window -P -F '#{window_id}' -n browsers -c "$ROOT" "$LEFT")
else
  W=$(tmux new-session -d -P -F '#{window_id}' -s browsers -c "$ROOT" "$LEFT")
fi
tmux split-window -h -t "$W" -c "$ROOT" "$RIGHT"
tmux select-layout -t "$W" even-horizontal

# Both panes wait for this file, so they start together.
bun -e 'await Bun.sleep(1200)'
: > "$GO"

# Make sure the new window is the one on screen: inside some tmux setups it ended up behind
# the window the command was typed in.
[ -n "${TMUX:-}" ] && tmux select-window -t "$W"
[ -n "${TMUX:-}" ] || exec tmux attach -t browsers
