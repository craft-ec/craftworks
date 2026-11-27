// THE STATE BETWEEN THE PHASES (tools/upgrade-gate): the accounts the OLD phase made, read by the NEW phase — OF THIS
// RUN ONLY. 11-27, gate107-1: the old phase failed (A's PIN `u2300a1` was taken on fx — the PIN was the clock's
// HH:MM, and a run two days before at 23:00 had registered it on the same build), wrote nothing, and the new phase read
// the file the run before had left: B's account there lived only in a candidate build the new one's history never
// held, and B's unlock said wrongPin. The state names its run; a state of another run, or none, stops the phase.
import { readFileSync, writeFileSync, rmSync } from "node:fs";

export function clearState(path) {
  rmSync(path, { force: true });
}

export function writeState(path, run, state) {
  writeFileSync(path, JSON.stringify({ ...state, run }));
}

export function readState(path, run) {
  let st;
  try {
    st = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`no state from this run's old phase (${path}: ${e.code ?? e.message}): the old phase did not finish`);
  }
  if (!run || st.run !== run) throw new Error(`the state in ${path} is run ${st.run ?? "unnamed"}'s, not this run's (${run}): the old phase did not finish`);
  return st;
}
