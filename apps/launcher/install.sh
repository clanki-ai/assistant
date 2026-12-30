#!/bin/sh
# Installs or updates Clanki for the current user:
#   curl -fsSL https://clanki.ai/server.sh | sh
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

# In a function, so that a download of this script that is cut off runs nothing. The launcher runs it
# with `--download`, which leaves the version in use as it is.
main() {
  machine="$(uname -m)"
  # Under Rosetta, `uname` says that an Apple chip is one of Intel.
  if [ "$(sysctl -in hw.optional.arm64 2>/dev/null)" = 1 ]; then
    machine=arm64
  fi
  case "$(uname -s) $machine" in
    "Darwin arm64") platform=darwin-arm64 ;;
    "Linux x86_64") platform=linux-x64 ;;
    "Linux aarch64" | "Linux arm64") platform=linux-arm64 ;;
    *) fail "Clanki runs on a Mac with an Apple chip, and on Linux with an x64 or arm64 processor." ;;
  esac
  [ "$(id -u)" != 0 ] || fail "Run this as the user that Clanki should run as, not as root."

  # Another address is to try a build out.
  address="${CLANKI_DOWNLOAD_URL:-https://github.com/clanki-ai/assistant/releases/latest/download}"
  archive="clanki-server-$platform.tar.gz"
  home="${CLANKI_HOME:-$HOME/.clanki}"
  # The data comes here too, which is private.
  [ -d "$home" ] || mkdir -p -m 700 "$home"
  program="$(cd "$home" && pwd)/server"
  mkdir -p "$program/versions" "$HOME/.local/bin"
  # Next to the versions, so that moving the new one there takes no copy.
  temporary="$(mktemp -d "$program/download-XXXXXX")"
  trap 'rm -rf "$temporary"' EXIT

  # Two thirds of a version is Node, which few releases change. With the one that is here, less is enough.
  node="$program/current/node"
  if [ -x "$node" ]; then
    small="clanki-server-$platform-without-node-$("$node" --version).tar.gz"
    if curl -fsL -o "$temporary/$small.sha256" "$address/$small.sha256"; then
      archive="$small"
    fi
  fi

  echo "Downloading Clanki…"
  # One that stalls would keep the launcher from looking again.
  curl -fsSL --speed-limit 1 --speed-time 60 -o "$temporary/$archive" "$address/$archive" &&
    curl -fsSL -o "$temporary/$archive.sha256" "$address/$archive.sha256" ||
    fail "The download failed. A version that just came out can take ten minutes to get its files."
  (
    cd "$temporary"
    if command -v sha256sum >/dev/null; then
      sha256sum -c "$archive.sha256" >/dev/null
    else
      shasum -a 256 -c "$archive.sha256" >/dev/null
    fi
  ) || fail "The download is damaged. Try again."

  # The archive has one folder, with the version as its name.
  mkdir "$temporary/versions"
  tar -xzf "$temporary/$archive" -C "$temporary/versions"
  version="$(ls "$temporary/versions")"
  # A second name for the same file, which stays until no version has it.
  [ -e "$temporary/versions/$version/node" ] || ln "$node" "$temporary/versions/$version/node"
  # The same version can be running from there.
  [ -e "$program/versions/$version" ] || mv "$temporary/versions/$version" "$program/versions/$version"
  if [ "${1:-}" = --download ]; then
    return
  fi
  ln -sfn "versions/$version" "$program/current"
  ln -sf "$program/current/clanki" "$HOME/.local/bin/clanki"

  echo "Clanki $version is installed. To start it, run:"
  echo
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) echo "  clanki setup" ;;
    *) echo "  ~/.local/bin/clanki setup" ;;
  esac
}

main "$@"
