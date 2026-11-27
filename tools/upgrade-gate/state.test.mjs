// THE UPGRADE GATE's STATE (state.mjs): the new phase reads only what THIS run's old phase wrote (11-27, gate107-1:
// a failed old phase, and the new phase unlocked the run before's accounts — B's said wrongPin).
//   node --test tools/upgrade-gate/state.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearState, writeState, readState } from "./state.mjs";

const dir = mkdtempSync(join(tmpdir(), "upgrade-state-"));

test("the run's own state is read (control)", () => {
  const p = join(dir, "own.json");
  writeState(p, "u261127230000", { pins: { a: "u261127230000a1" } });
  assert.equal(readState(p, "u261127230000").pins.a, "u261127230000a1");
});

test("a state the run before left is refused — the gate107-1 shape", () => {
  const p = join(dir, "stale.json");
  writeState(p, "u261127224500", { pins: { a: "u261127224500a1" } });
  // this run's old phase failed: it cleared the state and wrote none
  assert.throws(() => readState(p, "u261127230000"), /not this run's/);
  clearState(p);
  assert.throws(() => readState(p, "u261127230000"), /did not finish/);
});

test("a state with no run named (an earlier gate's file) is refused", () => {
  const p = join(dir, "unnamed.json");
  writeFileSync(p, JSON.stringify({ pins: { a: "u2245a1" } }));
  assert.throws(() => readState(p, "u261127230000"), /unnamed/);
});

test("run.sh: the run id (the PINs) does not repeat across days, and the old phase's failure stops the gate", () => {
  const sh = readFileSync(new URL("./run.sh", import.meta.url), "utf8");
  const f = sh.match(/^F=u\$\(date \+([^)]*)\)/m)?.[1];
  assert.ok(f, "F is set from the date");
  for (const part of ["%y", "%m", "%d", "%H", "%M", "%S"]) assert.ok(f.includes(part), `F has ${part}: ${f}`);
  assert.match(sh, /UPGRADE_STATE=.*\$OUT/, "the state is the run's (under OUT), not shared in TMPDIR");
  assert.match(sh, /FAILED.*old\.log.*exit 1|old\.log.*FAILED.*exit 1/, "the old phase's FAILED stops the gate");
});
