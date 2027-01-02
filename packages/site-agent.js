// SITE AGENT, a service: THE LINE BETWEEN A DRAFT OPEN IN BUILDER AND AN AI AGENT ON THE COMMAND LINE. The agent's side is a
// small program (`site-connector`) the person runs beside it; the two meet on the person's own node, in two small records —
// one each way — of the kind a website is published in (`site-file`), each signed and sealed with keys that only the two
// ends can make: from ONE CODE, random and used once, that Builder shows and the person gives to the agent.
//
// WHAT CROSSES is a question and its answer, as plain data. This side only carries them: what may be asked is Builder's to
// say (`builder-agent`: the guide, the site, a change to it). There is no question for the account, a key, another item or
// publishing, here or there. It ends with `letOut`, with the app closed, or when the code is replaced by the next one.
//
//   const line = await ctx.require("site-agent");
//   const code = await line.letIn(q => …)      // each question: { id, q }
//   await line.replyAgent(id, answer)
//   await line.letOut()
//   await line.connector()                    // the agent's side as one file, for the person to keep: { name, blob }
const WORDS = new TextEncoder();
// THE TWO ENDS' LINE, the same code for both (`site-connector` is given it as text): `door` sends frames and tells of a
// record; this knows only the records.
export function lineOf({ Core, core, F, code, secret, me, hash, send }) {
  const key = (who, what) => hash(F.join(WORDS.encode(`builder-agent/${what}/${who}/`), secret));
  const params = who => F.params(Core.public_of(key(who, "sign")));
  const idOf = who => Core.id_bytes(core.frames_put_as(code, params(who), new Uint8Array(16))[0]); // (its address alone)
  const other = me === "page" ? "agent" : "page";
  let seq = 0;
  let last = 0;
  const put = (who, web, n) => {
    const [address, frames] = core.frames_put_as(code, params(who), F.state({ web, params: params(who), seq: n, hash, sign: m => Core.sign_with(key(who, "sign"), m) }));
    return send(address, Array.from(frames));
  };
  return {
    id: idOf(other),
    // THE OTHER SIDE's RECORD MADE, saying nothing: there to be followed from the first moment, never looked for.
    begin: () => put(other, new Uint8Array(16), 1),
    say(body) {
      seq = Math.max(seq + 1, Date.now());
      const web = Core.seal_to(Core.box_public(key(other, "box")), WORDS.encode(JSON.stringify(body)), crypto.getRandomValues(new Uint8Array(32)));
      return put(me, web, seq);
    },
    // WHAT THE OTHER SIDE SAID LAST, once: a record of before, or one that does not open, is nothing said.
    heard(state) {
      if (!state || F.seqOf(state) <= last) return null;
      last = F.seqOf(state);
      const web = F.webOf(state);
      if (web.length < 40) return null;
      try {
        return JSON.parse(new TextDecoder().decode(Core.open_with(key(me, "box"), web)));
      } catch {
        return null;
      }
    },
  };
}
export async function start(ctx) {
  const [node, F] = await Promise.all(["node", "site-file"].map(n => ctx.require(n)));
  const { core, glue, ask, hex } = node;
  const hash = b => {
    const h = new glue.FileHasher();
    h.update(b);
    return h.finish();
  };
  let open = null; // { line, stop }
  // (One question at a time on the way back: a record is replaced by the next.)
  const send = (address, frames) => ask(frames, x => (x.kind === "put" && x.key === address) || x.kind === "refused", "an agent's answer", 60000);
  async function letIn(onQuestion) {
    await letOut();
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const line = lineOf({ Core: glue.CraftworksCore, core, F, code: await ctx.require("site-wasm"), secret, me: "page", hash, send });
    const idHex = hex(line.id);
    const mine = (open = { line, stop: null });
    const told = () => {
      if (open !== mine) return;
      const said = line.heard(core.held_state(idHex));
      // (`false`: the app that asked is closed.)
      if (said && onQuestion(said) === false) ctx.background("site-agent: over", letOut());
    };
    mine.stop = node.onContract(idHex, told);
    // (Made here, then read once and followed: the agent's first word is pushed.)
    ctx.background("site-agent: the agent's side", ctx.optional("site-agent: not read", line.begin().catch(e => ctx.failed("site-agent", e, `its record: ${e?.message ?? e}`)).then(() => node.read(line.id, "an agent's questions", { ms: 60000 })).then(told), () => null));
    return hex(secret);
  }
  const replyAgent = async (id, answer) => (open ? (await open.line.say({ re: id, a: answer }), true) : false);
  async function letOut() {
    open?.stop?.();
    open = null;
    return true;
  }
  // THE AGENT'S SIDE in one file: the program, and what it needs to speak to a node — the core, the web contract, and this
  // same line — as they are in this version.
  async function connector() {
    const b64 = b => btoa(Array.from(b, c => String.fromCharCode(c)).join(""));
    const program = new TextDecoder().decode(await ctx.require("site-connector"));
    const carried = { core: "core-glue", wasm: "core-wasm", file: "site-file", line: "site-agent", contract: "site-wasm", build: "identity-build" };
    const parts = await Promise.all(Object.entries(carried).map(async ([k, name]) => [k, b64((await ctx.packageOf(name)).bytes)]));
    const at = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/contract/command?encodingProtocol=native`;
    const text = program.replace('"@PARTS@"', () => JSON.stringify(Object.fromEntries(parts))).replace('"@NODE@"', () => JSON.stringify(at));
    return new Blob([text], { type: "text/javascript" });
  }
  return { letIn, replyAgent, letOut, connector };
}
