## Install

```bash
brew install aegea-dev/tap/videre
```

Or download an archive below and put `videre` on your `PATH`. No Rust toolchain, nothing to compile.

| platform | archive |
|---|---|
| Apple Silicon Mac | `aarch64-apple-darwin` |
| Linux x86_64 | `x86_64-unknown-linux-gnu` |
| Linux ARM64 | `aarch64-unknown-linux-gnu` |

On Debian 13, Ubuntu 24.04 or newer, the `.deb` below installs it with apt, completions included:

```bash
sudo apt install ./videre_*_amd64.deb   # or _arm64.deb
```

Each has a `.sha256` alongside it. Every archive is downloaded onto a clean machine and actually run before this release is published.

Model weights download on first use, not at install: ~1.5 GB for semantic search (`videre embed`, then `search`, `classify` and the gallery's search), ~180 MB for `videre faces`. `scan`, `dedupe`, `fix-dates`, `prune`, `stats`, `status`, `locations`, `import`, `export`, `mark` and `tag` need no model at all.

Intel Macs are not supported: ONNX Runtime ships no prebuilt binaries for `x86_64-apple-darwin`.

See [CHANGELOG.md](https://github.com/aegea-dev/videre/blob/main/CHANGELOG.md) for what changed.
