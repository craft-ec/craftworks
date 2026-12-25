// ONE CONTRIBUTION's RECEIVERS SO FAR (`packages/usage.js` `contributionLines`): exact, never over its days' 90%, the
// payer never in it, the largest first.   node --test tools/contribution-lines.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const { contributionLines: lines } = await import("../packages/usage.js");
const sum = l => l.reduce((n, x) => n + x[1], 0n);
const most = (amount, days, through) => (amount * 90n * BigInt(through)) / (100n * BigInt(days)); // (contribution.rs `Params::most`)
const day = (owned, files = []) => ({ owned: owned.map(([by, s]) => ({ by, s })), files: files.map(([by, b, ...keepers]) => ({ by, b, keepers })) });

test("REWARDS §2's example: by time, and by data among its keepers", () => {
  const l = lines({ amount: 1000n, days: 1 }, [day([["ana", 10800], ["ben", 3600]], [["ana", 9e9, "k1", "k2", "k3"], ["ben", 3e9, "k1"]])], { me: "a" });
  assert.deepEqual(l, [["ana", 450n], ["ben", 150n], ["k1", 150n], ["k2", 75n], ["k3", 75n]]);
});
test("a file nobody keeps goes to its maker; one of the payer's own, or none, by the day's time", () => {
  assert.deepEqual(lines({ amount: 100n, days: 1 }, [day([["ben", 5]], [["ana", 10, "me"]])], { me: "me" }), [["ben", 60n], ["ana", 30n]]);
  assert.deepEqual(lines({ amount: 100n, days: 1 }, [day([["ben", 5]], [["me", 10]])], { me: "me" }), [["ben", 90n]]);
  assert.deepEqual(lines({ amount: 100n, days: 1 }, [day([["ben", 5]])], { me: "me" }), [["ben", 90n]]);
});
test("a day with no use gives nothing, and is not made up later", () => {
  assert.deepEqual(lines({ amount: 300n, days: 3 }, [day([])]), []);
  assert.deepEqual(lines({ amount: 300n, days: 3 }, [day([]), day([["ana", 1]])]), [["ana", 90n]]);
});
test("small days add up before they are rounded, and always down", () => {
  // (A day here is 0.1 of a unit each: rounded a day at a time, nothing. The thirds are cut at 10^-24: 2.99…, so 2.)
  assert.deepEqual(lines({ amount: 10n, days: 30 }, Array(30).fill(day([["ana", 1], ["ben", 1], ["cat", 1]]))), [["ana", 2n], ["ben", 2n], ["cat", 2n]]);
});
test("never over the contract's most, never less for a receiver on a later day", () => {
  let x = 7;
  const r = n => (x = (x * 48271) % 2147483647) % n;
  for (let i = 0; i < 200; i++) {
    const days = 1 + r(40), amount = BigInt(1 + r(1e9)) * BigInt(1 + r(1e9));
    const uses = Array.from({ length: 1 + r(days) }, () => day(Array.from({ length: r(6) }, () => [`c${r(8)}`, (1 + r(9999)) / 10]), Array.from({ length: r(5) }, () => [r(3) ? `c${r(8)}` : "me", 1 + r(1e9), ...Array.from({ length: r(4) }, () => ["me", "k1", "k2", "k3"][r(4)]).filter((k, i, a) => a.indexOf(k) === i)])));
    let was = new Map();
    for (let n = 1; n <= uses.length; n++) {
      const l = lines({ amount, days }, uses.slice(0, n), { me: "me" });
      assert.ok(sum(l) <= most(amount, days, n), `${sum(l)} of ${most(amount, days, n)}`);
      assert.ok(!l.some(x => x[0] === "me" || x[1] <= 0n));
      const now = new Map(l);
      for (const [w, a] of was) assert.ok(now.get(w) >= a);
      was = now;
    }
  }
});
test("the largest are kept, a tie by account", () => {
  const l = lines({ amount: 10n ** 12n, days: 1 }, [day([...Array.from({ length: 5000 }, (_, i) => [`c${String(i).padStart(4, "0")}`, 1]), ["zed", 9]])]);
  assert.equal(l.length, 4095);
  assert.deepEqual([l[0][0], l[1][0], l[4094][0]], ["zed", "c0000", "c4093"]);
});
