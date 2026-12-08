---
title: Platform support
description: What works on macOS and Linux, and what does not work at all.
---

macOS is the primary platform, and everything works there. videre also builds
and runs on Linux, where HEIC and video are decoded differently.

## Per-command support

| | macOS | Linux |
|-|-------|-------|
| `scan`, `dedupe`, `gallery`, `fix-dates`, `prune`, `locations`, `stats`, `mcp`, `config` | yes | yes |
| `embed`, `search` | yes (GPU) | yes (CPU only) |
| `faces` | yes | yes |
| `watch` | yes | yes |
| HEIC decoding | yes (QuickLook) | yes (built in) |
| Video frame extraction | yes (QuickLook) | yes (built in, first keyframe) |
| HEIC and video scanning, hashing, EXIF | yes | yes |

## Linux distributions

The Linux release binaries need glibc 2.39 or newer: Debian 13, Ubuntu 24.04,
Fedora 40 or later, Arch Linux and Omarchy, and other current distributions.
Debian 12 and Ubuntu 22.04 are too old for them. Alpine and other musl-based
distributions are not supported yet.

On an older glibc the binary stops at once with a message such as
``version `GLIBC_2.39' not found``. Building from source does not help there:
the prebuilt ONNX Runtime library that face detection links needs a newer C++
runtime than those distributions ship.

The x86_64 binary also needs a CPU with AVX, which Intel and AMD CPUs have had
since 2011. Without it even `videre --version` stops with "Illegal
instruction"; a virtual machine can hide AVX from its guest.

[Face recognition](/commands/faces/) needs more on x86_64: AVX2, FMA, BMI1, BMI2
and LZCNT (Intel since 2013, AMD since 2015), because the ONNX Runtime library
it runs on is built for them. Without them `videre faces` stops and names what
is missing; everything else works. Atom-class chips and many Celeron and
Pentium models, common in NAS boxes and mini PCs, have no AVX at all, so videre
does not run on them.

The [install script](/start/install/#install-script) checks all of this before
downloading anything: it refuses musl, a glibc older than 2.39, and an x86_64
CPU without AVX, and says which one it found. On a CPU that has AVX but not the
rest, it installs and warns that `videre faces` will not run.

## Intel Macs are not supported

The ONNX Runtime dependency ships no prebuilt binaries for
`x86_64-apple-darwin`, so any build fails with:

```
no prebuilt binaries available for target x86_64-apple-darwin
```

This is not a packaging problem and cannot be worked around by building it
yourself: `cargo install videre` fails identically on an Intel Mac.

## Volumes without no-replace rename

videre creates a library's database in a temporary file and renames it into
place without replacing anything. Some volumes, such as exFAT drives on macOS,
do not support that rename. On those, videre reserves the database name first
and renames the finished build over the reservation. This fallback also handles
`EINVAL` on Linux, which a filesystem can return when it does not support
no-replace rename.

The initialization locks keep other videre processes out while this happens.
A program that ignores them and writes to the reserved file in that moment
could have its data overwritten, which the native rename would have refused.
This only matters while a library is first created.

## HEIC and video on Linux

macOS decodes HEIC images and video frames through QuickLook. Linux has no
QuickLook, so videre decodes them itself, with nothing to install:

- HEIC: the primary image, turned as the file says, as on macOS.
- Video (`.mov`, `.mp4`): the first keyframe of an H.264 or HEVC clip, turned
  by the clip's rotation. Other codecs, such as Dolby Vision or Motion JPEG,
  are skipped after two attempts, as any undecodable file is.
- HDR clips and photos are shown without tone mapping, so they can look flatter
  than on macOS.

Regular JPEG, PNG, GIF, WebP, BMP and TIFF work identically on both platforms.

## Videos in Linux browsers

The gallery plays a clip with the browser's own decoder, so what plays depends
on the browser, not on videre. Measured on Debian and Ubuntu:

| | H.264 | HEVC | Motion JPEG |
|-|-------|------|-------------|
| Chromium, Chrome | plays | sound, no picture | no |
| Firefox | plays | plays | no |

For a clip the browser cannot show, the lightbox keeps the poster frame, says
which format it is, and offers to save the original or open it in your video
player. Motion JPEG clips also get no poster frame on Linux, since videre
cannot decode them there yet.

The map view needs WebGL. In a browser or virtual machine without it, the map
stays empty and the grid of places beside it still works.

## Runtime libraries

Besides glibc 2.39, the Linux binaries need the C++ runtime from GCC 13 or
newer (`libstdc++6`) and the system CA certificates (`ca-certificates`). The
model hub client needs the certificates even when the models are already
downloaded. Desktop installs of the distributions above have both; minimal
container images may not.

## Building on ARM64 Linux

Building from source needs one extra flag. The released binary does not, since
it is already built with it:

```bash
RUSTFLAGS="-C target-feature=+fp16" cargo install videre --locked
```

Without it the build fails with `instruction requires: fullfp16`. Building from
inside a clone of the repository handles this automatically.

x86_64 Linux is unaffected.

:::caution
`cargo check` passes on ARM64 Linux even when `cargo build` fails, because
`check` never runs code generation. A green `check` is not evidence that
`cargo install` works.
:::
