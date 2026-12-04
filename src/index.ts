#!/usr/bin/env node
import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DEFAULT_PAGE_SIZE, executableCandidates, MAX_PAGE_SIZE, projectRoot, renderOutputRoot } from "./config.js";
import { render, snapshotMarkdown, statusMarkdown } from "./format.js";
import { createResetMuteSoloMacro, createSelectionDiagnosticMacro } from "./macro.js";
import { planTrackGain } from "./mix-plan.js";
import { createCheckpoint } from "./checkpoint.js";
import { getHeadlessCapabilities, headlessCapabilitiesMarkdown, runHeadlessWorker } from "./headless.js";
import { findEdits, readSnapshot, resolveEditPath } from "./project.js";
import path from "node:path";
import type { ResponseFormat, WaveformStatus } from "./types.js";

const execute = promisify(execFile);
const responseFormat = z.enum(["json", "markdown"]).default("markdown");
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const createsLocalArtifact = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

async function exists(file: string): Promise<boolean> { try { await access(file, constants.F_OK); return true; } catch { return false; } }

async function getStatus(): Promise<WaveformStatus> {
  const executablePath = (await Promise.all(executableCandidates().map(async (file) => (await exists(file)) ? file : null))).find((file): file is string => file !== null) ?? null;
  let running = false;
  if (process.platform === "win32") {
    try { const { stdout } = await execute("tasklist", ["/FI", "IMAGENAME eq Waveform 13.exe", "/FO", "CSV", "/NH"], { windowsHide: true }); running = stdout.includes("Waveform 13.exe"); } catch { /* tasklist unavailable */ }
  }
  return { executablePath, installed: executablePath !== null, running, projectRoot: projectRoot(), controlMode: "inspection-only" };
}

const server = new McpServer({ name: "waveform-mcp-server", version: "0.1.0" });

server.registerTool("waveform_get_status", {
  title: "Get Waveform status",
  description: "Reports whether the local Waveform 13 executable and project root are available. This does not launch or modify Waveform.",
  inputSchema: { response_format: responseFormat }, annotations: readOnly
}, async ({ response_format }) => {
  const status = await getStatus();
  return { content: [{ type: "text", text: render(status, response_format as ResponseFormat, statusMarkdown(status)) }], structuredContent: status as unknown as Record<string, unknown> };
});

server.registerTool("waveform_headless_get_capabilities", {
  title: "Get headless companion capabilities",
  description: "Reports whether the local Tracktion Engine headless worker is built and which safety constraints apply. This is read-only and never launches the worker.",
  inputSchema: { response_format: responseFormat }, annotations: readOnly
}, async ({ response_format }) => {
  const capabilities = await getHeadlessCapabilities();
  return { content: [{ type: "text", text: render(capabilities, response_format as ResponseFormat, headlessCapabilitiesMarkdown(capabilities)) }], structuredContent: capabilities as unknown as Record<string, unknown> };
});

const outputName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,180}\.wav$/i, "Provide a file name ending in .wav, without directories.");
function outputPath(name: string): string { return path.join(renderOutputRoot(), name); }

server.registerTool("waveform_headless_inspect", {
  title: "Inspect a saved edit through Tracktion Engine",
  description: "Loads a saved .tracktionedit with Tracktion Engine in non-plugin examining mode and reports the Engine-visible duration. It does not modify the edit or instantiate plug-ins.",
  inputSchema: { edit_path: z.string().min(1).max(4096), response_format: responseFormat }, annotations: readOnly
}, async ({ edit_path, response_format }) => {
  try {
    const result = await runHeadlessWorker("inspect", [await resolveEditPath(edit_path)]);
    return { content: [{ type: "text", text: render(result, response_format as ResponseFormat, `# Headless edit inspection\n\n${JSON.stringify(result, null, 2)}`) }], structuredContent: result };
  } catch (error) { return { isError: true, content: [{ type: "text", text: `Headless inspection failed: ${error instanceof Error ? error.message : "Unknown error"}` }] }; }
});

server.registerTool("waveform_headless_preflight_wav", {
  title: "Preflight a new headless WAV render",
  description: "Validates a whole-edit 44.1 kHz/24-bit WAV render through Tracktion Engine, including locally referenced VST3 registration. No audio output is written.",
  inputSchema: { edit_path: z.string().min(1).max(4096), output_name: outputName, response_format: responseFormat }, annotations: readOnly
}, async ({ edit_path, output_name, response_format }) => {
  try {
    const destination = outputPath(output_name);
    if (await exists(destination)) throw new Error("Refusing to preflight an existing output file. Choose a new output name.");
    const result = await runHeadlessWorker("preflight", [await resolveEditPath(edit_path), destination]);
    return { content: [{ type: "text", text: render(result, response_format as ResponseFormat, `# Headless WAV preflight\n\n${JSON.stringify(result, null, 2)}`) }], structuredContent: result };
  } catch (error) { return { isError: true, content: [{ type: "text", text: `Headless preflight failed: ${error instanceof Error ? error.message : "Unknown error"}` }] }; }
});

