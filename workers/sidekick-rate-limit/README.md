# Sidekick global rate limiter

This Worker hosts the strongly consistent Durable Object used to protect a server-funded Sidekick provider key. It is intentionally a separate Worker because Cloudflare Pages cannot create or deploy Durable Objects inside a Pages project.

1. Deploy this Worker from this directory with `npx wrangler deploy` after authenticating to the intended Cloudflare account.
2. Add the following Durable Object binding to the **Pages project** configuration, preserving all existing Pages settings. Do not overwrite the project configuration blindly; Cloudflare recommends downloading the current configuration first.

```json
{
  "durable_objects": {
    "bindings": [
      {
        "name": "SIDEKICK_RATE_LIMITER",
        "class_name": "SidekickRateLimit",
        "script_name": "spidertrade-sidekick-rate-limit"
      }
    ]
  }
}
```

3. Redeploy Pages. Once the binding exists, Sidekick fails closed with `SIDEKICK_RATE_LIMIT_UNAVAILABLE` if the limiter cannot be reached; without the binding it keeps the bounded in-isolate fallback for local development.

The Durable Object accepts only `POST /consume` calls reached through its private Durable Object binding. Its policy matches the application default: 12 requests per client per 60 seconds. Pair it with Cloudflare WAF/rate rules if a single global spend cap or bot mitigation is required.
