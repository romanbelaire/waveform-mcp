import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { checkpointOutputRoot } from "./config.js";
import { resolveEditPath } from "./project.js";

export interface EditCheckpoint {
  checkpointId: string;
  sourcePath: string;
  checkpointPath: string;
  revision: string;
  createdAt: string;
}

export async function createCheckpoint(editPath: string, expectedRevision: string): Promise<EditCheckpoint> {
  const sourcePath = await resolveEditPath(editPath);
  const contents = await fs.readFile(sourcePath);
  const revision = createHash("sha256").update(contents).digest("hex");
  if (revision !== expectedRevision) {
    throw new Error("Saved edit has changed since the supplied plan. Request a new snapshot and plan before creating a checkpoint.");
  }
  const createdAt = new Date().toISOString();
  const checkpointId = createHash("sha256").update(`${sourcePath}:${revision}:${createdAt}`).digest("hex").slice(0, 24);
  const root = checkpointOutputRoot();
  await fs.mkdir(root, { recursive: true });
  const sourceName = path.basename(sourcePath, path.extname(sourcePath)).replace(/[^a-z0-9._-]+/gi, "_");
  const checkpointPath = path.join(root, `${sourceName}-${checkpointId}.tracktionedit`);
  await fs.copyFile(sourcePath, checkpointPath, fs.constants.COPYFILE_EXCL);
  return { checkpointId, sourcePath, checkpointPath, revision, createdAt };
}
