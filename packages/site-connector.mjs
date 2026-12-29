#!/usr/bin/env node
// BUILDER'S CONNECTOR: lets an AI agent on this computer (Claude Code, or any that speaks MCP) read and change the website
// a person has open in Builder, a Craftworks app, while they watch. The person gives it a code Builder shows; with none it
// can do nothing. It speaks only to the person's own Freenet node. It cannot publish: that is the person's.
//
//   Add it once:   claude mcp add builder -- node /path/to/builder-connector.mjs
//
// (Needs Node 22 or later. Another address of the node: BUILDER_NODE=ws://…)
const PARTS = "@PARTS@";
const NODE = process.env.BUILDER_NODE ?? "@NODE@";
const bytes = k => new Uint8Array(Buffer.from(PARTS[k], "base64"));
const load = k => import(`data:text/javascript;base64,${PARTS[k]}`);
const later = ms => new Promise(done => setTimeout(done, ms));
if (typeof WebSocket !== "function") {
  console.error("Builder's connector needs Node 22 or later.");
  process.exit(2);
}

// ── THE LINE to the draft open in Builder, by the code the person gave ──
let parts = null;
const need = () =>
  (parts ??= (async () => {
    const [glue, F, { lineOf }] = await Promise.all([load("core"), load("file"), load("line")]);
    await glue.default({ module_or_path: bytes("wasm") });
    return { glue, F, lineOf };
  })());
let line = null; // { ask, close }
async function connect(code) {
  if (!/^[0-9a-f]{64}$/.test(code ?? "")) throw new Error("That is not a code Builder shows. Ask the person to press “Let an agent help” in Builder and to give you the code.");
  line?.close();
  line = null;
  const { glue, F, lineOf } = await need();
  const hash = b => {
    const h = new glue.FileHasher();
    h.update(b);
    return h.finish();
  };
  const core = new glue.CraftworksCore(new TextDecoder().decode(bytes("build")));
  const socket = new WebSocket(NODE);
  socket.binaryType = "arraybuffer";
  await new Promise((yes, no) => ((socket.onopen = yes), (socket.onerror = () => no(new Error(`No Freenet node answers at ${NODE}. Is Freenet running?`)))));
  const secret = Uint8Array.from(code.match(/../g), x => parseInt(x, 16));
  const l = lineOf({ Core: glue.CraftworksCore, core, F, code: bytes("contract"), secret, me: "agent", hash, send: async (_, frames) => frames.forEach(f => socket.send(f)) });
  const idHex = glue.hex_of(l.id);
  const waits = new Map();
  const follow = () => core.frames_follow(l.id)[1].forEach(f => socket.send(f));
  socket.onmessage = async e => {
    const said = JSON.parse(core.take(new Uint8Array(e.data)));
    if (said.id !== idHex) return;
    if (said.kind === "get-failed") return void later(700).then(follow);
    if (said.kind !== "got" && said.kind !== "changed") return;
    const heard = l.heard(core.held_state(idHex));
    waits.get(heard?.re)?.(heard.a);
    waits.delete(heard?.re);
  };
  follow();
  const run = Math.random().toString(36).slice(2);
  let n = 0;
  const ask = (q, ms = 30000) =>
    new Promise((yes, no) => {
      const id = `${run}-${++n}`;
      waits.set(id, yes);
      l.say({ id, q });
      later(ms).then(() => waits.delete(id) && no(new Error("Builder did not answer. Is the draft still open, and the agent still let in? If the person started again, ask for the new code.")));
    });
  line = { ask, close: () => socket.close() };
  await ask({ do: "hello" });
}

// ── WHAT THE AGENT IS GIVEN ──
const none = { type: "object", properties: {} };
const edit = { type: "object", properties: { old: { type: "string" }, new: { type: "string" } }, required: ["old", "new"] };
const TOOLS = [
  { name: "connect", description: "Connect to the website the person has open in Builder. They press “Let an agent help” there and give you the code. Do this first.", inputSchema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] } },
  { name: "guide", description: "How a Builder site is written. Read it before changing anything.", inputSchema: none },
  { name: "read_site", description: "The whole site as it is now, as text.", inputSchema: none },
  { name: "change_site", description: "Change the open draft: edits (each old text must be there exactly once), or the whole site. If anything is wrong nothing changes, and the answer names each place. Only the person can publish.", inputSchema: { type: "object", properties: { edits: { type: "array", items: edit }, site: { type: "string" } } } },
];
const DO = { guide: "guide", read_site: "read", change_site: "change" };
const said = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
async function tool({ name, arguments: given = {} }) {
  if (name === "connect") return connect(String(given.code ?? "").trim()).then(() => said("Connected. Read the guide next, then the site."));
  if (!Object.hasOwn(DO, name)) throw Object.assign(new Error(`there is no tool ${name}`), { code: -32602 });
  if (!line) return said("Not connected yet. Ask the person for the code Builder shows, then use connect.", true);
  const a = await line.ask({ do: DO[name], edits: given.edits, site: given.site });
  return said(a.guide ?? a.site ?? JSON.stringify(a, null, 1), !!a.wrong);
}
async function handle({ method, params }) {
  if (method === "initialize") return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "craftworks-builder", version: "1.0.0" } };
  if (method === "tools/list") return { tools: TOOLS };
  if (method === "ping") return {};
  if (method === "tools/call") return tool(params).catch(e => said(e.message, true));
  throw Object.assign(new Error("not known here"), { code: -32601 });
}
const out = o => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
let kept = "";
let turn = Promise.resolve(); // (one at a time: a question is answered before the next is put)
process.stdin.on("data", c => {
  kept += c;
  for (let i; (i = kept.indexOf("\n")) >= 0; kept = kept.slice(i + 1)) {
    const text = kept.slice(0, i).trim();
    const r = text ? JSON.parse(text) : {};
    if (r.id == null) continue;
    turn = turn.then(() => handle(r)).then(result => out({ id: r.id, result }), e => out({ id: r.id, error: { code: e.code ?? -32000, message: e.message } }));
  }
});
process.stdin.on("end", () => turn.then(() => process.exit(0)));
