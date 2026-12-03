#!/usr/bin/env bash
# Run inside the same disposable X display and D-Bus session as Chromium.
set -euo pipefail
: "${DISPLAY:?a disposable X display is required}"
: "${DBUS_SESSION_BUS_ADDRESS:?a private D-Bus session is required}"
gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus \
  --method org.a11y.Bus.GetAddress >/dev/null
gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus \
  --method org.freedesktop.DBus.Properties.Set org.a11y.Status ScreenReaderEnabled '<true>' >/dev/null
gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus \
  --method org.freedesktop.DBus.Properties.Get org.a11y.Status ScreenReaderEnabled
# A real desktop session has an EWMH window manager that activates windows.
if command -v openbox >/dev/null 2>&1; then
  openbox --sm-disable >/dev/null 2>&1 &
  for _ in $(seq 1 25); do
    if xdotool get_num_desktops >/dev/null 2>&1; then
      export QA_X_WINDOW_MANAGER=openbox
      break
    fi
    sleep 0.2
  done
fi
exec "$@"
