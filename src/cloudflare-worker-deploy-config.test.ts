import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type PackageJson = {
  scripts?: Record<string, string>;
};

type WranglerConfig = {
  main?: string;
  pages_build_output_dir?: string;
  assets?: {
    directory?: string;
    binding?: string;
    not_found_handling?: string;
    run_worker_first?: string[];
  };
};

function readRootJson<T>(filename: string): T {
  return JSON.parse(
    readFileSync(new URL(`../${filename}`, import.meta.url), "utf8"),
  ) as T;
}

describe("Cloudflare Workers deployment contract", () => {
  it("compiles Pages Functions into the Worker and routes every server path through it", () => {
    const packageJson = readRootJson<PackageJson>("package.json");
    const wrangler = readRootJson<WranglerConfig>("wrangler.jsonc");

    expect(packageJson.scripts?.["build:cloudflare-worker"]).toBe(
      "npx --yes wrangler@4 pages functions build --outdir=./.cloudflare/worker",
    );
    expect(packageJson.scripts?.["verify:cloudflare"]).toContain(
      "npm run build:cloudflare-worker",
    );
    expect(packageJson.scripts?.["deploy:worker"]).toBe(
      "npx --yes wrangler@4 deploy",
    );

    expect(wrangler.pages_build_output_dir).toBeUndefined();
    expect(wrangler.main).toBe("./.cloudflare/worker/index.js");
    expect(wrangler.assets?.directory).toBe("./dist");
    expect(wrangler.assets?.binding).toBe("ASSETS");
    expect(wrangler.assets?.not_found_handling).toBe(
      "single-page-application",
    );
    expect(wrangler.assets?.run_worker_first).toEqual([
      "/api/*",
      "/binance-api/*",
      "/binance-futures-api/*",
    ]);
  });
});
