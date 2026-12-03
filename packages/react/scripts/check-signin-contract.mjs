#!/usr/bin/env node
// Check that src/auth/signin/contract/signin_contract.json is a byte copy of ajna-cloud-sdk's
// contracts/signin_contract.json at origin/integration-develop (the SDK makes that record from its
// handler source: tests/test_signin_contract.py). Gap G-1 of the 2026-12-03 cloud and kit audit.
//
// The SDK repo is private, so this runs where a checkout exists: the Mac mini's mini-ci recipe
// for ui, the nightly, a reviewer. It never passes without the SDK: no checkout is a failure.
//
//   node scripts/check-signin-contract.mjs [--ref origin/integration-develop] [--write]
//   IBEX_BASE holds the ajna-cloud-sdk checkout (default: the "ajna/platform" folder of $HOME).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const copy = join(
  here,
  "..",
  "src",
  "auth",
  "signin",
  "contract",
  "signin_contract.json",
);
const args = process.argv.slice(2);
const at = args.indexOf("--ref");
const ref = at >= 0 ? args[at + 1] : "origin/integration-develop";
const sdk = join(
  process.env.IBEX_BASE || join(homedir(), "ajna", "platform"),
  "ajna-cloud-sdk",
);

if (!existsSync(join(sdk, ".git"))) {
  console.error(
    `check-signin-contract: no ajna-cloud-sdk checkout at ${sdk} (set IBEX_BASE)`,
  );
  process.exit(2);
}
let source;
try {
  source = execFileSync(
    "git",
    ["-C", sdk, "show", `${ref}:contracts/signin_contract.json`],
    {
      encoding: "utf8",
    },
  );
} catch {
  console.error(
    `check-signin-contract: ${ref} has no contracts/signin_contract.json`,
  );
  process.exit(2);
}
if (args.includes("--write")) {
  writeFileSync(copy, source);
  console.log(`check-signin-contract: copied from ajna-cloud-sdk ${ref}`);
  process.exit(0);
}
if (readFileSync(copy, "utf8") !== source) {
  console.error(
    `check-signin-contract: the copy differs from ajna-cloud-sdk ${ref}: copy it again ` +
      "(--write) and run the contract test",
  );
  process.exit(1);
}
console.log(`check-signin-contract: the copy equals ajna-cloud-sdk ${ref}`);
