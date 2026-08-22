import { handleSidekickConnection } from "../../../src/sidekick/connection-handler";
import { handleSidekickEndpointRequest, type SidekickPagesContext } from "./http";

export function onRequest(context: SidekickPagesContext): Promise<Response> {
  return handleSidekickEndpointRequest(context, handleSidekickConnection);
}
