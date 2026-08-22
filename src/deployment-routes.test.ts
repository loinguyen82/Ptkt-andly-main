import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("deployment route configuration", () => {
  it("does not redirect Netlify routes to missing functions", () => {
    const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));
    const config = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
    const functionNames = [...config.matchAll(/to\s*=\s*"\/\.netlify\/functions\/([^/"]+)/gu)]
      .map((match) => match[1]);

    expect(functionNames.length).toBeGreaterThan(0);
    for (const functionName of functionNames) {
      expect(
        existsSync(`${repositoryRoot}/netlify/functions/${functionName}.ts`),
        `Missing Netlify function: ${functionName}`,
      ).toBe(true);
    }
  });

  it("keeps the public API routes mapped to their intended functions", () => {
    const config = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
    const routePairs = [...config.matchAll(
      /\[\[redirects\]\]\s+from\s*=\s*"([^"]+)"\s+to\s*=\s*"([^"]+)"/gu,
    )].map((match) => [match[1], match[2]]);

    expect(routePairs).toEqual([
      ["/binance-futures-api/*", "/.netlify/functions/binance-futures-api/:splat"],
      ["/binance-api/*", "/.netlify/functions/binance-api/:splat"],
      ["/api/sidekick/analyze", "/.netlify/functions/sidekick-analyze"],
      ["/api/market-news", "/.netlify/functions/market-news"],
      ["/*", "/index.html"],
    ]);
  });
});
