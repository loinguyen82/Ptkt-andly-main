import { handleSidekickChat } from "../../../src/sidekick/chat-handler";
import { handleSidekickEndpointRequest, type SidekickPagesContext } from "./http";

export function onRequest(context: SidekickPagesContext): Promise<Response> {
  return handleSidekickEndpointRequest(context, handleSidekickChat);
}
