// BUILDER DRAW, a part of `builder-editor`: THE PAGE AS IT IS NOW, drawn on the canvas in a shadow tree of its own — by
// `site-build`, as the published one is — at a computer's, a tablet's or a phone's width, made to fit the room there is.
const CANVAS = `[contenteditable]{outline:none;cursor:text;white-space:pre-wrap}.root:not(.view) *{-webkit-user-drag:none;animation:none!important}.root:not(.view) :not([contenteditable],[contenteditable] *){user-select:none}.root:not(.view) .box:empty{min-height:70px;outline:1px dashed currentColor;outline-offset:-1px}.slot{display:grid;place-items:center;min-height:220px;margin:10px;border:2px dashed #7a7a7a80;border-radius:12px;opacity:.7;font:500 20px/1.4 system-ui,sans-serif}.view .slot{display:none}`;
const WIDTH = { s: 1200, t: 820, p: 390 };
export const start = async ctx => {
  const B = await ctx.require("site-build");
  return our => {
    const { $, root, shadow, page, viewing } = our;
    // ── DRAWING ──
    function draw(panels = true) {
      const { site } = our;
      const p = page();
      const c = B.css(site, p, "@container");
      const foot = document.createElement("footer");
      foot.attachShadow({ mode: "closed" }).innerHTML = B.credit(site).inside;
      shadow.innerHTML = `<style>:host{display:block}.root{container-type:inline-size;contain:layout paint style inline-size;min-height:700px;${c.vars};font-family:var(--font-text);line-height:1.55;font-size:16px;background:var(--c-bg);color:var(--c-ink);${c.page}}${c.text}${CANVAS}</style><div class="root${viewing() ? " view" : ""}">${p.kids.map(k => B.html(k, site, p, false)).join("")}</div>`;
      shadow.querySelector(".root").append(foot);
      fit();
      $("[data-do=undo]").disabled = !our.past.length;
      $("[data-do=redo]").disabled = !our.future.length;
      const one = (q, n = q.name) => `<option value="${B.esc(q.id)}"${q.id === p.id ? " selected" : ""}>${B.esc(n)}</option>`;
      $(".pages").innerHTML = B.inOrder(site).map(({ p: q, d }) => one(q, "\u2003".repeat(d) + q.name)).join("") + (p.list ? one(p) : "") + `<optgroup label="What pages start from">${[site.master, ...site.layouts].map(l => one(l)).join("")}</optgroup>`;
      root.querySelectorAll(".bps button").forEach(b => b.setAttribute("aria-pressed", b.dataset.bp === our.bp));
      if (panels) our.left(), our.right();
    }
    function fit() {
      const stage = $(".stage");
      const room = stage.clientWidth - (viewing() ? 0 : innerWidth < 900 ? 20 : 40);
      const w = viewing() && our.bp === "s" ? Math.max(room, 1000) : WIDTH[our.bp];
      our.zoom = Math.min(1, room / w);
      const canvas = $(".canvas");
      Object.assign(canvas.style, { width: `${w}px`, transform: `scale(${our.zoom})` });
      Object.assign($(".wrap").style, { width: `${w * our.zoom}px`, height: `${canvas.offsetHeight * our.zoom}px` });
      our.over();
    }
    Object.assign(our, { draw, fit });
  };
};
