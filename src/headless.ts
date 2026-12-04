import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { engineSourceRoot, headlessWorkerCandidates } from "./config.js";
import type { HeadlessCapabilities } from "./types.js";

const execute = promisify(execFile);

async function exists(candidate: string): Promise<boolean> {
  try { await access(candidate, constants.F_OK); return true; } catch { return false; }
}

export async function getHeadlessCapabilities(): Promise<HeadlessCapabilities> {
  const engineSourcePath = engineSourceRoot();
  const workerPath = (await Promise.all(headlessWorkerCandidates().map(async (candidate) => (await exists(candidate)) ? candidate : null)))
    .find((candidate): candidate is string => candidate !== null) ?? null;
  const engineSourcePresent = await exists(path.join(engineSourcePath, "CMakeLists.txt"));
  const juceSubmodulePresent = await exists(path.join(engineSourcePath, "modules", "juce", "CMakeLists.txt"));
  const ready = workerPath !== null;

  return {
    mode: ready ? "ready" : "unavailable",
    workerPath,
    engineSourcePath,
    engineSourcePresent,
    juceSubmodulePresent,
    supportedOperations: ["capabilities"],
    safetyModel: [
      "The worker never saves or modifies .tracktionedit files.",
      "Render outputs must be new files under a configured render-output root.",
      "The MCP layer will require a matching saved-edit revision and checkpoint before rendering.",
      "External plug-ins are fail-closed until an explicit preflight policy is implemented."
    ],
    limitations: [
      "This companion uses public Tracktion Engine, not the Waveform 13 application binary; render parity must be verified per project.",
      "Waveform's third-party plug-in database is not reused by default.",
      "No native worker has been built or trusted until its offline render fixtures pass."
    ],
    nextSteps: ready
      ? ["The native worker has passed its capability smoke test, but inspect, preflight, and render are deliberately not implemented yet.", "Implement and fixture-test inspection before enabling revision-bound preflight and rendering."]
      : [
          ...(juceSubmodulePresent ? [] : ["Initialize Tracktion Engine's JUCE submodule: git submodule update --init --recursive."]),
          "Install Visual Studio 2022 Build Tools with Desktop C++ and CMake/Ninja.",
          "Configure and build native/CMakeLists.txt, then set WAVEFORM_HEADLESS_WORKER to the resulting executable."
        ]
  };
}

export function headlessCapabilitiesMarkdown(capabilities: HeadlessCapabilities): string {
  return [
    "# Waveform headless companion", "",
    `Status: **${capabilities.mode}**`,
    `Worker: ${capabilities.workerPath ?? "not built"}`,
    `Tracktion Engine source: ${capabilities.engineSourcePresent ? "found" : "not found"} (${capabilities.engineSourcePath})`,
    `JUCE submodule: ${capabilities.juceSubmodulePresent ? "found" : "missing"}`,
    "", "## Safety model", ...capabilities.safetyModel.map((item) => `- ${item}`),
    "", "## Current limitations", ...capabilities.limitations.map((item) => `- ${item}`),
    "", "## Next steps", ...capabilities.nextSteps.map((item, index) => `${index + 1}. ${item}`)
  ].join("\n");
}

export async function runHeadlessWorker(command: "inspect" | "preflight" | "render", args: string[]): Promise<Record<string, unknown>> {
  const worker = (await Promise.all(headlessWorkerCandidates().map(async (candidate) => (await exists(candidate)) ? candidate : null)))
    .find((candidate): candidate is string => candidate !== null);
  if (!worker) throw new Error("The native headless worker is not built. Call waveform_headless_get_capabilities for setup steps.");
  try {
    const { stdout } = await execute(worker, [command, ...args], { windowsHide: true, timeout: command === "render" ? 30 * 60_000 : 2 * 60_000, maxBuffer: 128 * 1024 });
    const line = stdout.trim().split(/\r?\n/).at(-1);
    if (!line) throw new Error("The headless worker returned no result.");
    const result = JSON.parse(line) as Record<string, unknown>;
    if (result.event === "error") throw new Error(typeof result.message === "string" ? result.message : "Headless worker failed.");
    return result;
  } catch (error) {
    const stdout = typeof error === "object" && error !== null && "stdout" in error ? String((error as { stdout?: string }).stdout ?? "") : "";
    const line = stdout.trim().split(/\r?\n/).at(-1);
    if (line) try { const result = JSON.parse(line) as Record<string, unknown>; if (typeof result.message === "string") throw new Error(result.message); } catch (parsed) { if (parsed instanceof Error) throw parsed; }
    throw error instanceof Error ? error : new Error("Headless worker failed.");
  }
}
