import { createHash } from "node:crypto";
import { readSnapshot } from "./project.js";

export interface TrackGainPlan {
  planId: string;
  status: "planned";
  operation: "set_track_gain";
  editPath: string;
  expectedRevision: string;
  target: { id: string | null; name: string };
  requestedGainDb: number;
  safeguards: string[];
  applyStatus: "not-implemented";
}

export async function planTrackGain(editPath: string, selector: { trackId?: string; trackName?: string }, gainDb: number): Promise<TrackGainPlan> {
  if (!selector.trackId && !selector.trackName) throw new Error("Provide track_id or track_name.");
  const snapshot = await readSnapshot(editPath);
  const matches = snapshot.tracks.filter((track) => (selector.trackId ? track.id === selector.trackId : true) && (selector.trackName ? track.name === selector.trackName : true));
  if (matches.length === 0) throw new Error("No saved track matches the supplied selector. Use waveform_get_project_snapshot to inspect available tracks.");
  if (matches.length > 1) throw new Error("The supplied selector matches multiple tracks. Specify both track_id and track_name.");
  const target = matches[0];
  const seed = JSON.stringify({ editPath: snapshot.path, revision: snapshot.revision, id: target.id, name: target.name, gainDb });
  return {
    planId: createHash("sha256").update(seed).digest("hex").slice(0, 24),
    status: "planned",
    operation: "set_track_gain",
    editPath: snapshot.path,
    expectedRevision: snapshot.revision,
    target: { id: target.id, name: target.name },
    requestedGainDb: gainDb,
    safeguards: [
      "The edit revision is pinned; applying a future plan must refuse if the saved file changes.",
      "The target is resolved exactly before any action is attempted.",
      "Apply support is intentionally unavailable until the native control bridge can verify Waveform's live target and create a checkpoint."
    ],
    applyStatus: "not-implemented"
  };
}
