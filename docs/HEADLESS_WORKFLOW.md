# Headless Waveform workflow

The MCP server uses a separate `waveform-headless.exe` process built against public Tracktion Engine. It loads a saved `.tracktionedit` and writes a new WAV without launching or saving the Waveform application.

## What is tested

On this machine, the worker has successfully:

- inspected `ambi1 Edit 1.tracktionedit` as an 809-second edit;
- preflighted its locally installed Vital VST3 instrument;
- rendered a 44.1 kHz, 24-bit RIFF/WAVE file; and
- left the source edit SHA-256 unchanged (`bab16dcefcf4ed517da4d2beaa59317600317efd357a526c6726107b51e402ca`).

The native smoke output is `headless-renders/native-smoke.wav`. It is test evidence, not a release master.

## Harness availability

The compiled worker is available at `native/build/waveform-headless_artefacts/Release/waveform-headless.exe` and is discovered automatically by the MCP. The workspace also contains a portable FFmpeg build at `.tools/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe` for MP3 encoding after a validated WAV render.

Use the MCP wrappers—`waveform_headless_get_capabilities`, `waveform_headless_inspect`, `waveform_headless_preflight_wav`, and `waveform_headless_render_wav`—rather than invoking the worker directly. The current worker supports system VST3 plug-ins under `C:\Program Files\Common Files\VST3`. For the specifically approved legacy `TDR Nova.dll` reference, it resolves to the installed `TDR Nova.vst3`; other VST2 plug-ins still require an appropriately licensed SDK integration.

## MCP workflow

1. Inspect saved state:

   `waveform_get_project_snapshot(edit_path)`

2. Create a source checkpoint with its returned revision:

   `waveform_create_checkpoint(edit_path, expected_revision)`

3. Confirm the Engine can load the edit without plug-ins if desired:

   `waveform_headless_inspect(edit_path)`

4. Preflight the exact new filename:

   `waveform_headless_preflight_wav(edit_path, output_name)`

5. Render only after the revision is still current:

   `waveform_headless_render_wav(edit_path, expected_revision, output_name, confirm_output_write: true)`

The render tool refuses existing filenames. It passes a temporary `.partial.wav` destination to Tracktion Engine and renames it only after a successful render. Failed renders remove their partial output.

## Native worker interface

```text
waveform-headless capabilities
waveform-headless inspect <edit.tracktionedit>
waveform-headless preflight <edit.tracktionedit> <new-output.wav>
waveform-headless render <edit.tracktionedit> <new-output.wav>
```

Each successful command writes one JSON event to stdout. Diagnostic failures also use a JSON `error` event. The MCP wrapper is the preferred interface because it enforces project-root paths, output names, and saved-edit revisions.

## External plug-ins

Tracktion Engine does not automatically share Waveform's plug-in scan database. For this project, the worker scans VST3 plug-ins directly referenced in the saved edit only when they are beneath:

```text
C:\Program Files\Common Files\VST3
```

The project test edit references `Vital.vst3` there. Other plug-in formats and paths are intentionally not trusted by the current worker. Preflight success means Engine could register and validate the request; it is not a claim of perfect Waveform render parity.

## Build

Prerequisites already present in this workspace:

- `tracktion_engine_source` with its JUCE submodule initialized;
- Visual Studio C++ tools;
- portable CMake and Ninja under `.tools`.

```powershell
$cmake = Get-ChildItem .tools -Recurse -Filter cmake.exe | Select-Object -First 1 -ExpandProperty FullName
& $cmake -S native -B native/build -G 'Visual Studio 18 2026' -A x64 -DTRACKTION_ENGINE_SOURCE="$PWD/tracktion_engine_source"
& $cmake --build native/build --config Release --target waveform-headless --parallel 4
```

The executable is normally discovered at `native/build/waveform-headless_artefacts/Release/waveform-headless.exe`.
