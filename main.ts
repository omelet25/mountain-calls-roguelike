// main.ts — hand-in program for When the Mountain Calls.
// Copies game/ and screenshots/ beside this file into the output directory
// (/output in the grader, MAKEFUN_OUTPUT_DIR locally) and writes
// dossier.json with the vendored buildDossier, byte for byte as the gate
// rebuilds it. Node 22 standard library only, no network, deterministic:
// entries are copied in sorted order and nothing time-based is written.

import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// The gate's caps, exactly as published for this bounty.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).sort();
  for (const name of names) {
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) copyTree(src, dst);
    else copyFileSync(src, dst);
  }
}

function handIn(): void {
  // The output directory itself is never removed or recreated; only the
  // two hand-in subtrees inside it are refreshed.
  mkdirSync(outputDir, { recursive: true });
  for (const part of ['game', 'screenshots']) {
    const src = join(repoRoot, part);
    if (!existsSync(src)) throw new Error(`missing ${part}/ beside main.ts`);
    const dst = join(outputDir, part);
    rmSync(dst, { recursive: true, force: true });
    copyTree(src, dst);
  }
  const dossier = buildDossier(outputDir, CAPS);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`handed in game/ + screenshots/ + dossier.json (${dossier.length} bytes) to ${outputDir}`);
}

try {
  handIn();
} catch (error) {
  console.error(`hand-in failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
