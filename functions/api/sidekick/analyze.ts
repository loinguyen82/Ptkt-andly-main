import { handleSidekickAnalyze } from "../../../src/sidekick/analyze-handler";
import { handleSidekickEndpointRequest, type SidekickPagesContext } from "./http";

export function onRequest(context: SidekickPagesContext): Promise<Response> {
  return handleSidekickEndpointRequest(context, handleSidekickAnalyze);
}
