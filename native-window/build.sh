#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BIN_PATH="$ROOT_DIR/engineering-archive"
ICON_PATH="$ROOT_DIR/app/ea_web/static/icons/app-256.png"

register_launcher() {
  if [[ ! -x "$BIN_PATH" ]]; then
    echo "Error: $BIN_PATH not found. Run ./build.sh first." >&2
    exit 1
  fi

  case "$(uname -s)" in
    Linux*)
      local apps_dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
      local local_desktop="$SCRIPT_DIR/engineering-archive.desktop"
      local link_desktop="$apps_dir/engineering-archive.desktop"
      mkdir -p "$apps_dir"

      # Store the .desktop file inside the project folder and symlink it into applications/.
      # Both TryExec= and the symlink ensure desktop search bars automatically hide the entry
      # if you delete the EngineeringArchive folder.
      cat > "$local_desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Engineering Archive
Comment=Local offline engineering knowledge wall
TryExec=$BIN_PATH
Exec="$BIN_PATH" %F
Icon=$ICON_PATH
Terminal=false
Categories=Utility;Office;Development;
StartupWMClass=engineering-archive
EOF
      chmod 644 "$local_desktop"
      ln -sfn "$local_desktop" "$link_desktop"
      if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$apps_dir" 2>/dev/null || true
      fi
      echo "Registered in app search bar: $link_desktop -> $local_desktop"
      ;;
    Darwin*)
      local apps_dir="$HOME/Applications"
      local local_app="$ROOT_DIR/Engineering Archive.app"
      local link_app="$apps_dir/Engineering Archive.app"
      mkdir -p "$apps_dir" "$local_app/Contents/MacOS"

      cat > "$local_app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Engineering Archive</string>
  <key>CFBundleDisplayName</key><string>Engineering Archive</string>
  <key>CFBundleIdentifier</key><string>local.engineering-archive.window</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict>
</plist>
EOF
      cat > "$local_app/Contents/MacOS/launcher" <<EOF
#!/usr/bin/env bash
exec "$BIN_PATH" "\$@"
EOF
      chmod +x "$local_app/Contents/MacOS/launcher"
      ln -sfn "$local_app" "$link_app"
      echo "Registered in Spotlight/Applications: $link_app -> $local_app"
      ;;
    *)
      echo "Skipping desktop launcher registration on unsupported OS: $(uname -s)"
      ;;
  esac
}

uninstall_launcher() {
  case "$(uname -s)" in
    Linux*)
      local apps_dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
      rm -f "$apps_dir/engineering-archive.desktop" "$SCRIPT_DIR/engineering-archive.desktop"
      if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$apps_dir" 2>/dev/null || true
      fi
      echo "Removed Linux app launcher entry."
      ;;
    Darwin*)
      rm -f "$HOME/Applications/Engineering Archive.app"
      rm -rf "$ROOT_DIR/Engineering Archive.app"
      echo "Removed macOS app launcher bundle."
      ;;
  esac
}

case "${1:-}" in
  --register)
    register_launcher
    exit 0
    ;;
  --uninstall)
    uninstall_launcher
    exit 0
    ;;
  --help|-h)
    echo "Usage: ./build.sh [--register | --uninstall]"
    echo "  (no args)    Build release binary, delete target/, and register in OS search bar"
    echo "  --register   Register the already-built binary in the OS search bar"
    echo "  --uninstall  Remove the OS search bar launcher entry"
    exit 0
    ;;
esac

cd "$SCRIPT_DIR"

if ! command -v cargo >/dev/null 2>&1; then
  echo "Error: cargo not found. Install Rust first: https://rustup.rs" >&2
  exit 1
fi

echo "Building Engineering Archive native window launcher (release)..."
cargo build --release

cp -f target/release/engineering-archive "$BIN_PATH"
chmod +x "$BIN_PATH"

echo "Cleaning target/ build artifacts..."
cargo clean

SIZE="$(du -h "$BIN_PATH" | cut -f1)"
echo "Built: $BIN_PATH (${SIZE})"

register_launcher
