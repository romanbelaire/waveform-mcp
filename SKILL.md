---
name: waveform-mcp
description: Safely inspect, preflight, and render saved Tracktion Waveform edits through this local MCP and its Tracktion Engine headless worker. Use for Waveform project analysis or new-file-only WAV renders; do not use to make in-place edit changes.
---

# Waveform MCP

Use this project to work with saved `.tracktionedit` files below `WAVEFORM_PROJECT_ROOT`. It has two distinct paths:

- Saved-file analysis and native Waveform macro generation.
- A headless Tracktion Engine companion for inspecting and rendering a saved edit.

Read [docs/HEADLESS_WORKFLOW.md](docs/HEADLESS_WORKFLOW.md) before requesting a headless render or changing the native worker.

## Required render sequence

1. Call `waveform_get_project_snapshot` and retain its `revision`.
2. Call `waveform_create_checkpoint` with that revision before a render that matters.
3. Call `waveform_headless_preflight_wav` with a new `output_name`.
4. Call `waveform_headless_render_wav` only with the same revision and `confirm_output_write: true`.

Never skip the revision check, use an existing output name, or use arbitrary output paths. The MCP accepts a filename only and writes beneath `WAVEFORM_RENDER_OUTPUT_ROOT`.

## Harness capability note

This workspace has a compiled headless Tracktion Engine worker at `native/build/waveform-headless_artefacts/Release/waveform-headless.exe`, automatically discovered by the MCP. Use the following MCP tools rather than driving the worker directly:

- `waveform_headless_get_capabilities` — worker availability and current limits.
- `waveform_headless_inspect` — Engine-level saved-edit inspection without plug-ins.
- `waveform_headless_preflight_wav` — plug-in registration and non-writing render validation.
- `waveform_headless_render_wav` — revision-bound, explicit-confirmation, new-file-only 44.1 kHz/24-bit WAV render.

FFmpeg is available locally under `.tools/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe` for WAV-to-MP3 encoding. The worker hosts system VST3 plug-ins below `C:\Program Files\Common Files\VST3`. It has one explicit compatibility mapping: the saved legacy `TDR Nova.dll` reference resolves to the already installed `TDR Nova.vst3`. Do not generalize that mapping or bypass other VST2 plug-ins.

## Operational boundaries

- Saved edits are source material: do not modify, save, or overwrite them.
- A headless render is a Tracktion Engine companion render, not guaranteed byte-for-byte Waveform parity.
- The worker registers VST3 plug-ins referenced by an edit only from `C:\Program Files\Common Files\VST3`. Treat any other external plug-in path as a preflight failure; do not weaken that boundary without explicit user approval.
- Do not claim a plug-in is usable merely because its file exists. Preflight and a render result are the evidence.
- The current renderer produces a whole-edit, 44.1 kHz, 24-bit WAV. It does not yet provide stems, custom sample rates, or loudness/mastering transformations.
- The old macro tools create files only. They never import or run macros in Waveform.

## Build and verification

Run `npm run build` after TypeScript changes. Build the native worker with the portable CMake under `.tools` or a system CMake; see the workflow reference. Verify a native change with `waveform-headless capabilities`, `inspect`, and `preflight` before performing a real render.
