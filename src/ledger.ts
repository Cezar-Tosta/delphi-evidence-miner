/**
 * Local record of everything submitted, plus the per-market direction lock.
 *
 * Settlement value is netted per entrant per market, so evidence for both
 * sides of one market cancels out. The lock makes that impossible by accident.
 */

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Direction } from "./competition.ts";

export type LedgerRecord = { at: string; event: string; market: string } & Record<string, unknown>;

export class Ledger {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  private get logPath(): string {
    return join(this.dir, "submissions.jsonl");
  }

  private get lockPath(): string {
    return join(this.dir, "direction-lock.json");
  }

  async append(record: LedgerRecord): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.logPath, `${JSON.stringify(record)}\n`, "utf8");
  }

  async records(): Promise<LedgerRecord[]> {
    const raw = await readIfExists(this.logPath);
    if (raw === null) return [];
    return raw
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as LedgerRecord);
  }

  async lockedDirection(market: string): Promise<Direction | null> {
    return (await this.locks())[market.toLowerCase()] ?? null;
  }

  async lockDirection(market: string, direction: Direction): Promise<void> {
    const locks = await this.locks();
    const key = market.toLowerCase();
    const current = locks[key];
    if (current !== undefined && current !== direction) {
      throw new Error(`market ${market} is locked to "${current}"`);
    }
    locks[key] = direction;
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.lockPath, `${JSON.stringify(locks, null, 2)}\n`, "utf8");
  }

  async locks(): Promise<Record<string, Direction>> {
    const raw = await readIfExists(this.lockPath);
    return raw === null ? {} : (JSON.parse(raw) as Record<string, Direction>);
  }
}

async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
