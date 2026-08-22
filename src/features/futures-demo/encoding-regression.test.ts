import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sourceFiles = [
  new URL("./demoFuturesEngine.ts", import.meta.url),
  new URL("../../components/FuturesDemoTab.tsx", import.meta.url),
];

const mojibakeMarkers = [
  "Ă¡",
  "Ă¢",
  "Ă´",
  "Ă ",
  "Ă³",
  "Ä‘",
  "áº",
  "á»",
  "Â·",
  "â“ˆ",
  "Æ°",
];

describe("Futures Demo encoding", () => {
  it("does not ship known mojibake markers in engine or UI source", () => {
    for (const file of sourceFiles) {
      const source = readFileSync(file, "utf8");
      for (const marker of mojibakeMarkers) {
        expect(source, `${file.pathname} contains ${marker}`).not.toContain(marker);
      }
    }
  });
});
