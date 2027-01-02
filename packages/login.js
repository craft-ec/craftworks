// LOGIN, a component: the dialog — LOG IN | CREATE ACCOUNT — shown when a page needs someone logged in, like any
// website's, and not before. The ways in are the `auth` capability's; this is only their UI.
//
//   const login = await ctx.require("login");
//   const s = await login.session({ tab: "login" | "register" })   // the person; the dialog if nobody is; null if closed
//   login.enter("login" | "register")    // the same, from a button: once in, the page starts again where it is
//   host.append(login.buttons())         // the two buttons, Log in and Create an account, as every page shows them
//
// ASKED FOR, NEVER BY ITSELF (owner 12-27: "Login only to post / upload"): the dialog opens from a Log in button, or when
// a visitor does what needs an account (`space.loginNeeded`: a comment, a vote, an upload). Opening a page never opens it.
//
// WHO FIRST, THEN THE PROOF (owner 12-24: "saved account on the node is selectable then only enter the correct pin"):
// one screen at a time —
//   pick    the accounts saved on this node, by name
//   device  the PIN of the one picked
//   find    an account not saved here: its id, looked up on the network and shown before anything secret is asked
//   words / pass   that account's recovery words, or its passphrase where it set one; and a PIN for this node.
// A PIN never logs in on a new node: it is this node's alone, and nothing of it is on the network.
export async function start(ctx) {
  const auth = await ctx.require("auth");
  // Loaded before anyone logs in: after a words login it takes this node into the account's MLS group.
  await ctx.require("keys");
  const { glue } = await ctx.require("node");
  const theme = await ctx.require("theme");
  const life = await ctx.require("lifecycle");

  const again = () => location.reload();
  const FETCHING = "Your node is getting the login part of Craftworks from the network";
  async function session({ tab = "login" } = {}) {
    const already = await auth.check.strict();
    if (already) return already;
    const at = location.hash;
    const s = await dialog(tab);
    // THE PAGE LEFT WHILE THE DIALOG WAS OPEN (the browser's Back, a link): what is on screen was drawn for a guest, and
    // whoever asked no longer shows anything — the page starts again, as after a guest's login-needed (below). (12-25,
    // k105: it only ever did by chance, when some read of the guest page asked for a login just then.)
    if (s && location.hash !== at) again();
    return s;
  }
  const enter = tab => ctx.background("login: enter", session({ tab }).then(s => s && again()));
  const buttons = () => theme.h("div", { className: "login-go", style: "display: flex; flex-wrap: wrap; gap: var(--cw-space-2)" },
    theme.h("button", { type: "button", className: "cw-btn primary", textContent: "Log in", onclick: () => enter("login") }),
    theme.h("button", { type: "button", className: "cw-btn", textContent: "Create an account", onclick: () => enter("register") }));
  // A GUEST tried what needs someone logged in (`space.loginNeeded`): the dialog, once at a time; logged in, the page
  // starts again (as at Log out: nothing made for the guest reaches the session).
  let asking = null;
  addEventListener("craftworks:login-needed", () => {
    asking ??= ctx.background("login: async", (async () => (await auth.check.strict()) ?? dialog("login", { why: "You need an account to do that. You can keep looking around without one." }))().then(s => s && again())).finally(() => (asking = null));
  });

  // ONE DIALOG at a time, whichever path asks (`session`, a guest's login-needed): a second asker is given the one open
  // (10-31, remove-control-bk: two dialogs on one page, each with its own Register tab).
  let open = null;
  function dialog(tab, opts) {
    return (open ??= dialogOnce(tab, opts).finally(() => (open = null)));
  }
  function dialogOnce(tab, { why: asked = "" } = {}) {
    return new Promise(resolve => {
      const box = document.createElement("div");
      box.className = "auth-dialog";
      box.innerHTML = `
        <style>@layer components {
          /* FITS ITS SCREEN (11-28, k95: a node listing 118 accounts grew the centred card to 1020 px in a 720 px window,
             "Use recovery words instead" below the bottom, nothing to scroll): the card is never taller or wider than the
             viewport (16 px each side), its tabs stay put and its BODY scrolls; the account list is a bounded list of its
             own, so the PIN and the other ways in stay beside it; the page behind never scrolls. */
          .auth-dialog { position: fixed; inset: 0; background: var(--cw-scrim); display: grid; place-items: center; z-index: 20;
            overflow: hidden; overscroll-behavior: contain; }
          .auth-dialog .card { background: var(--cw-surface); color: var(--cw-fg); padding: 1.2em 1.4em; border-radius: var(--cw-radius);
            box-shadow: var(--cw-shadow-lg); box-sizing: border-box; width: min(26em, calc(100vw - 32px));
            max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); display: grid; grid-template-rows: auto minmax(0, 1fr);
            gap: .7em; }
          .auth-dialog .card:has(> .asked:not([hidden])) { grid-template-rows: auto auto minmax(0, 1fr); }
          .auth-dialog .card:focus { outline: none; }
          .auth-dialog [data-panel] { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
          .auth-dialog .tabs { display: flex; gap: var(--cw-space-1); align-items: center; }
          .auth-dialog .tabs button { border: 0; background: none; color: var(--cw-muted); padding: 6px var(--cw-space-2); }
          .auth-dialog .tabs button:hover { background: var(--cw-hover); }
          .auth-dialog .tabs button[aria-selected="true"] { color: var(--cw-fg); font-weight: 600; background: var(--cw-accent-soft); }
          .auth-dialog .close { margin-left: auto; display: grid; place-items: center; }
          .auth-dialog form, .auth-dialog .pick { display: grid; gap: var(--cw-space-3); padding: 2px; }
          .auth-dialog h2 { margin: 0; }
          .auth-dialog label { display: grid; gap: var(--cw-space-1); font-size: var(--cw-text-sm); font-weight: 600; }
          .auth-dialog label:has([type="checkbox"]) { display: flex; gap: var(--cw-space-2); align-items: center; font-weight: 400; }
          .auth-dialog input:not([type="checkbox"]), .auth-dialog textarea { padding: 9px var(--cw-space-3); font-weight: 400; font-size: 1rem; width: 100%; box-sizing: border-box; }
          .auth-dialog form > button:not(.swap) { background: var(--cw-accent); color: var(--cw-accent-fg); border-color: transparent; padding: 10px var(--cw-space-3); font-weight: 600; }
          .auth-dialog .swap { border: 0; background: none; color: var(--cw-accent); padding: var(--cw-space-1) 0; justify-self: start; text-align: left; }
          .auth-dialog .swap:hover { background: none; text-decoration: underline; }
          .auth-dialog .said:empty { display: none; }
          .auth-dialog .said { font-size: var(--cw-text-sm); margin: 0; }
          .auth-dialog .said.bad { color: var(--cw-danger); }
          /* THE ACCOUNTS: a bounded list of its own, so the other ways in stay beside it. */
          .auth-dialog .accounts { display: grid; gap: 2px; max-height: min(20em, 45dvh); overflow-y: auto; overscroll-behavior: contain; }
          .auth-dialog .accounts button { display: flex; align-items: center; gap: var(--cw-space-3); border: 0; background: none; text-align: left; padding: var(--cw-space-2); min-height: 52px; }
          .auth-dialog .accounts button:focus-visible { outline-offset: -2px; }
          .auth-dialog .accounts button:hover { background: var(--cw-hover); }
          .auth-dialog .accounts button > .n, .auth-dialog .whom .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
          .auth-dialog .whom { display: flex; align-items: center; gap: var(--cw-space-3); padding: var(--cw-space-2) var(--cw-space-3); background: var(--cw-hover); border-radius: var(--cw-radius-sm); }
          /* (Two columns, each word clear of the next number: in three, a long one ran into it — "possible11.". 12-27.) */
          .auth-dialog .shown { columns: 2; column-gap: var(--cw-space-5); font-family: var(--cw-font-mono); margin: 0; padding-left: 2.6em; line-height: 1.7; }
          .auth-dialog.busy .card { cursor: progress; }
          .auth-dialog .note { font-size: var(--cw-text-sm); color: var(--cw-muted); margin: 0; }
        }</style>
        <div class="card">
          <p class="note asked" hidden></p>
          <div class="tabs" role="tablist">
            <button type="button" role="tab" data-tab="login" aria-selected="true">Log in</button>
            <button type="button" role="tab" data-tab="register" aria-selected="false">Create account</button>
            <button type="button" class="close" aria-label="Close"></button>
          </div>
          <div data-panel="login">
            <div class="pick" data-screen="pick">
              <h2>Choose your account</h2>
              <div class="accounts"></div>
              <p class="note looking" role="status">Looking for the accounts saved on this node…</p>
              <button type="button" class="swap by-words" data-to="words" hidden>Log in with my recovery words</button>
              <button type="button" class="swap" data-to="find">Log in to another account</button>
            </div>
            <form class="device" data-screen="device" hidden>
              <h2>Enter your PIN</h2>
              <div class="whom"></div>
              <p class="note older" hidden>For an account saved here by an earlier version of Craftworks, which this one cannot list by name.</p>
              <label>PIN <input name="pin" type="password" inputmode="numeric" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said" role="status"></p>
              <button type="button" class="swap forgot">Forgot the PIN?</button>
              <button type="button" class="swap" data-to="pick">Choose another account</button>
            </form>
            <form class="find" data-screen="find" hidden>
              <h2>Log in on this node for the first time</h2>
              <p class="note">Enter your account's id, or a link to your page. The id is in Settings, under Your card, on a node where you are logged in. If you let people find you, name#code works too.</p>
              <label>Account id <input name="id" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="did:craftec:…" required></label>
              <button>Find my account</button>
              <p class="said" role="status"></p>
              <button type="button" class="swap" data-to="words">I only have my recovery words</button>
              <button type="button" class="swap old" hidden>My account is from an earlier version</button>
              <button type="button" class="swap back" data-to="pick" hidden>Back to the accounts on this node</button>
            </form>
            <form class="words" data-screen="words" hidden>
              <h2>Enter your recovery words</h2>
              <div class="whom" hidden></div>
              <p class="note">They prove the account is yours. The PIN opens it on this node only, and replaces any PIN it had here.</p>
              <label>Your 12 or 24 words <textarea name="words" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false" required></textarea></label>
              <label>Choose a PIN for this node (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said" role="status"></p>
              <button type="button" class="swap" data-to="pass" hidden>Use my passphrase instead</button>
              <button type="button" class="swap" data-to="find">Back</button>
            </form>
            <form class="pass" data-screen="pass" hidden>
              <h2>Enter your passphrase</h2>
              <div class="whom"></div>
              <p class="note">The recovery passphrase you set for this account. The PIN opens it on this node only, and replaces any PIN it had here.</p>
              <label>Passphrase <input name="passphrase" type="password" autocomplete="off" required></label>
              <label>Choose a PIN for this node (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said" role="status"></p>
              <button type="button" class="swap" data-to="words">Use my recovery words instead</button>
              <button type="button" class="swap" data-to="find">Back</button>
            </form>
          </div>
          <div data-panel="register" hidden>
            <form class="register">
              <h2>Create an account</h2>
              <p class="note">The PIN opens it on this node. Next, you are shown the recovery words that open it anywhere else.</p>
              <label>Your name <input name="called" maxlength="40" autocomplete="off" placeholder="What people see"></label>
              <p class="note">You can leave it empty and choose one later in Settings.</p>
              <label>Create a PIN (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <label><input type="checkbox" name="bring"> I bring my own recovery words</label>
              <label class="mine" hidden>Your 12 or 24 words (a valid word list: its last word is a checksum)
                <textarea name="mine" rows="3" autocomplete="off" spellcheck="false"></textarea></label>
              <button>Next</button>
              <p class="said"></p>
            </form>
            <form class="words-once" hidden>
              <h2>Your recovery words</h2>
              <p class="note">Write these down and keep them offline. They are your account: with them you log in on any
              node and get your account back. They are shown only now; no node keeps them.</p>
              <ol class="shown"></ol>
              <label><input type="checkbox" name="kept" required> I have written them down</label>
              <button>Create my account</button>
              <p class="said"></p>
            </form>
          </div>
        </div>`;
      document.body.append(box);
      const q = s => box.querySelector(s);
      const say = (f, t, bad = false) => {
        const s = f.querySelector(".said");
        s.textContent = t;
        s.classList.toggle("bad", bad);
      };
      q(".close").append(theme.icon("close"));
      // (The keyboard here, not in the page behind — an app's frame kept it, and Escape with it.)
      q(".card").tabIndex = -1;
      q(".card").focus();
      if (asked) (q(".asked").textContent = asked), (q(".asked").hidden = false);
      // The first thing to fill in or press on what shows.
      const focusIn = el => [...el.querySelectorAll("input, textarea, .accounts button")].find(x => x.offsetParent)?.focus();
      for (const t of box.querySelectorAll("[data-tab]")) {
        t.addEventListener("click", () => {
          for (const u of box.querySelectorAll("[data-tab]")) u.setAttribute("aria-selected", String(u === t));
          for (const p of box.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== t.dataset.tab;
          focusIn(q(`[data-panel="${t.dataset.tab}"]`));
        });
      }
      const done = a => {
        moves += 1;
        box.remove();
        const s = auth.accept(a);
        // (LOGGED IN WITHOUT ITS KEYS: said, and read, before the page loads again.)
        const told = !a?.keysLost ? null : theme.ask(null, { only: true, ok: "Continue", text: "You're logged in, but your account's keys can't be found on the network right now. Until they are, private spaces won't open here and nothing can be saved. If you're logged in on another device, open Craftworks there and leave it open for a few minutes. This device then finishes by itself." });
        // (Who asked for the login loads the page again, at once: what the journal owes goes over with it.)
        life.carry();
        told ? told.then(() => resolve(s)) : resolve(s);
      };
      // BUSY: while a step runs (making the account, joining, logging in), nothing in the dialog can be pressed — not
      // even ✕: closing half-way would leave a member made and a session open behind a closed dialog.
      let busy = false;
      const hold = on => {
        busy = on;
        for (const x of box.querySelectorAll("button, input, textarea")) x.disabled = on;
        box.classList.toggle("busy", on);
      };
      const shut = () => {
        if (busy) return;
        removeEventListener("keydown", onKey);
        box.remove();
        resolve(null);
      };
      const onKey = e => (box.isConnected ? e.key === "Escape" && shut() : removeEventListener("keydown", onKey));
      addEventListener("keydown", onKey);
      q(".close").addEventListener("click", shut);
      const why = r =>
        r.choose ? "Go back and choose your account first."
        : r.slow ? "Your node is still loading the new version of your login (a minute, after an update): try again shortly — this did not count as a wrong PIN here."
        : r.wrongPin ? `Wrong PIN for this account.${r.wrongPin.triesLeft == null ? "" : ` ${r.wrongPin.triesLeft} ${r.wrongPin.triesLeft === 1 ? "try" : "tries"} left for it on this node.`}`
        : r.locked ? "Too many wrong PINs for this account: its PIN is locked on this node. Press “Forgot the PIN?” and log in with your recovery words or passphrase: that opens it again."
        : r.unreadable ? "That is not an account id. It starts with did:craftec: and is about 56 characters long."
        : r.missing && r.name ? "No account that lets people find it has that name. Enter the account's full id instead."
        : r.missing && r.asked ? "No account with that id was found on the network. Check the id, or try again in a minute."
        : r.missing ? "That account is no longer saved on this node. Press “Forgot the PIN?” to log in with your recovery words or passphrase. This did not count as a wrong PIN."
        : r.error ?? `Refused: ${r.refused}`;
      // THE STEP IT IS AT, from its first moment, with the seconds it has been at it (owner 12-25: "Working…" and nothing else
      // for 3 minutes; 2027-01-02: every wait says its exact step). `tell`: by who runs it; an account being opened says
      // its own (`lifecycle`); and a node that does not answer is said after it.
      const stepsIn = form => {
        let at = form === device ? "Asking your node to check your PIN" : "Starting";
        let was = null, since = 0;
        const line = () => {
          const keys = /^Getting your account's keys/.test(at) && life.procs?.().find(p => p.machine === "account" && p.s === "doing")?.text;
          const now = auth.identity.here?.() === false ? FETCHING : (keys || at).replace(/…$/, "");
          if (now !== was) [was, since] = [now, performance.now()];
          const s = Math.round((performance.now() - since) / 1000);
          const down = theme.nodeDown?.();
          say(form, `${now}${s >= 2 ? ` (${s} s)` : "…"}${down ? `. ${down}` : ""}`);
        };
        line();
        return { tell: what => ((at = what), line()), clock: ctx.every(box, 1000, line) };
      };
      const on = (form, run, { free = false } = {}) =>
        form.addEventListener("submit", async e => {
          e.preventDefault();
          // (Every submit said, and one turned away while another runs — 10-31, k88: "Next" left the dialog as it was and
          // nothing said whether it was even taken.)
          ctx.log("login", { what: `${form.className || "form"}: submitted${busy ? " — turned away: another is still working" : ""}` });
          if (busy) return;
          // (`free`: a step that changes nothing — a lookup — holds only its own button; an answer that comes after the
          // person went elsewhere in the dialog, or closed it, is dropped.)
          const was = moves;
          const go = form.querySelector("button:not(.swap)");
          free ? (go.disabled = true) : hold(true);
          let r;
          const { tell, clock } = stepsIn(form);
          try {
            r = await run(tell).catch(err => ({ error: ctx.say(err) }));
          } finally {
            clock();
            free ? (go.disabled = false) : hold(false);
          }
          ctx.log("login", { what: `${form.className || "form"}: ${r?.unlocked ? "logged in" : r ? `said: ${why(r)}` : "next step shown"}` });
          if (free && was !== moves) return;
          if (r?.unlocked) return done(r);
          if (!r) return;
          say(form, why(r), true);
          if (r.wrongPin) (form.pin.select(), form.pin.focus());
        });

      // ONE SCREEN AT A TIME of the Log in tab; `moves` counts the changes (what a lookup under way is checked against).
      let moves = 0;
      const show = name => {
        moves += 1;
        for (const s of box.querySelectorAll("[data-screen]")) s.hidden = s.dataset.screen !== name;
        if (q(`[data-screen=${name}] .said`)) say(q(`[data-screen=${name}]`), "");
        focusIn(q(`[data-screen=${name}]`));
      };
      // AN ACCOUNT AS SHOWN HERE: its mark and its name, by its id until its card is read.
      const directory = ctx.optional("login: directory", ctx.require("directory"), () => null);
      const nameOf = did => directory.then(d => ctx.optional("login: a name", d?.name(did), () => null));
      const draw = (el, did, name) => el.replaceChildren(theme.face(name, did, { size: 34 }), theme.h("span", { className: "n", title: did }, theme.named(name)));
      const person = (el, did, { read = true } = {}) => {
        const known = names.get(did);
        draw(el, did, known ?? `#${did.replace(/^did:craftec:/, "").slice(0, 6)}`);
        if (read && !known) ctx.background("login: a name", nameOf(did).then(n => n && (names.set(did, n), el.dataset.did === did && draw(el, did, n))));
        el.dataset.did = did;
      };
      const names = new Map(); // did → the name shown

      // 1. THE ACCOUNTS ON THIS NODE (by the build holding each — `auth.accounts`), as they become known: this build's at
      // once, an update's from the earlier builds after. Added at the end, never moved: a row is not pulled from under a
      // finger. A row's NAME is read once the row is in view (a test node lists 100+).
      const pick = q(".pick");
      const list = pick.querySelector(".accounts");
      const saved = new Set();
      const inView = new IntersectionObserver(es => {
        for (const e of es) if (e.isIntersecting) (inView.unobserve(e.target), person(e.target, e.target.dataset.did));
      }, { root: list });
      const add = accounts => {
        for (const { did } of accounts) {
          if (saved.has(did)) continue;
          saved.add(did);
          const b = theme.h("button", { type: "button", onclick: () => choose(did) });
          person(b, did, { read: false });
          list.append(b);
          inView.observe(b);
          if (saved.size === 1 && !pick.hidden && document.activeElement?.closest?.(".auth-dialog") == null) b.focus();
        }
        q("form.find .back").hidden = !saved.size;
      };
      // The one whose PIN is asked: a did, or null — "from an earlier version" (a build that cannot say whom it holds).
      let chosen = null;
      const device = q("form.device");
      const choose = (did, said = "") => {
        chosen = did;
        const whom = device.querySelector(".whom");
        whom.hidden = !did;
        device.querySelector(".older").hidden = !!did;
        device.querySelector(".forgot").hidden = !did;
        device.querySelector("[data-to=pick]").textContent = saved.size ? "Choose another account" : "Back";
        device.querySelector("[data-to=pick]").dataset.to = saved.size ? "pick" : "find";
        if (did) person(whom, did);
        device.reset();
        show("device");
        say(device, said);
      };
      q("form.find .old").addEventListener("click", () => choose(null));
      ctx.background("login: accounts", (async () => {
        // (An earlier version slow to answer is asked again, up to a few minutes: said, the ones found shown meanwhile.)
        const looking = pick.querySelector(".looking");
        const LOOKING = looking.textContent;
        // (And the way in that needs nothing of it, 28 Dec 2026: one cut off at every ask may never answer, and an account
        // it alone holds is then on no list.)
        const byWords = pick.querySelector(".by-words");
        // (A first visit: the login build is still on its way to this node.)
        if (auth.identity.here?.() === false) looking.textContent = `${FETCHING}. This happens once, and can take a minute on a slow connection.`;
        auth.identity.whenHere?.(() => (looking.textContent = LOOKING));
        const slow = setTimeout(() => {
          if (auth.identity.here?.() === false) return;
          looking.textContent = "Still looking. An earlier version of Craftworks on this node is slow to answer. If your account isn't listed, you don't have to wait: log in with your recovery words.";
          byWords.hidden = false;
        }, 15000);
        const all = await ctx.optional("login: auth.accounts", auth.accounts(add), () => []);
        clearTimeout(slow);
        add(all);
        looking.hidden = byWords.hidden = !auth.unread();
        looking.textContent = "An earlier version of Craftworks on this node did not answer, so an account may be missing here. Reload the page to look again, or log in to it with its recovery words.";
        q("form.find .old").hidden = !auth.unnamed();
        ctx.log("login", { what: `${all.length} account(s) listed` });
        // NONE SAVED HERE: the next step is the only one (unless they went on already).
        pick.dataset.read = "1";
        // (Not while an earlier version has not answered: the note says one may be here.)
        if (!saved.size && !pick.hidden && !auth.unread()) show("find");
      })());
      on(device, async tell => auth.unlock(device.pin.value, chosen, { another: !chosen && saved.size > 0, tell }));

      // 2. AN ACCOUNT NOT SAVED HERE: found by its id, shown, then its proof — its passphrase where it set one, else its
      // words. (`found`: null — the words alone, which name their account themselves.)
      let found = null;
      const find = q("form.find");
      const words = q("form.words");
      const pass = q("form.pass");
      const prove = (f, to) => {
        found = f;
        for (const form of [words, pass]) {
          form.reset();
          form.querySelector(".whom").hidden = !f;
          if (f) person(form.querySelector(".whom"), f.did);
        }
        words.querySelector("[data-to=pass]").hidden = !f?.passphrase;
        show(to);
      };
      on(find, async tell => {
        const was = moves;
        const f = await (await ctx.require("recovery")).find(find.id.value, tell);
        if (!f.did) return { ...f, asked: true };
        if (was !== moves || !box.isConnected) return null;
        if (f.handle) names.set(f.did, `${f.handle}#${f.did.replace(/^did:craftec:/, "").slice(0, 6)}`);
        // (Already saved here: its PIN is enough.)
        if (saved.has(f.did)) choose(f.did, "This account is already saved on this node.");
        else prove(f, f.passphrase ? "pass" : "words");
        return null;
      }, { free: true });
      // THE PIN FORGOTTEN (or locked): the same proof for the account picked; whether it has a passphrase is read behind.
      device.querySelector(".forgot").addEventListener("click", () => {
        const did = chosen;
        prove({ did, passphrase: false }, "words");
        const mine = found;
        ctx.background("login: a passphrase", ctx.require("recovery").then(r => r.find(did)).then(f => {
          if (f.passphrase && found === mine) ((found.passphrase = true), (words.querySelector("[data-to=pass]").hidden = false));
        }));
      });
      for (const b of box.querySelectorAll("button.swap[data-to]")) {
        b.addEventListener("click", () => {
          const from = b.closest("[data-screen]").dataset.screen;
          if (["find", "pick"].includes(from) && b.dataset.to === "words") return prove(null, "words");
          show(b.dataset.to);
        });
      }
      const join = async (form, entropy, tell) => {
        if (form.pin.value !== form.again.value) return { error: "The two PINs differ." };
        return auth.join(await entropy(), form.pin.value, { did: found?.did ?? null, tell });
      };
      on(words, tell =>
        join(words, () => {
          try {
            return glue.CraftworksCore.entropy_of(words.words.value);
          } catch (e) {
            throw new Error(String(e?.message ?? e));
          }
        }, tell),
      );
      // A PASSPHRASE: the words' entropy out of the account's recovery copy, then as with the words.
      on(pass, tell => join(pass, async () => (await ctx.require("recovery")).open(found.did, pass.passphrase.value, tell), tell));

      // REGISTER: the PIN, then the new words shown once, then the account.
      const register = q("form.register");
      const once = q("form.words-once");
      let fresh = null;
      let own = false;
      register.bring.onchange = () => {
        register.querySelector(".mine").hidden = !register.bring.checked;
        register.mine.required = register.bring.checked;
      };
      on(register, async () => {
        if (register.pin.value !== register.again.value) return { error: "The two PINs differ." };
        // YOUR OWN WORDS: a valid word list, checked free (no account has them) when the account is made.
        if (register.bring.checked) {
          try {
            fresh = glue.CraftworksCore.entropy_of(register.mine.value);
            own = true;
          } catch (e) {
            return { error: String(e) };
          }
        } else if (own) (fresh = null), (own = false);
        // New words, made once per dialog (a retry with another PIN is the same new account): 16 bytes, 12 words.
        fresh ??= crypto.getRandomValues(new Uint8Array(16));
        const list = once.querySelector(".shown");
        list.replaceChildren(...glue.CraftworksCore.words_of(fresh).split(" ").map(w => Object.assign(document.createElement("li"), { textContent: w })));
        register.hidden = true;
        once.hidden = false;
        say(register, "");
        return null;
      });
      on(once, async tell => {
        const r = await auth.join(fresh, register.pin.value, { fresh: true, own, tell });
        if (r.unlocked) {
          once.querySelector(".shown").replaceChildren();
          life.chosenName(register.called.value.trim()); // (put on their card once the account is open: `header`)
        }
        return r;
      });
      box.querySelector(`[data-tab="${tab}"]`).click();
    });
  }

  return { session, enter, buttons };
}
