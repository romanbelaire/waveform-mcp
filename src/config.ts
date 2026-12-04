import path from "node:path";
import os from "node:os";

export const MAX_PROJECTS = 500;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
export const CHARACTER_LIMIT = 24_000;

export function macroOutputRoot(): string {
  return path.resolve(process.env.WAVEFORM_MACRO_OUTPUT_ROOT ?? path.join(process.cwd(), "generated-macros"));
}

export function checkpointOutputRoot(): string {
  return path.resolve(process.env.WAVEFORM_CHECKPOINT_ROOT ?? path.join(process.cwd(), "checkpoints"));
}

export function renderOutputRoot(): string {
  return path.resolve(process.env.WAVEFORM_RENDER_OUTPUT_ROOT ?? path.join(process.cwd(), "headless-renders"));
}

export function projectRoot(): string {
  return path.resolve(process.env.WAVEFORM_PROJECT_ROOT ?? path.join(os.homedir(), "Documents", "waveform"));
}

export function executableCandidates(): string[] {
  const configured = process.env.WAVEFORM_EXECUTABLE;
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  return [
    ...(configured ? [configured] : []),
    path.join(programFiles, "Tracktion", "Waveform 13", "Waveform 13.exe")
  ];
}

export function headlessWorkerCandidates(): string[] {
  const configured = process.env.WAVEFORM_HEADLESS_WORKER;
  return [
    ...(configured ? [configured] : []),
    path.join(process.cwd(), "native", "build", "waveform-headless_artefacts", "Release", "waveform-headless.exe"),
    path.join(process.cwd(), "native", "build", "Release", "waveform-headless.exe"),
    path.join(process.cwd(), "native", "build", "waveform-headless.exe")
  ];
}

export function engineSourceRoot(): string {
  return path.resolve(process.env.TRACKTION_ENGINE_SOURCE ?? path.join(process.cwd(), "tracktion_engine_source"));
}
