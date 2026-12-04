# Batch mastering runbook

Use this runbook to produce non-destructive WAV and MP3 deliveries from saved, checkpointed Waveform projects. The current implementation is tailored to the local `ambi1`–`ambi4` queue, but its safety rules apply to every delivery batch.

## What the batch does

`scripts/master-batch.ps1` processes projects one at a time. It reads project-specific paths and source hashes from a local JSON manifest, which is intentionally ignored by Git. For each project it:

1. renders a whole-edit 44.1 kHz / 24-bit WAV using `waveform-headless`;
2. measures loudness with FFmpeg;
3. creates a WAV master targeted at −14 LUFS integrated, −1.0 dBTP true peak, and 11 LU loudness range; and
4. encodes a 320 kbps CBR MP3.

It verifies each source SHA-256 after delivery. The batch skips already present outputs; it never overwrites them or saves a `.tracktionedit` file.

## Prerequisites

- A successfully built `native/build/waveform-headless_artefacts/Release/waveform-headless.exe`.
- FFmpeg under `.tools` with the `libmp3lame` encoder.
- A successful headless preflight for every project.
- A recorded source revision/checkpoint for every project in the batch.
- Enough free disk space for uncompressed 24-bit WAV files.

The project-specific plug-in policy remains in force: only registered system VST3 references are supported, with the documented exact `TDR Nova.dll` to `TDR Nova.vst3` compatibility mapping. Read [the headless workflow](HEADLESS_WORKFLOW.md) first.

## Run

From the repository root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\master-batch.ps1 `
  -ManifestPath .\release.mastering-batch.json
```

The script writes normal progress to stdout. Redirect it to a log when running unattended:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\master-batch.ps1 `
  -ManifestPath .\release.mastering-batch.json `
  *> .\masters\mastering-batch.log
```

Do not run two copies at once. The worker and plug-ins are intentionally processed sequentially.

The manifest must have this shape. Keep the project paths and hashes local; never commit this file.

```json
{
  "projects": [
    {
      "name": "release-track",
      "source": "D:\\Waveform\\release-track\\Edit.tracktionedit",
      "sha256": "lowercase-sha256-of-the-saved-edit"
    }
  ]
}
```

## Outputs and verification

- `headless-renders/<name>-mix.wav` is the raw Tracktion Engine render.
- `masters/<name>-master.wav` is the loudness-normalized WAV.
- `masters/<name>-master.mp3` is the 320 kbps MP3 delivery.

After a batch, inspect the log for `Batch completed successfully.` Then verify each MP3 with `ffprobe` and retain the source hashes/checkpoints alongside the release notes. If a render fails, stop the queue, retain its `.partial.wav` for diagnosis, and do not delete a non-empty partial without first inspecting it.

## Limits and rollback

This process does not alter mix faders, automation, plug-in settings, or project files. There is no in-place rollback because source edits are never changed. Delete only disposable, confirmed output files if a delivery needs to be regenerated under a new name.

Loudness normalization protects the requested ceiling but is not a substitute for a creative mix review. Listen to every final MP3 before release, especially where an edit has heavy limiting, side-chain processing, or external plug-ins.
