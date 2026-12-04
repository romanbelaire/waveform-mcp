export type ResponseFormat = "json" | "markdown";

export interface WaveformStatus {
  executablePath: string | null;
  installed: boolean;
  running: boolean;
  projectRoot: string;
  controlMode: "inspection-only";
}

export interface HeadlessCapabilities {
  mode: "unavailable" | "ready";
  workerPath: string | null;
  engineSourcePath: string;
  engineSourcePresent: boolean;
  juceSubmodulePresent: boolean;
  supportedOperations: string[];
  safetyModel: string[];
  limitations: string[];
  nextSteps: string[];
}

export interface WaveformPlugin {
  id: string | null;
  type: string | null;
  name: string | null;
  enabled: boolean | null;
}

export interface WaveformTrack {
  id: string | null;
  name: string;
  kind: "track" | "master" | "submix" | "folder" | "unknown";
  clips: number;
  plugins: WaveformPlugin[];
}

export interface EditSnapshot {
  source: "saved-file";
  path: string;
  revision: string;
  appVersion: string | null;
  projectId: string | null;
  modifiedAt: string;
  tempoBpm: number | null;
  tracks: WaveformTrack[];
  masterPlugins: WaveformPlugin[];
  warnings: string[];
}
