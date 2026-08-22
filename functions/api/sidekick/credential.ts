import type { DemoPagesContext } from "../demo/backend";
import { handleSidekickCredentialRequest } from "./credential-backend";

export function onRequest(context: DemoPagesContext): Promise<Response> {
  return handleSidekickCredentialRequest(context);
}
