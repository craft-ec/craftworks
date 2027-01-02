// A PAGE IN THE BACKGROUND GOES ON WORKING, a capability: while something long is under way (an upload, a video's versions, a website
// published) the browser is not to stop this page, and where it did, that is known and said. A tab nobody looks at is put to sleep by Edge
// and frozen by Chrome: nothing of it runs, no clock, no answer taken, until it is looked at (onlyabrak, 2027-01-02: an upload in a
// tab behind others, nothing at all in its record for 9 minutes).
// Browsers leave a page alone that holds a Web Lock, plays a sound or has a WebRTC channel open. The lock is refused to a page in Freenet's
// frame (an opaque origin: SecurityError). So a CHANNEL FROM THIS PAGE TO ITSELF, with nothing sent over it, open only
// while the work is under way AND the page is out of view: Chromium 159 lists it as the reason it does not freeze the page (chrome://discards).
// Edge's own list does not name it, and it was not tried there: hence `paused`.
//
//   const awake = await ctx.require("awake");
//   const over = awake.hold("an upload"); …; over();
//   awake.paused()    // { ms, at } the last time the browser stopped this page while it worked, SAID_MS long; or null
//   awake.words()     // …in words, or ""
export async function start(ctx) {
  const TICK = 10000;
  // (A page out of view gets its clocks once a minute at worst; two and a half is a page that stood still.)
  const STOOD = 150000;
  const SAID_MS = 15 * 60000;
  const LINGER = 60000; // (one piece of work ends, the next begins: not closed between)
  const doc = globalThis.document;
  const holds = new Set();
  let line = null;
  let seen = 0;
  let stood = null;
  let closing = null;

  const close = () => {
    for (const c of line?.ends ?? []) c.close();
    line = null;
  };
  function open() {
    if (line || !globalThis.RTCPeerConnection) return;
    const [a, b] = [new RTCPeerConnection(), new RTCPeerConnection()];
    const tell = (end, c) => ctx.optional("awake: a channel", end.addIceCandidate(c), () => null); // (the other end closed meanwhile)
    const mine = (line = { ends: [a, b] });
    ctx.background("awake: a channel", ctx.optional("awake: a channel", (async () => {
      a.onicecandidate = e => e.candidate && tell(b, e.candidate);
      b.onicecandidate = e => e.candidate && tell(a, e.candidate);
      const c = a.createDataChannel("awake");
      c.onopen = () => line === mine && ctx.log("awake", { what: `out of view with ${[...holds][0]?.what ?? "work"} under way: the browser is kept from stopping this page` });
      await a.setLocalDescription();
      await b.setRemoteDescription(a.localDescription);
      await b.setLocalDescription();
      await a.setRemoteDescription(b.localDescription);
    })(), () => null));
  }
  const look = () => {
    clearTimeout(closing);
    if (holds.size && doc?.visibilityState === "hidden") open();
    else if (line) closing = setTimeout(close, doc?.visibilityState === "hidden" ? LINGER : 0);
  };
  // (A job's clock, `hidden`: by a worker, on time in a page out of view.)
  const clocked = async () => (await ctx.require("lifecycle")).job("awake", { every: TICK, hidden: true, needs: () => !!holds.size || ((seen = Date.now()), "nothing long is under way"), run: tick });
  const tick = () => {
    if (!holds.size) return;
    const now = Date.now();
    const gap = now - seen;
    seen = now; // (first: who is told below asks again)
    if (gap > STOOD) {
      stood = { ms: gap, at: now };
      ctx.log("awake", { what: `this page stood still for ${Math.round(stood.ms / 1000)} s with ${[...holds][0]?.what ?? "work"} under way, ${doc?.visibilityState === "hidden" ? "out of view" : "until it was looked at"}: the browser or the computer had stopped it` });
      dispatchEvent(new CustomEvent("craftworks:progress"));
    }
  };
  doc?.addEventListener("visibilitychange", () => (tick(), look()));
  doc?.addEventListener("resume", tick);
  function hold(what) {
    const it = { what };
    holds.add(it);
    if (holds.size === 1) stood = null; // (an earlier work's)
    if (holds.size === 1) (seen = Date.now()), ctx.background("awake: its clock", clocked());
    look();
    return () => {
      if (holds.delete(it) && !holds.size) look();
    };
  }
  // (Looked at now: whoever asks may be the first to run once the page goes on.)
  const paused = () => (tick(), stood && Date.now() - stood.at < SAID_MS ? stood : null);
  const words = () => (paused() ? `Your browser paused this page for ${Math.round(paused().ms / 60000)} minutes while it was in the background` : "");
  return { hold, paused, words };
}
