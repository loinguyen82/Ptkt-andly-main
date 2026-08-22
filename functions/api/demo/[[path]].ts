import { handleDemoRequest, type DemoPagesContext } from "./backend";

export function onRequest(context: DemoPagesContext): Promise<Response> {
  return handleDemoRequest(context);
}