server.registerTool("waveform_headless_render_wav", {
  title: "Render a new headless WAV",
  description: "Renders a whole saved edit to a new 44.1 kHz/24-bit WAV beneath the configured render-output root. It rechecks the supplied saved-edit revision immediately before launching the native worker, never overwrites, and requires explicit confirmation.",
  inputSchema: { edit_path: z.string().min(1).max(4096), expected_revision: z.string().regex(/^[a-f0-9]{64}$/), output_name: outputName, confirm_output_write: z.literal(true), response_format: responseFormat }, annotations: createsLocalArtifact
}, async ({ edit_path, expected_revision, output_name, response_format }) => {
  try {
    const resolved = await resolveEditPath(edit_path);
    const snapshot = await readSnapshot(resolved);
    if (snapshot.revision !== expected_revision) throw new Error("Saved edit changed since the supplied revision. Request a new snapshot and preflight before rendering.");
    const destination = outputPath(output_name);
    if (await exists(destination)) throw new Error("Refusing to overwrite an existing output file. Choose a new output name.");
    const result = await runHeadlessWorker("render", [resolved, destination]);
    return { content: [{ type: "text", text: render(result, response_format as ResponseFormat, `# Headless WAV render\n\n${JSON.stringify(result, null, 2)}`) }], structuredContent: result };
  } catch (error) { return { isError: true, content: [{ type: "text", text: `Headless render failed: ${error instanceof Error ? error.message : "Unknown error"}` }] }; }
});

server.registerTool("waveform_list_projects", {
  title: "List Waveform edits",
  description: "Lists saved .tracktionedit files below the configured Waveform project root. Results are paginated and read-only.",
  inputSchema: { limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE), offset: z.number().int().min(0).default(0), response_format: responseFormat }, annotations: readOnly
}, async ({ limit, offset, response_format }) => {
  const edits = await findEdits(); const projects = edits.slice(offset, offset + limit);
  const result = { project_root: projectRoot(), total: edits.length, count: projects.length, offset, projects, has_more: offset + projects.length < edits.length, next_offset: offset + projects.length < edits.length ? offset + projects.length : null };
  const markdown = ["# Waveform edits", "", `Found ${result.total}; showing ${result.count}.`, "", ...projects.map((edit) => `- ${edit}`)].join("\n");
  return { content: [{ type: "text", text: render(result, response_format as ResponseFormat, markdown) }], structuredContent: result };
});

server.registerTool("waveform_get_project_snapshot", {
  title: "Get saved edit snapshot",
  description: "Parses a saved .tracktionedit file and returns tracks, clips, plugins, tempo, and a content revision. It never reads unsaved live changes or modifies the edit.",
  inputSchema: { edit_path: z.string().min(1).max(4096).describe("Absolute path to a .tracktionedit file under the configured project root."), response_format: responseFormat }, annotations: readOnly
}, async ({ edit_path, response_format }) => {
  try { const snapshot = await readSnapshot(edit_path); return { content: [{ type: "text", text: render(snapshot, response_format as ResponseFormat, snapshotMarkdown(snapshot)) }], structuredContent: snapshot as unknown as Record<string, unknown> }; }
  catch (error) { const message = error instanceof Error ? error.message : "Unknown error"; return { isError: true, content: [{ type: "text", text: `Unable to read Waveform edit: ${message}` }] }; }
});

server.registerTool("waveform_validate_edit_path", {
  title: "Validate Waveform edit path",
  description: "Checks that an edit path exists, has the .tracktionedit extension, and is contained by the configured project root. Use before requesting a project snapshot.",
  inputSchema: { edit_path: z.string().min(1).max(4096), response_format: responseFormat }, annotations: readOnly
}, async ({ edit_path, response_format }) => {
  try { const path = await resolveEditPath(edit_path); const result = { valid: true, path }; return { content: [{ type: "text", text: render(result, response_format as ResponseFormat, `# Valid Waveform edit\n\n${path}`) }], structuredContent: result }; }
  catch (error) { const message = error instanceof Error ? error.message : "Unknown error"; return { isError: true, content: [{ type: "text", text: `Invalid Waveform edit path: ${message}` }] }; }
});

