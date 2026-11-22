#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::ffi::OsString;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;

use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    window::{Icon, WindowBuilder},
};
use wry::WebViewBuilder;

#[derive(Debug)]
enum UserEvent {
    BackendExited,
}

struct Backend {
    child: Arc<Mutex<Option<Child>>>,
    stopping: Arc<AtomicBool>,
}

impl Backend {
    fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                if matches!(child.try_wait(), Ok(None) | Err(_)) {
                    let _ = child.kill();
                }
                let _ = child.wait();
            }
        }
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.stop();
    }
}

struct StartedBackend {
    url: String,
    origin: String,
    backend: Backend,
}

fn find_launch_py() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("EA_LAUNCH_PY") {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Some(p);
        }
    }

    let mut candidates = Vec::new();
    if let Ok(exe) = env::current_exe() {
        let mut dir = exe.parent();
        for _ in 0..5 {
            if let Some(d) = dir {
                candidates.push(d.join("app").join("launch.py"));
                candidates.push(d.join("launch.py"));
                dir = d.parent();
            }
        }
    }
    if let Ok(cwd) = env::current_dir() {
        candidates.push(cwd.join("app").join("launch.py"));
        candidates.push(cwd.join("launch.py"));
    }

    candidates.into_iter().find(|p| p.is_file())
}

fn python_candidates() -> Vec<(String, Vec<&'static str>)> {
    let mut out = Vec::new();
    if let Ok(custom) = env::var("EA_PYTHON") {
        if !custom.trim().is_empty() {
            out.push((custom, Vec::new()));
        }
    }
    #[cfg(windows)]
    {
        out.push(("python".to_string(), Vec::new()));
        out.push(("py".to_string(), vec!["-3"]));
    }
    #[cfg(not(windows))]
    {
        out.push(("python3".to_string(), Vec::new()));
        out.push(("python".to_string(), Vec::new()));
    }
    out
}

fn spawn_python(
    launch_py: &Path,
    extra_args: &[OsString],
    proxy: EventLoopProxy<UserEvent>,
) -> Result<StartedBackend, String> {
    let mut last_err = String::new();
    let mut spawned: Option<Child> = None;

    for (program, prefix_args) in python_candidates() {
        let mut cmd = Command::new(&program);
        cmd.args(&prefix_args)
            .arg(launch_py)
            .arg("--no-window")
            .args(extra_args)
            .env("PYTHONUTF8", "1")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        match cmd.spawn() {
            Ok(child) => {
                spawned = Some(child);
                break;
            }
            Err(e) => {
                last_err = format!("{program}: {e}");
            }
        }
    }

    let mut child = spawned.ok_or_else(|| {
        format!(
            "Could not start Python 3.11+ ({last_err}).\n\
             Install Python 3.11+ or set EA_PYTHON to your python executable."
        )
    })?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture Python stdout.".to_string())?;

    let mut reader = BufReader::new(stdout);
    let mut log_lines = Vec::new();
    let mut url: Option<String> = None;

    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) => break, // EOF before URL was printed
            Ok(_) => {
                let trimmed = line.trim();
                if trimmed.starts_with("http://127.0.0.1:") {
                    url = Some(trimmed.to_string());
                    break;
                }
                if !trimmed.is_empty() {
                    eprintln!("{trimmed}");
                    log_lines.push(trimmed.to_string());
                }
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Error reading Python output: {e}"));
            }
        }
    }

    let url = match url {
        Some(u) => u,
        None => {
            let status = child
                .wait()
                .map(|s| s.to_string())
                .unwrap_or_else(|_| "unknown exit status".to_string());
            let details = if log_lines.is_empty() {
                status
            } else {
                format!("{}\n({status})", log_lines.join("\n"))
            };
            return Err(format!(
                "Engineering Archive backend exited before starting:\n{details}"
            ));
        }
    };

    // Extract "http://127.0.0.1:<port>" so navigation stays strictly on our local server.
    let origin = url
        .split("/?")
        .next()
        .unwrap_or(&url)
        .trim_end_matches('/')
        .to_string();

    let child_arc = Arc::new(Mutex::new(Some(child)));
    let stopping = Arc::new(AtomicBool::new(false));
    let watch_stopping = Arc::clone(&stopping);

    // Keep draining stdout so the child never blocks on a full pipe buffer; when stdout hits EOF
    // (the backend exited on its own, e.g., after staging an update), close the native window.
    thread::spawn(move || {
        let mut buf = String::new();
        loop {
            buf.clear();
            match reader.read_line(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let trimmed = buf.trim();
                    if !trimmed.is_empty() {
                        eprintln!("{trimmed}");
                    }
                }
            }
        }
        if !watch_stopping.load(Ordering::SeqCst) {
            let _ = proxy.send_event(UserEvent::BackendExited);
        }
    });

    Ok(StartedBackend {
        url,
        origin,
        backend: Backend {
            child: child_arc,
            stopping,
        },
    })
}

