/**
 * Stores the full Aadhaar number (encrypted, lib/aadhaar-vault.ts) for members
 * who only have the sign-in hash and last 4 digits, using the official AINF
 * Google Sheet as the source.
 *
 * A number is stored on a member only when its hash equals the hash already on
 * that member's row, so it is provably the number they sign in with; nothing
 * else on the row is touched. Members whose number is not in the sheet (added
 * by hand) are counted, and the admin enters theirs once in Edit details.
 * Never prints Aadhaar digits.
 *
 * Usage (dry run by default):
 *   npx tsx scripts/backfill-aadhaar-vault.mts --env .env.local
 *   npx tsx scripts/backfill-aadhaar-vault.mts --env <path>/.env.production --apply
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function parseArgs(argv: string[]) {
  let envFile = ".env.local";
  let apply = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--env" && argv[i + 1]) envFile = argv[++i]!;
    else if (argv[i] === "--apply") apply = true;
  }
  return { envFile, apply };
}

function loadEnvFile(envFile: string) {
  const abs = path.resolve(process.cwd(), envFile);
  if (!existsSync(abs)) throw new Error(`Env file not found: ${abs}`);
  for (const rawLine of readFileSync(abs, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).replace(/^export\s+/i, "").trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (key) process.env[key] = val;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  loadEnvFile(opts.envFile);
  if (!process.env.PAN_HASH_SALT) throw new Error("PAN_HASH_SALT is missing: it keys both the Aadhaar hash and the vault.");

  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { neonPoolConfig } = await import("../lib/pg");
  const { hashAadhaar } = await import("../lib/member-auth");
  const { openAadhaar, sealAadhaar } = await import("../lib/aadhaar-vault");
  const { SHEET_TABS, mergeParsedSheetTabs, parseSheetTabCsv, sheetCsvExportUrl } = await import("../lib/sheet-import");

  const dbUrl = process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!dbUrl) throw new Error("DATABASE_URL missing");
  console.log(`Database host: ${new URL(dbUrl).hostname}  mode: ${opts.apply ? "APPLY" : "dry run"}`);

  // Sheet numbers by hash (the hash is how the database already knows each number).
  const parsedTabs = [];
  for (const tab of SHEET_TABS) {
    const response = await fetch(sheetCsvExportUrl(tab.gid), { redirect: "follow" });
    if (!response.ok) throw new Error(`Sheet tab "${tab.name}": HTTP ${response.status}`);
    const csvText = await response.text();
    if (/^\s*<(!DOCTYPE|html)/i.test(csvText)) throw new Error(`Sheet tab "${tab.name}" returned HTML (sharing changed?)`);
    parsedTabs.push({ tabName: tab.name, isMirrorCheck: tab.isMirrorCheck, ...parseSheetTabCsv({ tabName: tab.name, csvText }) });
  }
  const merged = mergeParsedSheetTabs(parsedTabs);
  const digitsByHash = new Map<string, string>();
  for (const rec of merged.records) {
    if (rec.aadhaarDigits) digitsByHash.set(hashAadhaar(rec.aadhaarDigits), rec.aadhaarDigits);
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg(neonPoolConfig(dbUrl, { max: 4 })), log: ["error"] });
  try {
    const users = await prisma.user.findMany({
      where: { aadhaarHash: { not: null } },
      select: { id: true, aadhaarHash: true, aadhaarSealed: true },
    });

    let alreadyStored = 0;
    let notInSheet = 0;
    const toStore: { id: string; sealed: string }[] = [];
    for (const user of users) {
      const opened = openAadhaar(user.aadhaarSealed);
      if (opened && hashAadhaar(opened) === user.aadhaarHash) {
        alreadyStored += 1;
        continue;
      }
      const digits = digitsByHash.get(user.aadhaarHash!);
      if (!digits) {
        notInSheet += 1;
        continue;
      }
      const sealed = sealAadhaar(digits);
      if (!sealed || openAadhaar(sealed) !== digits) throw new Error("Vault self-check failed; nothing written.");
      toStore.push({ id: user.id, sealed });
    }

    console.log({
      sheetRecords: merged.records.length,
      sheetNumbers: digitsByHash.size,
      membersWithAadhaar: users.length,
      alreadyStored,
      toStore: toStore.length,
      notInSheetEnterInEditDetails: notInSheet,
    });

    if (!opts.apply) {
      console.log("Dry run: nothing written. Re-run with --apply to store.");
      return;
    }

    // One row per statement (each is atomic), a few at a time, retried on
    // connection blips; a re-run skips rows already stored.
    let written = 0;
    let cursor = 0;
    const worker = async () => {
      while (cursor < toStore.length) {
        const row = toStore[cursor++]!;
        for (let attempt = 1; ; attempt += 1) {
          try {
            await prisma.user.update({ where: { id: row.id }, data: { aadhaarSealed: row.sealed } });
            written += 1;
            break;
          } catch (error) {
            if (attempt >= 4) throw error;
            await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));

    // Verify every stored number against the sign-in hash.
    const check = await prisma.user.findMany({
      where: { id: { in: toStore.map((row) => row.id) } },
      select: { aadhaarHash: true, aadhaarSealed: true },
    });
    const bad = check.filter((row) => {
      const opened = openAadhaar(row.aadhaarSealed);
      return !opened || hashAadhaar(opened) !== row.aadhaarHash;
    }).length;
    console.log({ written, verified: check.length - bad, failedVerification: bad });
    if (bad) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
