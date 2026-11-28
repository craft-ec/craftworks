// LOGIN, a component: the dialog — LOGIN | REGISTER — shown when a page needs someone logged in, like any website's,
// and not before. The ways in are the `auth` capability's; this is only their UI.
//
//   const login = await ctx.require("login");
//   const s = await login.session({ tab: "login" | "register" })   // the person; the dialog if nobody is; null if closed
export async function start(ctx) {
  const auth = await ctx.require("auth");
  // Loaded before anyone logs in: after a words login it takes this node into the account's MLS group.
  await ctx.require("keys");
  const { glue } = await ctx.require("node");

  async function session({ tab = "login" } = {}) {
    return (await auth.check.strict()) ?? dialog(tab);
  }
  // A GUEST tried what needs someone logged in (`space.loginNeeded`): the dialog, once at a time; logged in, the page
  // starts again (as at Log out: nothing made for the guest reaches the session).
  let asking = null;
  addEventListener("craftworks:login-needed", () => {
    asking ??= ctx.background("login: async", (async () => (await auth.check.strict()) ?? dialog("login"))().then(s => s && location.reload())).finally(() => (asking = null));
  });

  // ONE DIALOG at a time, whichever path asks (`session`, a guest's login-needed): a second asker is given the one open
  // (10-31, remove-control-bk: two dialogs on one page, each with its own Register tab).
  let open = null;
  function dialog(tab) {
    return (open ??= dialogOnce(tab).finally(() => (open = null)));
  }
  function dialogOnce(tab) {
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
          .auth-dialog [data-panel] { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
          .auth-dialog .accounts { display: grid; max-height: min(12em, 30dvh); overflow-y: auto; overscroll-behavior: contain; }
          .auth-dialog .tabs { display: flex; gap: .5em; }
          .auth-dialog .tabs button { border: 0; background: none; cursor: pointer; padding: var(--cw-space-1) var(--cw-space-2); border-radius: var(--cw-radius-sm); }
          .auth-dialog .tabs button:hover { background: var(--cw-hover); }
          .auth-dialog .close { margin-left: auto; }
          .auth-dialog .tabs button[aria-selected="true"] { font-weight: 600; box-shadow: inset 0 -2px var(--cw-accent); }
          .auth-dialog form { display: grid; gap: .5em; }
                    .auth-dialog input:not([type="checkbox"]), .auth-dialog textarea { padding: .4em; }
          .auth-dialog form > button:not(.swap) { background: var(--cw-accent); color: var(--cw-accent-fg); border: 0; border-radius: var(--cw-radius-sm); padding: var(--cw-space-2); cursor: pointer; }
          .auth-dialog .swap { border: 0; background: none; color: var(--cw-accent); cursor: pointer; padding: 0; justify-self: start; }
          .auth-dialog .said { min-height: 1.2em; font-size: var(--cw-text-sm); margin: 0; }
          .auth-dialog.busy .card { cursor: progress; }
          .auth-dialog .note { font-size: var(--cw-text-sm); color: var(--cw-muted); margin: 0; }
        }</style>
        <div class="card">
          <div class="tabs" role="tablist">
            <button type="button" role="tab" data-tab="login" aria-selected="true">Login</button>
            <button type="button" role="tab" data-tab="register" aria-selected="false">Register</button>
            <button type="button" class="close" aria-label="Close">✕</button>
          </div>
          <div data-panel="login">
            <form class="device">
              <strong>Log in with this node</strong>
              <div class="accounts" role="radiogroup" aria-label="Your account"></div>
              <label>PIN <input name="pin" type="password" inputmode="numeric" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said"></p>
              <button type="button" class="swap" data-to="words">Use recovery words instead</button>
              <button type="button" class="swap" data-to="pass">Use a passphrase instead</button>
            </form>
            <form class="words" hidden>
              <strong>Log in with recovery words</strong>
              <p class="note">On any node: your words open your account, and this node joins it with its own PIN.</p>
              <label>Your 12 or 24 words <textarea name="words" rows="3" autocomplete="off" spellcheck="false" required></textarea></label>
              <label>Create a PIN (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said"></p>
              <button type="button" class="swap" data-to="device">Back to PIN</button>
            </form>
            <form class="pass" hidden>
              <strong>Log in with your passphrase</strong>
              <p class="note">On a new node, without your words: your account's id and the passphrase you set (Account → Security).</p>
              <label>Your account's id <input name="id" autocomplete="off" spellcheck="false" placeholder="did:craftec:…" required></label>
              <label>Passphrase <input name="passphrase" type="password" autocomplete="off" required></label>
              <label>Create a PIN (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <button>Log in</button>
              <p class="said"></p>
              <button type="button" class="swap" data-to="device">Back to PIN</button>
            </form>
          </div>
          <div data-panel="register" hidden>
            <form class="register">
              <strong>Register with this node</strong>
              <label>Create a PIN (6 or more) <input name="pin" type="password" minlength="6" autocomplete="off" required></label>
              <label>Confirm the PIN <input name="again" type="password" minlength="6" autocomplete="off" required></label>
              <label><input type="checkbox" name="bring"> I bring my own recovery words</label>
              <label class="mine" hidden>Your 12 or 24 words (a valid word list: its last word is a checksum)
                <textarea name="mine" rows="3" autocomplete="off" spellcheck="false"></textarea></label>
              <button>Next</button>
              <p class="said"></p>
            </form>
            <form class="words-once" hidden>
              <strong>Your recovery words</strong>
              <p class="note">Write these down and keep them offline. They are your account: with them you log in on any
              node and get your account back. They are shown only now; no node keeps them.</p>
              <ol class="shown" style="columns:3;font-family:monospace"></ol>
              <label><input type="checkbox" name="kept" required> I have written them down</label>
              <button>Create my account</button>
              <p class="said"></p>
            </form>
          </div>
        </div>`;
      document.body.append(box);
      const q = s => box.querySelector(s);
      const say = (f, t) => (f.querySelector(".said").textContent = t);
      for (const t of box.querySelectorAll("[data-tab]")) {
        t.addEventListener("click", () => {
          for (const u of box.querySelectorAll("[data-tab]")) u.setAttribute("aria-selected", String(u === t));
          for (const p of box.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== t.dataset.tab;
          box.querySelector(`[data-panel="${t.dataset.tab}"] input`).focus();
        });
      }
      const done = a => {
        box.remove();
        resolve(auth.accept(a));
      };
      // BUSY: while a step runs (making the account, joining, logging in), nothing in the dialog can be pressed — not
      // even ✕: closing half-way would leave a member made and a session open behind a closed dialog.
      let busy = false;
      const hold = on => {
        busy = on;
        for (const x of box.querySelectorAll("button, input, textarea")) x.disabled = on;
        box.classList.toggle("busy", on);
      };
      q(".close").addEventListener("click", () => {
        if (busy) return;
        box.remove();
        resolve(null);
      });
      const why = r =>
        r.choose ? "Choose your account above, then log in."
        : r.slow ? "Your node is still loading the new version of your login (a minute, after an update): try again shortly — this did not count as a wrong PIN here."
        : r.wrongPin ? `Wrong PIN. ${r.wrongPin.triesLeft} tries left on this node.`
        : r.locked ? "Too many wrong PINs: this node is locked. Log in with your recovery words or your passphrase: that opens it again."
        : r.refused === "PinTaken" ? "That PIN is taken on this node: choose another."
        : r.missing ? "That account is not on this node's login: log in with your recovery words or your passphrase — this did not count as a wrong PIN."
        : r.error ?? `Refused: ${r.refused}`;
      const on = (form, run) =>
        form.addEventListener("submit", async e => {
          e.preventDefault();
          // (Every submit said, and one turned away while another runs — 10-31, k88: "Next" left the dialog as it was and
          // nothing said whether it was even taken.)
          ctx.log("login", { what: `${form.className || "form"}: submitted${busy ? " — turned away: another is still working" : ""}` });
          if (busy) return;
          say(form, "Working…");
          hold(true);
          let r;
          try {
            r = await run().catch(err => ({ error: err?.message ?? String(err) }));
          } finally {
            hold(false);
          }
          ctx.log("login", { what: `${form.className || "form"}: ${r?.unlocked ? "logged in" : r ? `said: ${why(r)}` : "next step shown"}` });
          if (r?.unlocked) return done(r);
          if (r) say(form, why(r));
        });

      // The Login tab's ways — this node's PIN, the recovery words, a passphrase — one at a time.
      for (const b of box.querySelectorAll("button.swap")) {
        b.addEventListener("click", () => {
          for (const f of ["device", "words", "pass"]) q(`form.${f}`).hidden = f !== b.dataset.to;
          q(`form.${b.dataset.to}`).querySelector("textarea, input").focus();
        });
      }
      const device = q("form.device");
      // WHICH ACCOUNT (the accounts on this node, by the build holding each — `auth.accounts`): the PIN goes only to
      // that one's build, never tried against another person's (10-30). "Another account": one from before the builds
      // listed their accounts — the PIN asked of each, as before. PRESELECTED: the account the newest build listing
      // accounts lists alone (`auth.namedOf` — used last on this node); none such, nothing is: the person picks. (No
      // choice is kept: the page has no store — FOUNDATION B7.)
      const picked = () => device.querySelector("input[name=acct]:checked")?.value || null;
      ctx.background("login: accounts", (async () => {
        const list = await ctx.optional("login: auth.accounts", auth.accounts(), () => []);
        if (!list.length) return;
        const directory = await ctx.optional("login: directory", ctx.require("directory"), () => null);
        const preset = auth.namedOf(list);
        const choice = (value, text) => {
          const l = document.createElement("label");
          // (A pick is required: with none preselected, the form does not send a PIN with no account.)
          const i = Object.assign(document.createElement("input"), { type: "radio", name: "acct", value, checked: value === preset, required: true });
          l.append(i, ` ${text}`);
          return l;
        };
        const named = list.map(a => choice(a.did, directory?.shown?.(a.did) || `${a.did.slice(12, 20)}…`));
        named.push(choice("", "Another account (from an earlier version)"));
        device.querySelector(".accounts").replaceChildren(...named);
        ctx.log("login", { what: `${list.length} account(s) listed, ${preset ? `${preset.slice(0, 24)}… preselected (the newest build listing accounts lists it alone)` : "none preselected: the person picks"}` });
      })());
      on(device, async () => {
        // ("Another account" picked: the PIN is not named from the lists — `auth.unlock`; none drawn yet: it is.)
        const another = device.querySelector("input[name=acct]:checked")?.value === "";
        return auth.unlock(device.pin.value, picked(), { another });
      });

      const words = q("form.words");
      on(words, async () => {
        if (words.pin.value !== words.again.value) return { error: "The two PINs differ." };
        let entropy;
        try {
          entropy = glue.CraftworksCore.entropy_of(words.words.value);
        } catch (e) {
          return { error: String(e) };
        }
        return auth.join(entropy, words.pin.value);
      });

      // A PASSPHRASE: the words' entropy out of the account's recovery copy, then as with the words.
      const pass = q("form.pass");
      on(pass, async () => {
        if (pass.pin.value !== pass.again.value) return { error: "The two PINs differ." };
        const entropy = await (await ctx.require("recovery")).open(pass.id.value, pass.passphrase.value);
        return auth.join(entropy, pass.pin.value);
      });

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
      on(once, async () => {
        const r = await auth.join(fresh, register.pin.value, { fresh: true, own });
        if (r.unlocked) once.querySelector(".shown").replaceChildren();
        if (r.refused === "PinTaken") {
          once.hidden = true;
          register.hidden = false;
          say(register, "That PIN is taken on this node: choose another.");
          return null;
        }
        return r;
      });
      box.querySelector(`[data-tab="${tab}"]`).click();
    });
  }

  return { session };
}
