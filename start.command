#!/bin/bash
# Serves Parallax at http://localhost:8000 and opens it in Safari. Close this window (or press Ctrl+C) to stop.
cd "$(dirname "$0")" || exit 1
[ -f dist/index.html ] && cd dist
PORT=8000
echo "Parallax is at http://localhost:$PORT/index.html  (close this window to stop)"
(sleep 1; open -a Safari "http://localhost:$PORT/index.html" 2>/dev/null) &
# /usr/bin/python3 on a Mac without Apple's developer tools is only an installer prompt, so fall back to the built-in Ruby there
if command -v python3 >/dev/null && { [ "$(command -v python3)" != /usr/bin/python3 ] || xcode-select -p >/dev/null 2>&1; }; then
  exec python3 -m http.server "$PORT" --bind 127.0.0.1
else
  exec ruby -run -e httpd . -p "$PORT" -b 127.0.0.1
fi
