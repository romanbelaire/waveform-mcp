import type { EditSnapshot, ResponseFormat, WaveformStatus } from "./types.js";

export function render(value: unknown, format: ResponseFormat, markdown: string): string {
  return format === "json" ? JSON.stringify(value, null, 2) : markdown;
}

export function statusMarkdown(status: WaveformStatus): string {
  return `# Waveform status\n\n- Installed: ${status.installed ? "yes" : "no"}\n- Running: ${status.running ? "yes" : "no"}\n- Executable: ${status.executablePath ?? "not found"}\n- Project root: ${status.projectRoot}\n- Control mode: ${status.controlMode}`;
}

export function snapshotMarkdown(snapshot: EditSnapshot): string {
  const lines = ["# Waveform edit snapshot", "", `- File: ${snapshot.path}`, `- App version: ${snapshot.appVersion ?? "unknown"}`, `- Tempo: ${snapshot.tempoBpm ?? "unknown"} BPM`, `- Tracks: ${snapshot.tracks.length}`, "", "## Tracks"];
  for (const track of snapshot.tracks) lines.push(`- ${track.name} (${track.kind}; ${track.clips} clips; ${track.plugins.length} plugins)`);
  if (snapshot.masterPlugins.length) lines.push("", "## Master plugins", ...snapshot.masterPlugins.map((plugin) => `- ${plugin.name ?? plugin.type ?? "unnamed"}${plugin.enabled === false ? " (bypassed)" : ""}`));
  lines.push("", "## Note", ...snapshot.warnings.map((warning) => `- ${warning}`));
  return lines.join("\n");
}
