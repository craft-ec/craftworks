# Working on a Builder site

This guide is for an AI agent that a person let into a website they have open in Builder. The person watches the page while you work and can undo each change. They publish; you can't.

A site is one JSON text. Builder makes the pages, the menu, the breadcrumbs, the category and tag pages and the phone version from it. You never write HTML.

- `read` gives the whole site as text.
- `change` takes `edits`, a list of `{ "old", "new" }`: each `old` must be there exactly once, copied from what you read. Several edits in one `change` are one step for Undo. For a new site, give `site`, the whole text, instead.
- If anything is wrong nothing is changed, and you get each place and reason, such as `pages[1].kids[0].s.colour: not a style name`.
- The person may change the site too. If an `old` isn't found, read again.
- Keep every `id`, `item`, `from`, `ref` and `src` you did not mean to change. New things need no `id`, pages, layouts and parts do.

## The text

```json
{
  "craftworks-site": 1,
  "name": "Tea at Nine",
  "colors": [
    { "id": "ink", "name": "Text", "v": "#2b1d14" },
    { "id": "bg", "name": "Page", "v": "#fffaf2" },
    { "id": "main", "name": "Main", "v": "#e9b44c" }
  ],
  "fonts": { "title": "Charter, Georgia, serif", "text": "Inter, system-ui, sans-serif" },
  "css": "",
  "master": { "kids": [
    { "type": "box", "name": "Top bar", "s": { "layout": "row", "justify-content": "space-between", "padding": "18px 6%" }, "kids": [
      { "type": "text", "tag": "p", "text": "Tea at Nine", "s": { "font-weight": "700" } },
      { "type": "menu" }
    ] },
    { "type": "slot" }
  ] },
  "layouts": [ { "id": "layout-standard", "name": "Standard" } ],
  "listing": "layout-standard",
  "pages": [
    { "id": "home", "name": "Home", "layout": "layout-standard", "kids": [
      { "type": "section", "s": { "layout": "stack", "gap": "20px", "padding": "70px 6%" }, "kids": [
        { "type": "text", "tag": "h1", "text": "Tea, every day at nine", "s": { "font-size": "64px" }, "p": { "font-size": "40px" } },
        { "type": "button", "text": "See the teas", "href": "page:teas" }
      ] }
    ] },
    { "id": "teas", "name": "Teas", "layout": "layout-standard", "kids": [] }
  ],
  "pictures": {}
}
```

- `colors`: `ink` (letters) and `bg` (page) are required. Add others. Use one anywhere as `var(--c-main)`.
- `fonts`: families the visitor's device has. Use them as `var(--font-title)` and `var(--font-text)`.
- `master`: what every page has, such as a top bar and a bottom bar. `{ "type": "slot" }`, once and directly in its `kids`, is where each page's own content goes. Its `s` and `css` hold for every page.
- `layouts`: at least one. Each starts from the master and has an `id` that begins with `layout-`, a `name`, and what it changes, in `layers` (below).
- `listing`: the id of the layout that all category and tag pages have. A text with `"from": "listname"` and `{name}` in it shows the page's own name there, or the category's or tag's.
- `parts` (optional): pieces used in several places inside pages: `{ "tea": { "name": "Tea card", "root": { … } } }`, put somewhere with `{ "type": "part", "ref": "tea" }`. `root` is a section or a box. What belongs on every page goes in the master, not here.
- `pictures`: the names of the pictures the site has, for `src`. You can't add one. A name that isn't there shows an empty frame, and the person can choose a picture for it.
- Pages and parts can hold at most 5,000 things. A site can be 3 MB.

## A page

`id` (small letters, digits, `-`), `name`, `layout` (a layout's id) and `kids`, only the page's own content. The first page is the site's front page. Optional: `under` (id of the page above it), `menu: "no"` (leave it out of the menu), `about` (one line shown in lists), `cat` (one category), `tags` (a list, one word each), `s` (only `background-color`, `color`, `color2`), `css`.

## Changing the master's things on one layout or page

A page has everything of its layout, and a layout everything of the master. Change something on the master, and it changes on all of them, except exactly what a layout or a page changed for itself.

To make one of them different, give it `layers`: the full list of what is directly on it, in order. Each thing from the level above is `{ "base": "<its id>" }` with only what differs:

```json
"layers": [
  { "type": "text", "tag": "p", "text": "Closed on Monday" },
  { "base": "n4", "s": { "background-color": "var(--c-main)" } },
  { "base": "n7" }
]
```

- `base` is the `id` you read where the thing was first made: on the master, or in a layout's `layers`.
- To take something away on this page only, use `"s": { "hide": "yes" }`. A style set to `""` is as if it was never set.
- To change something inside a box from above, give the box its `kids`, in the same way.
- Leave `layers` out where nothing differs.

## Things on a page

Each has a `type`. Any of them may have `s`, `t`, `p`, `h`, `css`, `name` (shown in Layers) and `appear` (`rise`, `fade`, `slide` or `grow`, as it comes into view).

| type | also has |
| --- | --- |
| `section` | `kids`. Full width; put these directly on the page |
| `box` | `kids` |
| `text` | `text`, `tag`: `h1`, `h2`, `h3` or `p` |
| `button` | `text`, `href` |
| `image` | `src` (a name in `pictures`), `alt` |
| `shape` | nothing; give it a width, height and background |
| `question` | `q`, `text`. Opens when pressed |
| `table` | `rows`: a list of lists of text; the first row is the heading |
| `menu` | nothing; it fills itself in from the pages |
| `crumbs` | nothing; the way back, such as Home / Guides |
| `about` | nothing; this page's category and tags |
| `pages` | `of`: empty (pages under this one), `all`, `cat-Repairs` or `tag-winter` |
| `slot` | nothing. Only on the master |
| `part` | `ref` |
| `player` | video or song from Craftworks. Never make one by hand; the person inserts it |

In `text`, `question` and `table`: `**bold**`, `*italic*`, `[words](address)`, and a new line as `\n`.
An address is `page:<id>`, `https://…`, `mailto:…` or `tel:…`. Another site on Freenet is `/v1/contract/web/<its address>/`, without `http://` and a node before it, so that it opens on each visitor's own node.

## Styles

`s` is the computer, `t` tablet (1,000 px and under), `p` phone (640 px and under), `h` while the pointer is over it. Write only what differs in `t`, `p` and `h`.
Any CSS property works, one per key, in full: `"font-size": "18px"`. Builder adds these:

- `layout`: `stack`, `row`, `grid` or `free`. Only for sections and boxes.
- `cols`: number of columns in a grid. `span` and `rowspan`, on a thing in the grid: how many it takes.
- In a `free` section, give things `left` and `width` in %, `top` in px, and give the section a `min-height`.
- `shadow`: `soft`, `strong`, `hard` or `none`. `color2`: the background fades into this colour.
- `hide`: `yes`, for example in `p` to leave something out on a phone.
- Tables: `--line`, `--rule`, `--stripe`, `--cell`. Breadcrumb: `--sep`. Tags and page lists: `--chip`.

The phone version makes itself: free sections, rows in sections and grids become one column. Set large titles smaller in `p`.

## What is refused

- Scripts and HTML. Text is shown as text.
- Anything in CSS that loads something: `url(`, `image-set(`, `@import`, `@font-face`, and `\` anywhere in it.
- Keys this guide doesn't name.
