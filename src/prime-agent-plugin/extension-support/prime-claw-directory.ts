import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function ensurePrimeClawDirectory(projectRoot: string): void {
  mkdirSync(join(projectRoot, ".prime-claw"), { recursive: true });
}
