import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Ledger } from "./ledger.ts";

const fresh = async () => new Ledger(await mkdtemp(join(tmpdir(), "ledger-")));

describe("Ledger", () => {
  it("has no lock for an unknown market", async () => {
    expect(await (await fresh()).lockedDirection("0xabc")).toBeNull();
  });

  it("locks a direction per market, case-insensitively", async () => {
    const ledger = await fresh();
    await ledger.lockDirection("0xABC", "yes");
    expect(await ledger.lockedDirection("0xabc")).toBe("yes");
    await expect(ledger.lockDirection("0xabc", "no")).rejects.toThrow(/locked/);
  });

  it("appends records as JSON lines and reads them back", async () => {
    const ledger = await fresh();
    await ledger.append({
      at: "2026-12-08T00:00:00Z",
      event: "submitted",
      market: "0xabc",
      submissionId: "s1",
    });
    await ledger.append({
      at: "2026-12-08T00:01:00Z",
      event: "result",
      market: "0xabc",
      submissionId: "s1",
      verdict: "accepted",
    });
    const raw = await readFile(join(ledger.dir, "submissions.jsonl"), "utf8");
    expect(raw.trim().split("\n")).toHaveLength(2);
    const records = await ledger.records();
    expect(records[1]?.["verdict"]).toBe("accepted");
  });
});
