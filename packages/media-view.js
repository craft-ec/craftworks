// MEDIA VIEW, a component: the ONE way a video or an audio is shown — on its Videos or Audio page, and written inline
// in a post or a comment. A COVER until played (its poster or album cover, ▶, its length: nothing loads before),
// or playing at once; the player (`video-player`: a manifest adaptively, a plain file by its byte ranges), a video's
// controls on its picture (`player-chrome`).
//
// ITS CAPTIONS (subtitles, lyrics, a transcript: `caption-store.tracksFor`, the one lookup — the same ones wherever it
// shows): read beside the media, never after it; those on the item shown as soon as they are read, others as they come;
// only the one SHOWN is fetched. The reader's language first, as they last chose it (`caption-store.prefs`: on or off,
// language, size — every video, every device). A video says them on its picture; and for either, THE WORDS under it:
// every line in order, in that same language, the one said now lit and kept in view, a click plays from it.
// (An audio's are read with `read-along`: lyrics, or a transcript with its search.)
//
//   const mv = await ctx.require("media-view");
//   const v = mv.create({ file, item, kind, cover, outside, label, onNote, onLevel, onLevels, wide })   // wide: in a text, as wide as it
//   host.append(v.el)      // cover, or the player (with an audio's cover above it)
//   v.media                // the <video>/<audio> (once playing)      v.said   // its captions' part (placed by the caller, or in v.el)
//   v.play()               // start (a cover: its click does)      v.prepare()   // its captions read now, nothing played
//   v.on(chrome)           // a video whose controls the caller made (`player-chrome.attach`): its words go there
//   v.show(cues)           // these lines in place of its captions (the Caption editor's, as they are typed)
export async function start(ctx) {
  const [player, subs, kindsCap, chrome, space, edge] = await Promise.all(["video-player", "caption-store", "kinds", "player-chrome", "space", "edge"].map(n => ctx.require(n)));
  const markdown = await ctx.require("markdown");
  const now_ = await ctx.require("now-playing");
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-mv { display: grid; gap: 4px; max-width: 100%; }
    /* AN AUDIO's PLAYER: its cover, ONE SIZE wherever it plays, before and while (its controls on it, as a video's). A
       cover of another shape stands whole over itself, blurred; none: its icon. */
    .cw-mv .cw-pc.audio, .cw-mv .cover.audio { width: min(360px, 100%); max-width: none; max-height: none; aspect-ratio: 1; margin: 0; border: 0; border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); }
    .cw-mv .face { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; font-size: 5rem; cursor: pointer; }
    .cw-mv .face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .cw-mv .face img.under { inset: -10%; width: 120%; height: 120%; object-fit: cover; filter: blur(18px) brightness(.7); }
    /* WIDE (in a text): as wide as it, no higher than most of a screen; a tall picture stands whole in the middle. */
    .cw-mv.wide { grid-template-columns: minmax(0, 1fr); margin: 6px 0; }
    .cw-mv.wide .cover:not(.audio) { width: 100%; aspect-ratio: var(--cw-w, 16) / var(--cw-h, 9); max-height: var(--cw-media-h, 75vh); }
    .cw-mv.wide .cover:not(.audio) img { object-fit: contain; }
    .cw-mv.wide .cover.audio .face img:not(.under) { object-fit: contain; }
    .cw-mv.wide .cw-pc:not(.audio, :fullscreen) { max-width: none; max-height: var(--cw-media-h, 75vh); }
    .cw-mv.wide .cw-pc.audio:not(:fullscreen), .cw-mv.wide .cover.audio { width: 100%; aspect-ratio: auto; height: min(360px, 60vw); }
    .cw-mv .tags { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-mv .cover { position: relative; padding: 0; cursor: pointer; aspect-ratio: 16 / 9; width: min(560px, 100%); overflow: hidden; color: #fff; background: #111;
      border: 0; border-radius: var(--cw-radius); }
    .cw-mv .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cw-mv .cover .ic { font-size: 2rem; position: absolute; inset: 0; display: grid; place-items: center; opacity: 0.6; }
    .cw-mv .cover .play { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 60px; height: 60px; border-radius: 50%;
      background: rgba(0, 0, 0, .55); color: #fff; display: grid; place-items: center; font-size: 1.6rem; transition: background .15s; }
    .cw-mv .cover:is(:hover, :focus-visible) .play { background: var(--cw-accent); color: var(--cw-accent-fg); }
    .cw-mv .cover .cap { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; gap: var(--cw-space-3); padding: 22px 12px 8px; font-size: var(--cw-text-sm); text-align: left; color: #fff;
      background: linear-gradient(transparent, rgba(0, 0, 0, .72)); }
    .cw-mv .cover .cap b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cw-mv .cover .cap span { flex: none; font-variant-numeric: tabular-nums; }
    .cw-mv .note { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-said { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-2); min-width: 0; }
    .cw-said:empty { display: none; }
    .cw-said .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px var(--cw-space-2); font-size: var(--cw-text-sm); color: var(--cw-muted); background: none; height: auto; padding: 0; border: 0; }
    .cw-said .bar > .end { margin-left: auto; }
    .cw-said .bar select { font: inherit; width: auto; max-width: 16em; padding: 5px 8px; }
    .cw-said .bar button.open { display: inline-flex; align-items: center; gap: 6px; padding: 6px 8px; margin-left: -8px; border: 0; border-radius: var(--cw-radius-sm); background: none; color: var(--cw-fg); font: inherit; font-weight: 600; cursor: pointer; }
    .cw-said .bar button.open:hover { background: var(--cw-hover); }
    .cw-said .bar button.open svg { transition: transform .15s; }
    .cw-said .bar button.open[aria-expanded="false"] svg { transform: rotate(-90deg); }
    .cw-said .all { position: relative; max-height: 320px; overflow-y: auto; overscroll-behavior: contain; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding: var(--cw-space-2); }
    .cw-said .all p { display: grid; grid-template-columns: 3.4em minmax(0, 1fr); gap: var(--cw-space-2); margin: 0; padding: 6px 8px; border-radius: var(--cw-radius-sm); cursor: pointer; line-height: 1.45; }
    .cw-said .all p:hover { background: var(--cw-hover); }
    .cw-said .all p time { color: var(--cw-muted); font-size: var(--cw-text-xs); font-variant-numeric: tabular-nums; line-height: calc(1.45rem); }
    .cw-said .all p span { white-space: pre-line; overflow-wrap: anywhere; }
    .cw-said .all p.on { background: var(--cw-accent-soft); }
    .cw-said .all p.on time { color: var(--cw-accent); }
}`;
  document.head.append(style);
  const { h, icon, pictureOf } = await ctx.require("theme");
  const { clock } = chrome;

  // A LINE's WORDS as elements: its <i>, <b> and <u> kept, who speaks (<v Name>) named, any other tag left out.
  const ENTITY = { amp: "&", lt: "<", gt: ">", nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f", quot: '"', "#39": "'" };
  function wordsOf(text) {
    const root = document.createDocumentFragment();
    const open = [root];
    for (const part of String(text).split(/(<[^<>]*>)/)) {
      const tag = /^<(\/?)([a-z]+)(?:\.[^\s>]*)?(?:\s+([^>]*))?>$/i.exec(part);
      if (!tag) {
        if (!/^<[\d:.]+>$/.test(part)) open.at(-1).append(part.replace(/&(\w+|#39);/g, (all, n) => ENTITY[n] ?? all));
        continue;
      }
      const name = tag[2].toLowerCase();
      if (["i", "b", "u"].includes(name)) {
        if (tag[1]) open.length > 1 && open.pop();
        else open.push(open.at(-1).appendChild(document.createElement(name)));
      } else if (name === "v" && !tag[1] && tag[3]) open.at(-1).append(`${tag[3].trim()}: `);
    }
    return root;
  }

  // ONE THING PLAYS at a time: a video or an audio here pauses the page's, and is paused when that one starts again.
  function alone(media) {
    let n = null;
    let following = false;
    media.addEventListener("play", () => ctx.background("media-view: one at a time", (async () => {
      n = null;
      n = await now_.hush();
      if (following) return;
      following = true;
      await now_.onChange(s => void (s && !s.paused && n != null && s.n > n && !media.paused && media.pause()));
    })()));
  }

  // THE QUALITY CHOSEN, kept for the next video: the account's (`edge.prefs`), one for its phones and one for its computers
  // (what a computer shows whole would empty a phone's plan); a guest's: this page's.
  const QUALITY = "quality";
  const device = Math.min(screen.width, screen.height) < 600 ? "phone" : "computer";
  let quality; // a height, "data", or null: automatic; not read yet: undefined
  const choices = async () => ((await space.account()) ? await edge.prefs() : null);
  async function qualityWanted() {
    if (quality !== undefined) return quality;
    const kept = ctx.optional("media-view: quality", choices().then(async p => (await p?.get(QUALITY))?.[device] ?? null), () => null);
    // (A video never waits long for it: automatic then.)
    const got = await Promise.race([kept, new Promise(r => setTimeout(() => r(undefined), 1500))]);
    if (quality === undefined) quality = got;
    return quality ?? null;
  }
  const keepQuality = q => {
    quality = q;
    ctx.background("media-view: quality kept", choices().then(async p => p?.set(QUALITY, { ...((await p.get(QUALITY)) ?? {}), [device]: q })));
  };

  function create({ file, item = null, kind = null, cover = false, outside = null, label = null, itemKind = null, onNote = null, onLevel = null, onLevels = null, place = true, begin = null, list = null, own = false, wide = false } = {}) {
    kind ??= markdown.kindOf(file) === "audio" ? "audio" : "video";
    // What its captions are called: Captions, Lyrics (a song), Transcript (a podcast, an audiobook).
    const NAME = label ?? kindsCap.attachLabel("caption", itemKind ?? (kind === "audio" ? "music" : "video"));
    const el = h("div", { className: `cw-mv${wide ? " wide" : ""}` });
    if (wide && file?.width && file?.height) (el.style.setProperty("--cw-w", file.width), el.style.setProperty("--cw-h", file.height));
    const note = h("span", { className: "note" });
    const said = h("div", { className: "cw-said" });
    // Its own TAGS (`video-studio`: title · artist · album), shown wherever it plays.
    const t = file?.tags ?? {};
    const caption = [t.title, t.artist, t.album].filter(Boolean).length ? h("div", { className: "tags", textContent: [t.title, t.artist, t.album].filter(Boolean).join(" · ") }) : null;
    // (An inline video's controls are on its picture, as on its page: `player-chrome`.)
    // AN AUDIO plays in the PAGE (`now-playing`), so it goes on when its app is left: what is here shows and drives it. (Not
    // one with no cover first: the Caption editor's, whose lines are timed against it.)
    const shared = kind === "audio" && cover && place;
    const media = shared ? now_.media({ file, item, outside, list }) : h(kind, { playsInline: true, preload: "none" });
    if (shared) media.at = el;
    else if (!own) {
      // (A video on a page is the page's own, in its queue, and goes on when the page is left; the Caption editor's, timed
      // against its lines, is not.)
      if (kind === "video" && (cover || !place)) now_.lend(media, { file, item, outside, list });
      else alone(media);
    }
    if (kind === "video" && file?.preview) media.poster = pictureOf(file.preview) ?? "";
    const stage = kind === "video" && place ? chrome.frame(h("div", {}, media), { width: file?.width, height: file?.height }) : null;
    // AN AUDIO's: its cover, the controls on it.
    const face = () => h("span", { className: "face" }, ...(file?.preview ? [h("img", { className: "under", src: file.preview, alt: "" }), h("img", { src: file.preview, alt: "" })] : [icon("audio")]));
    const front = kind === "audio" ? face() : null;
    const box = kind === "audio" ? chrome.frame(h("div", { className: "audio" }, front, shared ? null : media), { width: 1, height: 1 }) : stage;
    const seat = h("div", { className: "seat" }); // where an audio's cover is, then its player
    // Where they are managed: the Caption app, for the item's own video, or THIS file in the item.
    const inside = cover && !["video", "audio"].includes(kindsCap.domain(itemKind));
    const manage = item ? `#/caption/for/${encodeURIComponent(item)}${inside ? `~${markdown.keyOf(file)}` : ""}` : null;

    // ITS CAPTIONS: what there is, which is shown, its lines.
    let c = null; // the picture's controls, once made
    let tracks = [];
    let choice = { on: true, lang: null, size: 1 };
    let shown = null; // the track shown (its ref)
    let byHand = false; // picked here by this person, not for them
    let cues = [];
    let fixed = false; // lines given by the caller (`show`)
    let may = false; // whether this person can add one
    let opened = kind === "audio"; // the words under it, open
    let asked = 0;
    let problem = "";
    let rows = [];
    let untimed = false; // an audio's words with no times: plain text
    const all = h("div", { className: kind === "video" ? "all" : "" });
    // AN AUDIO's words (`read-along`): loaded with the first there are.
    let along = null;
    const reader = () => (along ??= ctx.require("read-along").then(ra => {
      const r = ra.create({ media, lyrics: NAME === "Lyrics", small: inside, player: shared ? null : seat, alone: !shared, words: wordsOf, from });
      all.replaceChildren(r.el);
      return (along.made = r);
    }));
    const bar = h("div", { className: "bar" });

    // WHAT IS SAID NOW: on the picture, and lit among the words.
    let lit = "";
    const now = (force = false) => {
      const at = media.currentTime;
      if (kind === "audio") return along?.made?.now(at);
      const on = cues.flatMap((q, i) => (q.start <= at && at < q.end ? [i] : []));
      const key = on.join();
      if (key === lit && !force) return;
      lit = key;
      const over = c && (choice.on || fixed) ? on.map(i => cues[i]).filter(q => q.text) : [];
      c?.words(over.length ? h("span", {}, ...over.flatMap((q, i) => [i ? "\n" : "", wordsOf(q.text)])) : null);
      rows.forEach((p, i) => p.classList.toggle("on", on.includes(i) && cues.length > 1));
      // (Kept in view inside its own box: the page itself never moves.)
      const p = rows[on[0]];
      if (p && !media.paused) all.scrollTop = p.offsetTop - all.clientHeight / 2 + p.clientHeight / 2;
    };
    for (const ev of ["timeupdate", "seeked", "play"]) media.addEventListener(ev, () => now());
    // (A browser tells the time about four times a second: between, looked at while it plays, so a line is not late.)
    media.addEventListener("play", () => {
      const step = () => (now(), !media.paused && media.isConnected && requestAnimationFrame(step));
      requestAnimationFrame(step);
    });

    const nameOf = t => {
      const like = tracks.filter(x => x.name === t.name);
      return like[0] === t ? t.name : `${t.name} (version ${like.indexOf(t) + 1})`;
    };
    function draw() {
      c?.captions({ name: NAME, tracks: tracks.map(t => ({ id: t.ref, name: nameOf(t), note: t.lang && t.name !== subs.languageName(t.lang) ? subs.languageName(t.lang) : "" })), id: shown, on: choice.on, size: choice.size, pick: chosen, resize: size => save({ size }), manage: may ? manage : null });
      if (fixed) return;
      const add = may && manage ? h("a", { className: "end", href: manage, textContent: tracks.length ? "Manage" : `Add ${NAME === "Transcript" ? "a " : ""}${NAME.toLowerCase()}` }) : null;
      if (!tracks.length && !cues.length) return said.replaceChildren(...(add ? [h("div", { className: "bar" }, h("span", { textContent: `No ${NAME.toLowerCase()} yet` }), add)] : []));
      bar.replaceChildren(
        ...[
          h("button", { type: "button", className: "open", ariaExpanded: String(opened), onclick: () => ((opened = !opened), draw(), opened && read()) }, icon("down"), kind === "video" ? "Transcript" : NAME),
          // (A video's language is chosen in ONE place, the menu on its picture, and the words follow it — 12-24. An audio
          // has no such menu: its choice is here.)
          kind === "audio" && tracks.length > 1
            ? h("select", { ariaLabel: `${NAME}: language`, onchange: e => chosen(e.target.value, true) }, ...tracks.map(t => h("option", { value: t.ref, textContent: nameOf(t), selected: t.ref === shown })))
            : tracks.length ? h("span", { textContent: nameOf(tracks.find(t => t.ref === shown) ?? tracks[0]) }) : null,
          problem ? h("span", { role: "alert", textContent: problem }) : null,
          problem ? h("button", { type: "button", className: "cw-btn chip", textContent: "Try again", onclick: () => read(true) }) : null,
          add,
        ].filter(Boolean),
      );
      all.hidden = !opened || !cues.length;
      if (!said.contains(bar)) said.replaceChildren(bar, all);
    }
    const drawWords = async () => {
      if (kind === "audio") return (cues.length || along) && (await reader()).set({ cues, untimed });
      rows = cues.map(q => h("p", { onclick: () => from(q.start) }, h("time", { textContent: clock(q.start) }), h("span", {}, wordsOf(q.text))));
      all.replaceChildren(...rows);
      now(true);
    };
    // PLAYED FROM a line: one not started yet is started there (by its page's ▶, `begin`, where it has one).
    const from = at => {
      if (shared) return (media.currentTime = at), ctx.background("media-view: play", media.play());
      if (started) return (media.currentTime = at), ctx.background("media-view: play", media.play());
      media.addEventListener("loadedmetadata", () => (media.currentTime = at), { once: true });
      begin ? begin() : ctx.background("media-view: play", play({ autoplay: true }));
    };
    // Its LINES fetched: only the track shown, and only where something shows it.
    async function read(again = false) {
      const t = tracks.find(x => x.ref === shown);
      if (fixed || !t) return;
      if (!(opened || (choice.on && c))) return;
      const mine = ++asked;
      problem = "";
      const got = await subs.lines(t);
      if (mine !== asked) return;
      if (got) ({ cues, untimed = false } = subs.asHeard(got, kind === "audio"));
      else (cues = []), (problem = `${t.name} did not load.`);
      await drawWords();
      draw();
    }
    // Remembered for every video, on this person's gesture (a guest's: for this page).
    const save = change => {
      choice = { ...choice, ...change };
      draw();
      now(true);
      ctx.background("media-view: prefs", subs.setPrefs(change));
    };
    // CHOSEN by the reader: a track, or none (`quiet`: from an audio's own list — whether videos say theirs stays as it is).
    function chosen(ref, quiet = false) {
      const t = tracks.find(x => x.ref === ref);
      if (t) (shown = t.ref), (byHand = true);
      save({ ...(quiet ? {} : { on: !!t }), ...(t?.lang ? { lang: t.lang } : {}) });
      ctx.background("media-view: read", read());
    }
    async function have(ts) {
      tracks = ts;
      // (One this person picked here stays, though others came after it; one picked for them gives way to a better match.)
      if (!byHand || !tracks.some(t => t.ref === shown)) shown = subs.pick(tracks, { lang: choice.lang })?.ref ?? null;
      draw();
      await read();
    }
    let prepared = null;
    const prepare = () =>
      (prepared ??= (async () => {
        const [p, me] = await Promise.all([subs.prefs(), space.me()]);
        choice = { ...choice, ...p };
        may = !!item && !!me && !outside;
        const ts = item ? await subs.tracksFor(item, inside ? file : undefined, { outside, onPart: part => ctx.background("media-view: captions", have(part)) }) : [];
        await have(ts);
        // An audio with none: the lyrics its own tags carry.
        const own = !ts.length && kind === "audio" ? await subs.carried(file) : null;
        if (own && !fixed) ({ cues, untimed = false } = own), await drawWords(), draw();
      })().catch(e => ((prepared = null), (problem = ctx.say(e)), said.replaceChildren(h("div", { className: "bar" }, h("span", { role: "alert", textContent: `${NAME} did not load: ${problem}` }), h("button", { type: "button", className: "cw-btn chip", textContent: "Try again", onclick: () => prepare() }))))));

    let started = false;
    async function play({ autoplay = false } = {}) {
      if (started) return;
      started = true;
      if (place) {
        el.replaceChildren(...[kind === "audio" ? (seat.replaceChildren(box), seat) : box, caption, note, said.parentNode ? null : said].filter(Boolean));
        const made = chrome.attach(box, media, front ? { duration: file?.duration ?? 0, cover: front } : { duration: file?.duration ?? 0, width: file?.width, height: file?.height });
        // (An audio's words are read below it, never over its cover: `c` stays a picture's.)
        if (stage) on(made);
        else said_(made);
      }
      if (shared) {
        now_.watchSight(media, box, file);
        media.addEventListener("note", () => tell(media.note));
        tell(media.note);
        ctx.background("media-view: captions", prepare());
        if (!media.mine) await media.play().catch(e => tell(ctx.say(e)));
        return;
      }
      media.autoplay = cover || autoplay; // a click on a cover (or the player's ▶) asked for it to play
      // (Beside the player, never after it: a long video's first half minute was buffered before its captions were asked.)
      if (!fixed) ctx.background("media-view: captions", prepare());
      await load();
    }
    // HOW IT GOES, said on the picture (or the cover) once it has controls, under it before.
    let over = null;
    const tell = t => ((note.textContent = over ? "" : t), over?.note(t), onNote?.(t));
    const said_ = made => ((over = made), over.retry(again), over.note(note.textContent), (note.textContent = ""));
    // (`at`: from there; asked again after it stopped.)
    async function load(at = 0) {
      if (at) media.addEventListener("loadedmetadata", () => (media.currentTime = at), { once: true });
      await player.play(media, file, { onNote: tell, onLevel: onLevel ?? (i => c?.level(i)), want: file?.type === player.MANIFEST ? await qualityWanted() : null, onLevels: (ls, pick, first) => (onLevels ?? ((...a) => c?.levels(...a)))(ls, i => (keepQuality(typeof i === "number" ? ls[i].height : i), pick(i)), first) }).catch(e => tell(ctx.say(e)));
    }
    const again = () => ctx.background("media-view: again", shared ? media.again() : load(media.currentTime));
    const on = made => ((c = made), said_(made), draw(), now(true), ctx.background("media-view: read", read()));
    const show = given => ((fixed = true), (cues = given), (rows = []), now(true));
    if (cover) {
      // A COVER until played: nothing loads before.
      const name = kindsCap.fileTitle(file);
      const c = h("button", { type: "button", className: `cover${kind === "audio" ? " audio" : ""}`, title: `Play ${name || kind}` });
      if (kind === "audio") c.append(face());
      else if (file?.preview) c.append(h("img", { src: file.preview, alt: "" }));
      else c.append(h("span", { className: "ic" }, icon("video")));
      c.append(h("span", { className: "play", }, chrome.icon("play")), h("span", { className: "cap" }, h("b", { textContent: name }), file?.duration ? h("span", { textContent: clock(file.duration) }) : null));
      c.onclick = e => (e.stopPropagation(), play());
      if (kind === "audio") seat.append(c);
      el.append(...[kind === "audio" ? seat : c, caption].filter(Boolean));
    } else if (place) (kind === "audio" && seat.append(box)), el.append(...[caption, kind === "audio" ? seat : box, note, said].filter(Boolean));
    // (What plays already — its page opened again, a line of it pressed — shows its controls, not a cover to press.)
    if (shared) media.addEventListener("mine", () => media.mine && ctx.background("media-view: playing", play()));
    el.addEventListener("click", e => e.stopPropagation());
    return { el, media, said, note, play, prepare, on, show };
  }
  return { create };
}
