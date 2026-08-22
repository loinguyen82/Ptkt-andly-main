import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId, type SidekickModelId } from "./model-catalog";
import { SidekickProviderError, VietApiSidekickProvider } from "./provider";
import {
  guardSidekickProviderRequest,
  sidekickProviderFailure,
  type SidekickEndpointInput,
  type SidekickEndpointResult,
} from "./request-policy";

interface ConnectionRequest {
  model?: SidekickModelId;
}

function isConnectionRequest(value: unknown): value is ConnectionRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).every((key) => key === "model")
    && (item.model === undefined || isSidekickModelId(item.model));
}

export async function handleSidekickConnection(input: SidekickEndpointInput): Promise<SidekickEndpointResult> {
  const guard = guardSidekickProviderRequest(input);
  if ("result" in guard) return guard.result;

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.body);
  } catch {
    return { status: 400, body: { error: "INVALID_JSON" } };
  }
  if (!isConnectionRequest(parsed)) return { status: 400, body: { error: "INVALID_REQUEST" } };

  const model = parsed.model ?? DEFAULT_SIDEKICK_MODEL;
  const verifyModel = async (modelToVerify: SidekickModelId) => {
    const result = await new VietApiSidekickProvider(guard.providerKey, input.providerFetch ?? fetch, modelToVerify).checkConnection(input.signal);
    const acknowledgement = result
      .trim()
      .replace(/[*_`#]/gu, "")
      .replace(/[.!。]+$/u, "")
      .trim()
      .toLocaleUpperCase("en-US");
    if (acknowledgement !== "OK") {
      throw new SidekickProviderError("VietAPI connection check returned an unexpected answer", 502, "INVALID_PROVIDER_RESPONSE");
    }
  };
  try {
    await verifyModel(model);
    if (input.signal?.aborted) return { status: 499, body: { error: "REQUEST_ABORTED" } };
    return { status: 200, body: { ok: true, model } };
  } catch (error) {
    // A few upstream model routes use 401 for a model entitlement failure.
    // Validate against the default route before presenting that as a bad key.
    if (error instanceof SidekickProviderError
      && (error.code === "MODEL_UNAVAILABLE" || error.code === "INVALID_PROVIDER_KEY")
      && model !== DEFAULT_SIDEKICK_MODEL) {
      try {
        await verifyModel(DEFAULT_SIDEKICK_MODEL);
        if (input.signal?.aborted) return { status: 499, body: { error: "REQUEST_ABORTED" } };
        return {
          status: 200,
          body: {
            ok: true,
            model,
            validatedModel: DEFAULT_SIDEKICK_MODEL,
            selectedModelAvailable: false,
          },
        };
      } catch (fallbackError) {
        // The fallback exists only to distinguish an invalid key from a model
        // entitlement/route problem. Preserve the selected model's error unless
        // the fallback proves that the key itself is rejected.
        if (fallbackError instanceof SidekickProviderError && fallbackError.code === "INVALID_PROVIDER_KEY") {
          return sidekickProviderFailure(fallbackError, input.signal);
        }
        return sidekickProviderFailure(error, input.signal);
      }
    }
    return sidekickProviderFailure(error, input.signal);
  }
}
