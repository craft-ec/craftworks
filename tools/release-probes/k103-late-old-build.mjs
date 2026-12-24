// k103 AN EARLIER BUILD THAT ANSWERS LATE (12-24, k91 on freenet 0.2.160): the node ran an ask of the earlier build only
// 44 s later; the page gave up at 30 s, listed neither of its accounts, and the next login retired that build with its
// list never read — the other account was gone from the login for good.
// k91's flow, with every answer of OLD held back LATE_OLD ms, twice: while the login lists the accounts (the list must
// complete by itself), and while X logs in before that list was read (Y must still be listed afterwards).
//   OLD=<built tree> NEW=<built tree> node k103-late-old-build.mjs <fresh>
process.env.LATE_OLD ??= "45000";
await import("./k91-parked.mjs");
