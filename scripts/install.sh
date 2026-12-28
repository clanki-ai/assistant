#!/bin/sh
# Installs the desktop app on a Mac: curl -fsSL https://clanki.ai/install.sh | sh
# clanki.ai redirects to this file on `main`, so a change is live once it is merged.
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

# A function, so that a download of this script that breaks off runs nothing.
main() {
  app=/Applications/Clanki.app
  release=https://github.com/clanki-ai/assistant/releases/latest/download

  # Not `uname -m`, which says Intel in a terminal that runs under Rosetta.
  [ "$(sysctl -in hw.optional.arm64)" = 1 ] || fail "Clanki needs a Mac with an Apple chip (M1 or newer)."
  [ ! -e "$app" ] || fail "Clanki is already installed, and keeps itself up to date. Open it from Applications."

  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT

  # The last file that a release gets, minutes after it came out.
  curl -fsSL "$release/latest-mac.yml" -o "$folder/latest.yml" ||
    fail "Could not find the download. If a new version just came out, try again in ten minutes."
  zip=$(awk '$1 == "path:" { print $2 }' "$folder/latest.yml")

  echo "Downloading Clanki..."
  curl -fL --progress-bar "$release/$zip" -o "$folder/clanki.zip"
  ditto -xk "$folder/clanki.zip" "$folder"
  # macOS does not check what curl downloads.
  codesign --verify --deep --strict \
    -R='anchor apple generic and certificate leaf[subject.OU] = "R85JMPW7PW"' "$folder/Clanki.app" ||
    fail "The download is damaged. Try again."
  mv "$folder/Clanki.app" "$app"

  # Fails over SSH while nobody is logged in on the screen.
  if open "$app"; then
    echo "Clanki is installed and open."
  else
    echo "Clanki is installed. Open it from Applications."
  fi
}

main
