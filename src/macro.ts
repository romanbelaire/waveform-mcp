import { promises as fs } from "node:fs";
import path from "node:path";
import { macroOutputRoot } from "./config.js";

function xmlAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "&#10;");
}

export interface MacroArtifact {
  name: string;
  path: string;
  purpose: string;
  importInstructions: string[];
}

async function writeMacroArtifact(name: string, fileName: string, script: string, purpose: string): Promise<MacroArtifact> {
  const root = macroOutputRoot();
  await fs.mkdir(root, { recursive: true });
  const output = path.join(root, fileName);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n\n<MACRO name="${xmlAttribute(name)}" script="${xmlAttribute(script)}"/>\n`;
  await fs.writeFile(output, xml, { encoding: "utf8", flag: "w" });
  return {
    name,
    path: output,
    purpose,
    importInstructions: [
      "In Waveform, open Settings > Keyboard Shortcuts.",
      "Enable Show Script Editor, then choose Import.",
      `Select ${output}.`,
      "Run the imported macro from Run Script > User Macros, or assign a keyboard shortcut."
    ]
  };
}

export async function createSelectionDiagnosticMacro(): Promise<MacroArtifact> {
  const name = "Waveform MCP - Inspect selected tracks";
  const script = `var tracks = Waveform.getSelectedEditElements ('track');
var names = [];
for (var i = 0; i < tracks.length; ++i)
    names.push (Waveform.getName (tracks[i]));
var message = tracks.length === 0 ? 'No tracks selected' : 'Selected tracks: ' + names.join (', ');
Waveform.log (message);
Waveform.showMessage (message);`;
  return writeMacroArtifact(name, "waveform-mcp-inspect-selected-tracks.tracktionscript", script, "Read-only diagnostic: displays and logs the names of tracks currently selected in Waveform.");
}

export async function createResetMuteSoloMacro(): Promise<MacroArtifact> {
  const name = "Waveform MCP - Reset all mute and solo";
  const script = `var tracks = Waveform.getEditElements ('track');
Waveform.setSolo (tracks, false);
Waveform.setSoloIsolate (tracks, false);
Waveform.setMute (tracks, false);`;
  return writeMacroArtifact(name, "waveform-mcp-reset-mute-solo.tracktionscript", script, "Sets mute, solo, and solo-isolate off for all tracks in the active edit.");
}
