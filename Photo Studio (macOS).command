#!/bin/bash
# Photo Studio launcher for macOS - double-click to start.
cd "$(dirname "$0")"
if command -v python3 >/dev/null 2>&1; then
  nohup python3 photo_studio.py >/dev/null 2>&1 &
  echo "Photo Studio is starting in its own window. You can close this Terminal window."
  exit 0
else
  echo "Python 3 is not installed."
  echo "Install it from https://www.python.org/downloads/ and double-click this file again."
  read -n 1 -s -r -p "Press any key to close..."
fi
