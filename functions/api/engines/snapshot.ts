import { handleEngineSnapshotRequest } from "./backend";
import type { DemoPagesContext } from "../demo/backend";

export function onRequest(context: DemoPagesContext): Promise<Response> {
  return handleEngineSnapshotRequest(context);
}
