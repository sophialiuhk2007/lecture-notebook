#!/bin/bash
# Runs the built app in a simulator (needs a Mac with Xcode): check.sh <App.app> <device name> <folder for pictures>
set -euo pipefail
APP=$1 DEV=$2 OUT=$3 ID=io.github.sophialiuhk2007.lecturenotebook HERE=$(cd "$(dirname "$0")" && pwd); mkdir -p "$OUT"; N=${DEV//[^A-Za-z0-9]/-}
xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl status_bar "$DEV" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 || true
xcrun simctl uninstall "$DEV" $ID 2>/dev/null || true
xcrun simctl install "$DEV" "$APP"
check() { # runs one file in the page and prints what it returns
  SIMCTL_CHILD_NB_CHECK="$(cat "$HERE/$1")" xcrun simctl launch --terminate-running-process "$DEV" $ID >/dev/null
  local f; f="$(xcrun simctl get_app_container "$DEV" $ID data)/Documents/check.txt"; for _ in $(seq 120); do [ -s "$f" ] && break; sleep 1; done
  [ -s "$f" ] || { xcrun simctl io "$DEV" screenshot "$OUT/$N-stuck.png"; echo "$DEV, $1: no note opened"; exit 1; }
  echo "$DEV, $1: $(cat "$f")"; if grep -q FAILED "$f"; then exit 1; fi; grep -q "$2" "$f"; rm "$f"; sleep 2
}
check check-1.js '"app":true'
check check-2.js 'The central limit theorem'
xcrun simctl io "$DEV" screenshot "$OUT/$N.png"
xcrun simctl ui "$DEV" appearance dark; sleep 2; xcrun simctl io "$DEV" screenshot "$OUT/$N-dark.png"; xcrun simctl ui "$DEV" appearance light
