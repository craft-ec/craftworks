// RECOVERY, a capability: opening the account on a NEW device without typing the recovery words. The words are sealed
// under a PASSPHRASE (Argon2id-stretched: `account::passphrase_seal`) and kept on the account's CARD (row `recovery`: only
// the account writes its card; anyone may fetch the sealed copy, so the passphrase must be long).
// A new device gives the account's id and the passphrase, gets the words' entropy back, and logs in as with the words.
// When the shell brokers passkeys (freenet-core #5764), a passkey's secret seals a second copy the same way.
// New recovery words make the copy useless (it holds the old ones): it is dropped then.
//
//   const recovery = await ctx.require("recovery");
//   await recovery.set(words, passphrase)   // this account's words (checked to be its own), sealed
//   await recovery.has()                    // this account has a passphrase copy
//   await recovery.clear()
//   await recovery.find(text)               // the account an id, a link with one, or a Discover name (`pat#8r4orC`) names:
//                                           // { did, handle, passphrase: it has a copy }, { missing } or { unreadable }
//   await recovery.open(id, passphrase)     // the words' entropy (then `auth.join(entropy, pin)`)
export async function start(ctx) {
  const [auth, space, storage, directory] = await Promise.all(["auth", "space", "storage", "directory"].map(n => ctx.require(n)));
  const { glue, WAIT } = await ctx.require("node");
  const Core = glue.CraftworksCore;
  const TAIL = "card";
  const ROW = "recovery";
  const MIN = 12;
  const hexOf = (await ctx.require("node")).hex;
  const bytes = (await ctx.require("node")).bytes;

  const mine = async () => {
    const me = await space.account.strict();
    if (!me?.shared) throw new Error("log in with your recovery words once on this device first");
    return { me, t: await storage.publicTail(TAIL, me.shared) };
  };

  async function set(words, passphrase) {
    if (String(passphrase ?? "").length < MIN) throw new Error(`a passphrase of at least ${MIN} characters (anyone can try guesses offline)`);
    if (new Set(passphrase).size < 5) throw new Error("that passphrase is too easy to guess");
    const { me, t } = await mine();
    const entropy = Core.entropy_of(words);
    const a = await auth.identity.accountOf(entropy);
    if (a.did !== me.id) throw new Error("those are not this account's recovery words");
    const sealed = Core.recovery_seal(passphrase, me.idBytes, entropy, crypto.getRandomValues(new Uint8Array(16)), crypto.getRandomValues(new Uint8Array(24)));
    await t.put(ROW, hexOf(sealed));
    ctx.log("recovery", { what: "a passphrase copy of the words kept" });
  }

  const has = async () => {
    const { t } = await mine();
    return t.rows().some(r => r.key === ROW && r.value);
  };
  async function clear() {
    const { t } = await mine();
    if (t.rows().some(r => r.key === ROW)) await t.remove(ROW);
  }

  // WHOSE ACCOUNT, before any proof (the login's first step on a new node): only what its card shows everyone. An account
  // IS its key log: none on the network, no account — and that is waited for (`WAIT.answer`), never guessed from silence.
  // (`tell`: each step as it begins, in a person's words.)
  async function find(text, tell = () => {}) {
    let said = String(text ?? "").trim();
    if (/%3a/i.test(said)) said = said.replace(/%3a/gi, ":"); // (a link's address, encoded)
    let did = /did:craftec:[1-9A-HJ-NP-Za-km-z]+/.exec(said)?.[0] ?? null;
    if (!did && said.includes("#")) {
      tell(`Looking for “${said}” among the people who let others find them`);
      const people = await directory.named(said);
      if (people.length !== 1) return { missing: true, name: true };
      did = people[0];
    }
    let b = null;
    try {
      b = did && glue.did_bytes(did);
    } catch (e) {
      ctx.log("recovery", { what: `not an account's id: ${e?.message ?? e}` });
    }
    if (!b) return { unreadable: true };
    tell("Looking for this account on the network");
    if (!(await auth.identity.readKeyLog(b, { ms: WAIT.answer }))) return { missing: true };
    // (Its card not read: the account is there all the same — shown by its id, a passphrase still to be tried.)
    tell("The account is there. Reading its name");
    const t = await ctx.optional("recovery: the card", directory.publicOf.strict(did, TAIL), () => null);
    await t?.answer?.();
    const row = k => t?.rows().find(r => r.key === k)?.value || null;
    return { did, handle: row("handle"), passphrase: !!row(ROW) };
  }

  // A NEW DEVICE: the account by its full id (nothing else is known here), its recovery copy opened.
  async function open(id, passphrase, tell = () => {}) {
    const did = String(id ?? "").trim();
    if (!did.startsWith("did:craftec:")) throw new Error("your account's full id: did:craftec:… (on your Card page)");
    tell("Getting the sealed copy of your recovery words from the network");
    const t = await directory.publicOf.strict(did, TAIL);
    await ctx.background("recovery: t?.reread", t?.reread?.());
    const sealed = t?.rows().find(r => r.key === ROW)?.value;
    if (!sealed) throw new Error("this account has no recovery passphrase set");
    tell("Opening it with your passphrase");
    return Core.recovery_open(passphrase, glue.did_bytes(did), bytes(sealed));
  }

  // New words: the copy holds the old ones — dropped.
  auth.identity.onWordsChanged(() => ctx.background("recovery: clear", clear()));

  return { set, find, has: ctx.total("recovery.has", () => false, has), clear, open };
}