fn load_icon(launch_py: &Path) -> Option<Icon> {
    let icon_path = launch_py
        .parent()?
        .join("ea_web")
        .join("static")
        .join("icons")
        .join("app-256.png");
    let file = File::open(icon_path).ok()?;
    let mut decoder = png::Decoder::new(file);
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..info.buffer_size()];

    let rgba = match info.color_type {
        png::ColorType::Rgba => bytes.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.chunks_exact(3) {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for &g in bytes {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.chunks_exact(2) {
                out.extend_from_slice(&[chunk[0], chunk[0], chunk[0], chunk[1]]);
            }
            out
        }
        png::ColorType::Indexed => return None,
    };

    Icon::from_rgba(rgba, info.width, info.height).ok()
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn error_html(message: &str) -> String {
    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Engineering Archive</title>
<style>
  body {{ margin: 0; font-family: system-ui, sans-serif; background: #14161a; color: #ecede8;
         display: grid; place-items: center; min-height: 100vh; padding: 32px; box-sizing: border-box; }}
  .box {{ max-width: 640px; width: 100%; border: 1px solid #30363c; border-left: 4px solid #ff6a1f;
          background: #1a1e22; padding: 24px 28px; }}
  h1 {{ margin: 0 0 12px; font-size: 20px; }}
  pre {{ margin: 0; white-space: pre-wrap; word-break: break-word; font-family: monospace;
         font-size: 13px; line-height: 1.5; color: #d0d4da; }}
</style>
</head>
<body>
  <div class="box">
    <h1>Engineering Archive could not start</h1>
    <pre>{}</pre>
  </div>
</body>
</html>"#,
        escape_html(message)
    )
}

fn main() {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let launch_py = find_launch_py();
    let icon = launch_py.as_deref().and_then(load_icon);
    let extra_args: Vec<OsString> = env::args_os().skip(1).collect();

    let started = match launch_py {
        Some(ref path) => spawn_python(path, &extra_args, proxy),
        None => Err(
            "Could not find app/launch.py next to this executable.\n\
             Place this binary in the EngineeringArchive folder (beside app/) or set EA_LAUNCH_PY."
                .to_string(),
        ),
    };

    let mut win_builder = WindowBuilder::new()
        .with_title("Engineering Archive")
        .with_inner_size(LogicalSize::new(1440.0, 900.0))
        .with_min_inner_size(LogicalSize::new(760.0, 520.0));
    if let Some(ic) = icon {
        win_builder = win_builder.with_window_icon(Some(ic));
    }
    let window = win_builder
        .build(&event_loop)
        .expect("failed to create native application window");

    let mut backend_opt: Option<Backend> = None;

    let mut wv_builder = WebViewBuilder::new()
        .with_clipboard(true)
        .with_devtools(cfg!(debug_assertions));

    match started {
        Ok(s) => {
            let allowed_origin = s.origin.clone();
            wv_builder = wv_builder
                .with_url(&s.url)
                .with_navigation_handler(move |target| {
                    target == allowed_origin
                        || target.starts_with(&format!("{allowed_origin}/"))
                        || target.starts_with(&format!("{allowed_origin}?"))
                        || target == "about:blank"
                        || target.starts_with("blob:")
                        || target.starts_with("data:")
                });
            backend_opt = Some(s.backend);
        }
        Err(msg) => {
            eprintln!("{msg}");
            wv_builder = wv_builder.with_html(error_html(&msg));
        }
    }

    #[cfg(any(target_os = "windows", target_os = "macos"))]
    let webview = wv_builder
        .build(&window)
        .expect("failed to initialize system WebView");

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;

        let vbox = window
            .default_vbox()
            .expect("tao window missing default GTK container");
        wv_builder
            .build_gtk(vbox)
            .expect("failed to initialize WebKitGTK WebView")
    };

    let mut webview_opt = Some(webview);
    let mut window_opt = Some(window);

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            }
            | Event::UserEvent(UserEvent::BackendExited) => {
                // Drop WebView before Window (closes SSE stream), then stop Python cleanly.
                webview_opt.take();
                window_opt.take();
                if let Some(b) = backend_opt.take() {
                    b.stop();
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::LoopDestroyed => {
                webview_opt.take();
                window_opt.take();
                if let Some(b) = backend_opt.take() {
                    b.stop();
                }
            }
            _ => {}
        }
    });
}