server.registerTool("waveform_create_selection_diagnostic_macro", {
  title: "Create Waveform selection diagnostic macro",
  description: "Creates a native Waveform .tracktionscript macro that only reports the names of currently selected tracks. It does not import, execute, or modify anything in Waveform; import is a separate user-controlled step.",
  inputSchema: { response_format: responseFormat }, annotations: createsLocalArtifact
}, async ({ response_format }) => {
  try {
    const artifact = await createSelectionDiagnosticMacro();
    const markdown = ["# Waveform diagnostic macro", "", `Created: ${artifact.path}`, "", artifact.purpose, "", "## Import", ...artifact.importInstructions.map((step, index) => `${index + 1}. ${step}`)].join("\n");
    return { content: [{ type: "text", text: render(artifact, response_format as ResponseFormat, markdown) }], structuredContent: artifact as unknown as Record<string, unknown> };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return { isError: true, content: [{ type: "text", text: `Unable to create Waveform macro: ${message}` }] };
  }
});

server.registerTool("waveform_create_reset_mute_solo_macro", {
  title: "Create Waveform reset mute/solo macro",
  description: "Creates a native Waveform macro that turns off mute, solo, and solo-isolate on all tracks in the active edit when the user later chooses to run it. This tool only creates the local macro file; it does not import or execute it.",
  inputSchema: { response_format: responseFormat }, annotations: createsLocalArtifact
}, async ({ response_format }) => {
  try {
    const artifact = await createResetMuteSoloMacro();
    const markdown = ["# Waveform reset mute/solo macro", "", `Created: ${artifact.path}`, "", artifact.purpose, "", "## Import", ...artifact.importInstructions.map((step, index) => `${index + 1}. ${step}`)].join("\n");
    return { content: [{ type: "text", text: render(artifact, response_format as ResponseFormat, markdown) }], structuredContent: artifact as unknown as Record<string, unknown> };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return { isError: true, content: [{ type: "text", text: `Unable to create Waveform macro: ${message}` }] };
  }
});

server.registerTool("waveform_plan_track_gain", {
  title: "Plan a Waveform track gain change",
  description: "Builds a revision-bound, non-executing plan to set the gain of exactly one saved track. It does not modify the edit or Waveform. Apply support is deliberately withheld until the live macro/control bridge can verify the active edit and create a checkpoint.",
  inputSchema: {
    edit_path: z.string().min(1).max(4096),
    track_id: z.string().min(1).max(128).optional(),
    track_name: z.string().min(1).max(512).optional(),
    gain_db: z.number().finite().min(-60).max(12).describe("Requested target gain in dB, from -60 to +12."),
    response_format: responseFormat
  }, annotations: readOnly
}, async ({ edit_path, track_id, track_name, gain_db, response_format }) => {
  try {
    const plan = await planTrackGain(edit_path, { trackId: track_id, trackName: track_name }, gain_db);
    const markdown = ["# Waveform mix plan", "", `Plan: ${plan.planId}`, `Track: ${plan.target.name}${plan.target.id ? ` (${plan.target.id})` : ""}`, `Requested gain: ${plan.requestedGainDb} dB`, `Expected revision: ${plan.expectedRevision}`, "", "## Safeguards", ...plan.safeguards.map((safeguard) => `- ${safeguard}`), "", "No changes have been made."].join("\n");
    return { content: [{ type: "text", text: render(plan, response_format as ResponseFormat, markdown) }], structuredContent: plan as unknown as Record<string, unknown> };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return { isError: true, content: [{ type: "text", text: `Unable to create mix plan: ${message}` }] };
  }
});

server.registerTool("waveform_create_checkpoint", {
  title: "Create a revision-verified Waveform checkpoint",
  description: "Copies a saved .tracktionedit file to the local checkpoint directory only if it still matches an expected SHA-256 revision from a snapshot or mix plan. The source project is never modified or overwritten.",
  inputSchema: {
    edit_path: z.string().min(1).max(4096),
    expected_revision: z.string().regex(/^[a-f0-9]{64}$/, "Expected a lowercase 64-character SHA-256 revision."),
    response_format: responseFormat
  }, annotations: createsLocalArtifact
}, async ({ edit_path, expected_revision, response_format }) => {
  try {
    const checkpoint = await createCheckpoint(edit_path, expected_revision);
    const markdown = ["# Waveform checkpoint", "", `Checkpoint: ${checkpoint.checkpointId}`, `Source: ${checkpoint.sourcePath}`, `Copy: ${checkpoint.checkpointPath}`, `Revision: ${checkpoint.revision}`, `Created: ${checkpoint.createdAt}`, "", "The source edit was not changed."].join("\n");
    return { content: [{ type: "text", text: render(checkpoint, response_format as ResponseFormat, markdown) }], structuredContent: checkpoint as unknown as Record<string, unknown> };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return { isError: true, content: [{ type: "text", text: `Unable to create checkpoint: ${message}` }] };
  }
});

async function main(): Promise<void> { const transport = new StdioServerTransport(); await server.connect(transport); console.error("waveform-mcp-server running with guarded saved-edit and headless-render tools"); }
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
