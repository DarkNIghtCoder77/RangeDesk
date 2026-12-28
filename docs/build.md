# Building RangeDesk

## Build on Windows

Install [Rust stable](https://rustup.rs/), [Visual Studio C++ Build Tools and the Windows SDK](https://tauri.app/start/prerequisites/), Microsoft Edge WebView2, Node.js 22, pnpm 11 and Python 3.11 or newer. Use a Windows x64 shell in the project root. The checked-in pnpm and Cargo lockfiles pin the dependency graph.

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

Use another shell with the same environment for checks. Close the development app before the desktop smoke tests.

On a Windows x64 build machine, install the pinned FFmpeg binary with `python -m pip install imageio-ffmpeg==0.8.2`. For public video support in a debug build, run `python scripts/stage-video.py` and build the native host with `cargo build -p rangedesk-host`. Windows packaging requires Python 3.11 or newer on the build machine. The installer and portable ZIP include the isolated helper. Packaged users do not need Python on PATH.

```powershell
pnpm test
pnpm build
cargo fmt --all -- --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
cargo build --workspace --features tauri/custom-protocol
.\scripts\smoke.ps1
python scripts/host-smoke.py
python scripts/reference.py
.\scripts\test-registration.ps1
```

`pnpm build` produces web assets and three unpacked extensions. The following builds the x64 NSIS installer, portable bundle, browser ZIPs and SHA256SUMS.txt locally. It does not publish releases.

```powershell
pnpm package
cargo build -p rangedesk-engine --example installed
.\scripts\windows-sandbox.ps1
```

The last command requires Windows Sandbox and its wsb CLI. It creates a disposable offline guest with an isolated input folder and writable result folder, then disposes of that guest. See the [test plan](test-plan.md) for details.

## Source map

| Path | Role |
| --- | --- |
| apps/desktop/src | React UI and typed commands |
| apps/desktop/src-tauri | Native commands, tray, notifications and proposal pipe |
| crates/engine | Rust transfer coordinator, file operations, scheduler, platform support, SQLite migrations and storage |
| crates/protocol | Native framing and validation |
| crates/test-server | Loopback fixture and fault cases |
| apps/extension and apps/native-host | User-initiated extension actions and local Rust bridge |
| scripts and .github/workflows | Local tests, registration, builds and CI definitions |

The desktop display name and title are in apps/desktop/src-tauri/tauri.conf.json. Keep the identifier stable to retain history. Extension labels live in the extension manifests, background and popup. The [concept preview](concept.png) is illustrative. See [architecture](architecture.md), [privacy](privacy.md), [security](../SECURITY.md) and [contributing](../CONTRIBUTING.md).

Project code uses the [MIT license](../LICENSE). The arrow mark is original. Interface icons use lucide-react. Third-party components retain their own licenses. See [UI notices](third-party-notices.txt).
