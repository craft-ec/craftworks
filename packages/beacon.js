// BEACON, a service: the network's CLOCK (TOKEN §5b: who holds the votes, and the time they sign) as this page reads it
// — every token chain is stamped by it. A page never moves it: the vote holders sign each step. And the page's WORKER
// for a keeper's sealed answer hashes (`seal`: slow by design, off this page's thread).
//
// SET UP by `beacon-config` (`{ params }`: the clock's params, hex); empty: nothing runs.
//   (await ctx.require("beacon")).status()   // { id, height, slot }   (slot: ms per height)
//   beacon.onHeight(fn)                         // fn(height) each time this page sees it advance (returns: stop)
//   await beacon.sealed(key, id, piece, out)         // a keeper's sealed answer hash, in the page's worker
export async function start(ctx) {
  let cfg = {};
  try {
    cfg = JSON.parse(new TextDecoder().decode(await ctx.require("beacon-config")));
  } catch {}
  if (!cfg.params) return { status: () => ({ off: true }), onHeight: () => () => {}, sealed: async () => { throw new Error("no clock on this site"); } };
  const [node, code, glueJs, sealWasm] = await Promise.all(["node", "clock-wasm", "seal-glue", "seal-wasm"].map(n => ctx.require(n)));
  const { core, glue, bytes } = node;
  const id = glue.CraftworksCore.beacon_id(code, bytes(cfg.params));
  const idBytes = bytes(id);
  const TICK = 5000; // how often this page looks (ms)
  const state = { id, height: null, slot: glue.CraftworksCore.clock_slot(bytes(cfg.params)) };

  // The WORKER: classic (the frame's opaque origin refuses a module worker from a blob), its glue inlined; each request
  // with its id.
  const src = `${new TextDecoder().decode(glueJs)}
let ready = null;
self.onmessage = async e => {
  const { id, wasm, a } = e.data;
  ready ??= wasm_bindgen({ module_or_path: wasm });
  await ready;
  const out = wasm_bindgen.sealed_hash(...a);
  self.postMessage({ id, out }, [out.buffer]);
};`;
  const worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
  const waiting = new Map();
  let ids = 0;
  worker.onmessage = e => {
    waiting.get(e.data.id)?.ok(e.data.out);
    waiting.delete(e.data.id);
  };
  worker.onerror = e => {
    for (const w of waiting.values()) w.no(new Error(e.message || "the page's worker failed"));
    waiting.clear();
  };

  const watchers = new Set();
  async function tick() {
    if (!(await ctx.optional("beacon: node.read", node.read(idBytes, "reading the clock"), () => false))) return;
    const st = core.held_state(id);
    const h = st ? glue.CraftworksCore.beacon_state_height(st) : null;
    if (h == null || h === state.height) return;
    state.height = h;
    watchers.forEach(fn => fn(h));
  }
  (async function loop() {
    for (;;) {
      await tick().catch(e => ctx.log("beacon", { what: e.message ?? String(e) }));
      await new Promise(r => setTimeout(r, TICK));
    }
  })();
  return {
    status: () => ({ ...state }),
    // A keeper's SEALED ANSWER HASH (`craftworks_standing::sealed_hash`), in the worker: 32 bytes.
    sealed: (key, id, piece, out) =>
      new Promise((ok, no) => {
        const n = ++ids;
        waiting.set(n, { ok, no });
        worker.postMessage({ id: n, wasm: sealWasm, a: [key, id, piece, out] });
      }),
    onHeight(fn) {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
  };
}
