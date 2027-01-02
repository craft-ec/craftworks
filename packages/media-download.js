// MEDIA DOWNLOAD, a component: a video's or a song's DOWNLOAD button (onlyabrak, 2027-01-02: "the stream quality cannot be
// downloaded?"). It opens the list of what is there to keep: each quality with its size (an MP4 of its own, with its sound), and
// the original where it was kept. Anyone who can play it may: the pieces come to their device either way.
//   const d = await (await ctx.require("media-download")).of(item);   // null: nothing of it is a file to keep
//   row.append(d.button); under.append(d.panel);
// READ A FEW BLOCKS AT A TIME into Blobs, which the browser puts on disk: a film of some GB is never in memory whole. Saved by
// itself where it came soon after the press; later the browser wants another one ("Save it").
const BLOCK = 4 * 1024 * 1024;
const AT_ONCE = 3;
const TRIES = 3;

export async function start(ctx) {
  const [theme, kinds, files, player] = await Promise.all(["theme", "kinds", "files", "video-player"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const CSS = `@layer components {
    .cw-down { display: grid; gap: var(--cw-space-2); margin: var(--cw-space-2) 0; padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); }
    .cw-down[hidden] { display: none; }
    .cw-down p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-down p[role="alert"] { color: var(--cw-danger); } .cw-down p:empty { display: none; }
    .cw-down .cw-btn { display: inline-flex; gap: 6px; align-items: center; }
    .cw-down .one { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 2px var(--cw-space-3); align-items: center; padding: 6px 0; border-top: 1px solid var(--cw-line); }
    .cw-down .one:first-of-type { border-top: 0; } .cw-down .one .size { font-variant-numeric: tabular-nums; font-size: var(--cw-text-sm); }
    .cw-down .one .what { display: grid; } .cw-down .one .on { grid-column: 1 / -1; display: grid; gap: 4px; }
    .cw-down .bar { display: block; height: 6px; border-radius: 3px; overflow: hidden; background: var(--cw-hover); } .cw-down .bar i { display: block; height: 100%; background: var(--cw-accent); }
    @media (max-width: 640px) { .cw-down .cw-btn { min-height: 44px; } }
  }`;

  // WHAT THERE IS: [{ name, note, ref, file (what it is saved as) }], the best first.
  async function list(item) {
    const f = item.files?.find(f => f?.root || f?.inline);
    if (!f) return [];
    const title = (item.title || f.name || "Untitled").slice(0, 90);
    if (f.type !== player.MANIFEST) return [{ name: "The file, as it was uploaded", note: f.name ?? "", ref: f, file: f.name || title }];
    const m = await player.manifest(f);
    const made = m.renditions.map(r => {
      const { name, note } = m.audio ? kinds.soundName(r) : { name: `${Math.round(r.lines ?? kinds.linesOf(r))}p`, note: { avc: "H.264", hevc: "HEVC", av1: "AV1" }[r.codec] ?? "" };
      return { name, note: [note, "MP4"].filter(Boolean).join(", "), ref: r.ref, file: `${title} (${name}).${m.audio ? "m4a" : "mp4"}` };
    }).reverse();
    const own = m.source && !m.renditions.some(r => r.ref.root === m.source.root) ? [{ name: "The original file", note: m.name ?? "", ref: m.source, file: m.name || title }] : [];
    return [...own, ...made];
  }

  // ALL OF ONE, checked by its size. `tell(bytes here)`; `over()`: nobody waits for it any more.
  async function read(ref, tell, over) {
    const n = Math.ceil(ref.size / BLOCK);
    const got = new Array(n);
    let [next, done] = [0, 0];
    const block = async i => {
      for (let t = 1; ; t++)
        try {
          return await files.range(ref, i * BLOCK, Math.min(BLOCK, ref.size - i * BLOCK));
        } catch (e) {
          if (t === TRIES || over()) throw e;
        }
    };
    const run = async () => {
      while (next < n && !over()) {
        const i = next++;
        const b = await block(i);
        got[i] = new Blob([b]);
        tell((done += b.length));
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, run));
    if (over()) return null;
    if (done !== ref.size) throw new Error("It came out at another size than it says, so it was not saved. Try again.");
    return new Blob(got, { type: ref.type || "application/octet-stream" });
  }

  function row(x) {
    const on = h("div", { className: "on", hidden: true });
    const go = h("button", { type: "button", className: "cw-btn", ariaLabel: `Download ${x.name}` }, icon("download"), "Download");
    const el = h("div", { className: "one" }, h("span", { className: "what" }, h("b", { textContent: x.name }), x.note ? h("p", { textContent: x.note }) : null), h("span", { className: "size", textContent: x.ref.size ? theme.size(x.ref.size) : "" }), go, on);
    let run = 0; // (the one under way: another press or Stop ends it)
    const idle = () => (run++, go.hidden = false);
    const say = (...kids) => ((on.hidden = false), on.replaceChildren(...kids));
    const saved = () => say(h("p", { role: "status", textContent: `Given to your browser to save as “${x.file}”.` }));
    async function take() {
      const mine = ++run;
      const over = () => mine !== run || !el.isConnected;
      go.hidden = true;
      const words = h("p", { role: "status" });
      const fill = h("i");
      const tell = n => ((words.textContent = `Getting the pieces of ${x.name} from your node: ${theme.size(n)} of ${theme.size(x.ref.size)}. Keep this page open.`), (fill.style.width = `${Math.round((100 * n) / x.ref.size)}%`));
      tell(0);
      say(words, h("span", { className: "bar" }, fill), h("button", { type: "button", className: "cw-btn", textContent: "Stop", onclick: () => (idle(), (on.hidden = true)) }));
      try {
        const blob = x.ref.inline ? await files.get(x.ref) : await read(x.ref, n => over() || tell(n), over);
        if (!blob || over()) return;
        idle();
        const ready = () => say(h("p", { role: "status", textContent: "All of it is here. Your browser asks for one more press to save it." }), h("button", { type: "button", className: "cw-btn primary", textContent: `Save ${x.name}`, onclick: () => Promise.resolve(ctx.save(x.file, blob)).then(saved, fail) }));
        // (By itself only soon after the press: past that the page may not, and it is no fault.)
        await Promise.resolve(ctx.save(x.file, blob)).then(saved, ready);
      } catch (e) {
        if (over()) return;
        idle();
        await fail(e);
      }
    }
    const fail = async e => say(h("p", { role: "alert", textContent: (await ctx.say(e)) ?? "It could not be downloaded." }));
    go.onclick = () => ctx.background("media-download", take());
    return el;
  }

  async function of(item) {
    if (!["video", "audio"].includes(kinds.domain(item?.kind)) || !item.files?.length) return null;
    const panel = h("section", { className: "cw-down", hidden: true, ariaLabel: "Download" });
    const button = h("button", { type: "button", title: "Download", ariaLabel: "Download", ariaExpanded: "false" }, icon("download"), h("span", { className: "w", textContent: "Download" }));
    let read_ = null;
    button.onclick = async () => {
      panel.hidden = !panel.hidden;
      button.ariaExpanded = String(!panel.hidden);
      if (panel.hidden || read_) return;
      panel.replaceChildren(h("style", { textContent: CSS }), theme.loading("Reading which qualities it has…", 1));
      read_ = list(item);
      const made = await read_.then(l => (l.length ? l.map(row) : [h("p", { textContent: "No file of it can be downloaded." })]), async e => ((read_ = null), [h("p", { role: "alert", textContent: (await ctx.say(e)) ?? "" })]));
      panel.replaceChildren(h("style", { textContent: CSS }), ...made);
    };
    return { button, panel };
  }
  return { of };
}
