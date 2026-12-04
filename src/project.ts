import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { MAX_PROJECTS, projectRoot } from "./config.js";
import type { EditSnapshot, WaveformPlugin, WaveformTrack } from "./types.js";

function attributes(source: string): Record<string, string> {
  return Object.fromEntries([...source.matchAll(/([\w:-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));
}

function plugins(source: string): WaveformPlugin[] {
  return [...source.matchAll(/<PLUGIN\b([^>]*?)(?:\/>|>[\s\S]*?<\/PLUGIN>)/g)].map((match) => {
    const value = attributes(match[1]);
    return { id: value.id ?? null, type: value.type ?? null, name: value.name ?? null, enabled: value.enabled === undefined ? null : value.enabled !== "0" };
  });
}

function tracks(xml: string): WaveformTrack[] {
  const results: WaveformTrack[] = [];
  for (const match of xml.matchAll(/<(TRACK|SUBMIXTRACK|FOLDERTRACK)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const value = attributes(match[2]);
    const tag = match[1];
    results.push({
      id: value.id ?? null,
      name: value.name ?? `Unnamed ${tag.toLowerCase()}`,
      kind: tag === "SUBMIXTRACK" ? "submix" : tag === "FOLDERTRACK" ? "folder" : "track",
      clips: [...match[3].matchAll(/<(?:AUDIOCLIP|MIDICLIP|STEPCLIP)\b/g)].length,
      plugins: plugins(match[3])
    });
  }
  return results;
}

function masterPlugins(xml: string): WaveformPlugin[] {
  const match = xml.match(/<MASTERPLUGINS\b[^>]*>([\s\S]*?)<\/MASTERPLUGINS>/);
  return match ? plugins(match[1]) : [];
}

export function isWithinRoot(candidate: string, root = projectRoot()): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function resolveEditPath(requestedPath: string): Promise<string> {
  const root = projectRoot();
  const resolved = path.resolve(requestedPath);
  if (!isWithinRoot(resolved, root)) throw new Error(`Edit path must be inside the configured project root: ${root}`);
  if (path.extname(resolved).toLowerCase() !== ".tracktionedit") throw new Error("Expected a .tracktionedit file.");
  const stat = await fs.stat(resolved);
  if (!stat.isFile()) throw new Error("The supplied edit path is not a file.");
  return resolved;
}

export async function findEdits(): Promise<string[]> {
  const root = projectRoot();
  const found: string[] = [];
  async function visit(directory: string): Promise<void> {
    if (found.length >= MAX_PROJECTS) return;
    let entries: import("node:fs").Dirent[];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (found.length >= MAX_PROJECTS) return;
      const child = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".tracktionedit")) found.push(child);
    }
  }
  await visit(root);
  return found.sort((a, b) => a.localeCompare(b));
}

export async function readSnapshot(editPath: string): Promise<EditSnapshot> {
  const resolved = await resolveEditPath(editPath);
  const [xml, stat] = await Promise.all([fs.readFile(resolved, "utf8"), fs.stat(resolved)]);
  const editMatch = xml.match(/<EDIT\b([^>]*)>/);
  if (!editMatch) throw new Error("This file does not contain a Waveform EDIT root element.");
  const edit = attributes(editMatch[1]);
  const tempo = xml.match(/<TEMPO\b([^>]*)\/>/)?.[1];
  const tempoValue = tempo ? Number(attributes(tempo).bpm) : Number.NaN;
  const parsedTracks = tracks(xml);
  return {
    source: "saved-file",
    path: resolved,
    revision: createHash("sha256").update(xml).digest("hex"),
    appVersion: edit.appVersion ?? null,
    projectId: edit.projectID ?? null,
    modifiedAt: stat.mtime.toISOString(),
    tempoBpm: Number.isFinite(tempoValue) ? tempoValue : null,
    tracks: parsedTracks,
    masterPlugins: masterPlugins(xml),
    warnings: ["This snapshot reads the saved edit file. It does not include unsaved changes in the running Waveform session."]
  };
}
