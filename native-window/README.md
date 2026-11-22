# Engineering Archive — Lightweight Native Window Launcher (`wry` + `tao`)

A thin (~250 lines) cross-platform Rust launcher that opens **Engineering Archive** in a native OS WebView window instead of a browser tab, while keeping 100% of the app logic in the existing Python codebase (`app/launch.py`).

- **Windows:** Edge WebView2 (pre-installed on Windows 10/11)
- **macOS:** WKWebView (built into macOS)
- **Linux:** WebKitGTK (`libwebkit2gtk-4.1`, works on both Wayland and X11)
- **No Electron**, no Node.js, and no changes required when updating the Python code.

## How it works
1. Locates `app/launch.py` next to the binary (or via `EA_LAUNCH_PY`).
2. Spawns installed Python 3.11+ (`python3` / `python` / `py -3`, or `EA_PYTHON`) with `app/launch.py --no-window` and forwards any CLI args (`--data`, `--port`, dropped file paths).
3. Reads the tokenized local URL (`http://127.0.0.1:<port>/?t=...`) from stdout and opens it in a native `tao` + `wry` window restricted strictly to that localhost origin.
4. Cleanly stops the Python child when the window closes (or closes the window automatically if the backend exits on its own).

## Prerequisites

- **Rust toolchain** (`rustup` / `cargo`)
- **Python 3.11+** installed on the target machine
- **Linux only (build + runtime):** GTK3 and WebKitGTK 4.1 headers
  - Debian / Ubuntu: `sudo apt install libgtk-3-dev libwebkit2gtk-4.1-dev`
  - Fedora: `sudo dnf install gtk3-devel webkit2gtk4.1-devel`
  - Arch: `sudo pacman -S gtk3 webkit2gtk-4.1`

## Build & Run

From `native-window/` (builds the ~850 KB release binary, copies it to the project root beside `app/`, deletes the ~1.5 GB `target/` cache, and registers the app in your OS search bar):

- **Linux / macOS:** `./build.sh`
  - Already built? Run `./build.sh --register` to register the search-bar launcher without rebuilding.
  - On **Linux**, the `.desktop` entry lives inside `native-window/` with `TryExec=` and is symlinked into `~/.local/share/applications/` — if you delete the `EngineeringArchive` folder, desktop search bars automatically hide it.
  - On **macOS**, a minimal `Engineering Archive.app` bundle lives in the project folder and is symlinked into `~/Applications/`, so deleting the folder clears it from Spotlight/Launchpad too.
  - Run `./build.sh --uninstall` to remove the launcher explicitly.
- **Windows:** double-click `build.cmd` (or run `build.cmd` in terminal)
  - Registers a Start Menu shortcut (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Engineering Archive.lnk`).
  - Run `build.cmd --register` to register without rebuilding, or `build.cmd --uninstall` before deleting the folder to remove the Start Menu shortcut.

For development with DevTools enabled:

```bash
cargo run
```

Then launch **Engineering Archive** from your OS search bar, or run `./engineering-archive` (`engineering-archive.exe`) directly from the `EngineeringArchive/` root folder.

## Removing / Deleting the Folder

- **Linux:** Deleting the `EngineeringArchive` folder breaks the `~/.local/share/applications/engineering-archive.desktop` symlink and causes `TryExec=` to fail, so desktop search bars (GNOME, KDE, Rofi, Wofi, Fuzzel, etc.) immediately stop showing the app. *(A harmless invisible dangling symlink remains unless you run `./build.sh --uninstall` first.)*
- **macOS:** Deleting the folder breaks the `~/Applications/Engineering Archive.app` symlink, so Spotlight and Launchpad stop showing the app. Run `./build.sh --uninstall` first if you also want the symlink removed.
- **Windows:** Windows does not automatically delete Start Menu `.lnk` shortcuts when a target folder is deleted. Run `build.cmd --uninstall` before deleting the folder (or right-click the Start Menu entry to remove it).

### Environment overrides
- `EA_PYTHON` — explicit path to the Python 3.11+ executable
- `EA_LAUNCH_PY` — explicit path to `app/launch.py`
