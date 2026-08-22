import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type ManifestIcon = {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
};

const projectFile = (path: string) => new URL(`../${path}`, import.meta.url);
const manifest = JSON.parse(
  readFileSync(projectFile("public/manifest.json"), "utf8"),
) as { name: string; short_name: string; icons: ManifestIcon[] };

describe("PWA manifest", () => {
  it("declares the shipped application icons with their actual SVG format", () => {
    expect(manifest.name).toContain("SpiderTrade");
    expect(manifest.short_name).toBe("SpiderTrade");
    expect(manifest.icons).toEqual([
      {
        src: "/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
      {
        src: "/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ]);

    for (const icon of manifest.icons) {
      const iconFile = projectFile(`public${icon.src}`);
      expect(existsSync(iconFile)).toBe(true);
      expect(readFileSync(iconFile, "utf8").trimStart()).toMatch(/^<svg/);
    }

    expect(readFileSync(projectFile("index.html"), "utf8")).toContain(
      'rel="apple-touch-icon" href="/icon-192.svg"',
    );
  });

  it("registers offline support outside local development while keeping Vite dev clean", () => {
    const html = readFileSync(projectFile("index.html"), "utf8");
    expect(html).toContain('navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })');
    expect(html).toContain("registration.unregister()");
  });
});
