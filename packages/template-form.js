// TEMPLATE FORM, a component: WHAT ITS MAKER SAYS OF A TEMPLATE, changed — its name, what it is for, its tags. The same form
// in Templates and wherever its ⋯ menu is (a listed website's too: its name is the site's own); what is in the template is changed in the app it is for, who sees it in Share.
//
//   host.append((await ctx.require("template-form")).form({ item, back, title, cancel, done, more: [elements] }))
export async function start(ctx) {
  const [theme, items, publisher] = await Promise.all(["theme", "items", "publisher"].map(n => ctx.require(n)));
  const { h, field } = theme;
  function form({ item, back = null, title = null, cancel, done, more = [] }) {
    const name = h("input", { maxLength: 120, required: true, value: item.title ?? "" });
    const about = h("textarea", { rows: 4, maxLength: 2000, value: item.body ?? "", placeholder: "What it is good for" });
    const tags = publisher.tagFields(items.tagsOf(item), { text: () => about.value, domain: item.kind });
    const said = h("p", { className: "said", role: "alert", hidden: true });
    const go = h("button", { className: "cw-btn primary go", textContent: "Save" });
    const run = theme.action(go, () => items.editItem(item.ref, about.value.trim(), { title: name.value.trim(), meta: { ...(item.meta ?? {}), tags: tags.value() } }), { busy: "Saving…", done: "Saved ✓" });
    return theme.make({
      back, title, parts: [...(item.kind === "website" ? [] : [field("Name", name)]), field("About it", about), field("Tags", tags.el), ...more], go, cancel, said,
      submit: () => ((said.hidden = true), run().then(done, async e => ((said.textContent = (await ctx.say(e)) ?? ""), (said.hidden = false)))),
    });
  }
  return { form };
}
