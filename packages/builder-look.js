// BUILDER LOOK, a module: the styles of the website editor (`builder-editor`). The site on the canvas has its own, in a
// shadow tree of its own: neither reaches the other.
export const CSS = `@layer apps {
  .bl > div > .bd { display: grid; height: 100%; box-sizing: border-box; grid-template: auto minmax(0, 1fr) / 264px minmax(0, 1fr) 292px; padding: 0; max-width: none; background: var(--cw-chrome); font-size: var(--cw-text-sm); }
  .bd * { box-sizing: border-box; min-width: 0; }
  .bd > .top { grid-column: 1 / -1; } .bd .wait { margin: 0 var(--cw-space-3) 8px; padding: 9px 12px; border-radius: var(--cw-radius-sm); background: var(--cw-surface); border: 1px solid var(--cw-line); } .bd .wait[hidden] { display: none; }
  .bd header { display: flex; align-items: center; gap: 6px; padding: 7px var(--cw-space-3); }
  .bd header .sp { flex: 1; } .bd header select { max-width: 170px; min-height: 34px; } .bd header button, .bd header a { min-height: 34px; padding: 5px 9px; }
  .bd header .back { display: grid; place-items: center; color: inherit; border-radius: var(--cw-radius-sm); } .bd header .back:hover { background: var(--cw-hover); }
  .bd header .kept { color: var(--cw-muted); font-size: var(--cw-text-xs); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .bd header .kept.bad { color: var(--cw-danger); }
  .bd svg.i { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; display: block; }
  .bd button { padding: 6px 10px; font-weight: 600; } .bd .tools { display: flex; gap: 4px; }
  .bd .seg { display: flex; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); overflow: hidden; background: var(--cw-surface); }
  .bd .seg button { border: 0; border-radius: 0; flex: 1 0 auto; padding: 6px 7px; display: grid; place-items: center; } .bd [aria-pressed=true] { background: var(--cw-accent-soft); color: var(--cw-accent); } .bd .seg.big { margin-bottom: 14px; }
  .bd aside { background: var(--cw-surface); border-top: 1px solid var(--cw-line); overflow: auto; padding: 12px; overscroll-behavior: contain; } .bd .left { border-right: 1px solid var(--cw-line); } .bd .right { border-left: 1px solid var(--cw-line); }
  .bd .tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; margin: -4px -4px 12px; } .bd .tabs button { border: 0; padding: 6px 2px; display: grid; justify-items: center; gap: 3px; font-size: var(--cw-text-xs); }
  .bd h2 { font-size: 1rem; margin: 12px 0 4px; } .bd h3 { font-size: var(--cw-text-sm); margin: 16px 0 8px; font-weight: 650; } .bd h3:first-child { margin-top: 0; }
  .bd .way { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; margin: 0 0 10px; } .bd .way button { border: 0; padding: 3px 5px; font-weight: 500; color: var(--cw-muted); background: none; } .bd .way b { padding: 3px 5px; } .bd .way i { color: var(--cw-muted); font-style: normal; }
  .bd .tiles { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 7px; } .bd .tiles.two { grid-template-columns: 1fr 1fr; }
  .bd .tiles button { display: grid; justify-items: center; gap: 5px; padding: 10px 0; letter-spacing: -0.01em; font-size: var(--cw-text-xs); touch-action: none; overflow-wrap: anywhere; } .bd .tiles svg { color: var(--cw-accent); }
  .bd .row:not(.cw-votes) { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; border: 0; background: none; padding: 6px 7px; font-weight: 500; } .bd .row[aria-current=true] { background: var(--cw-accent-soft); color: var(--cw-accent); font-weight: 650; }
  .bd .row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .bd .row svg { flex: none; } .bd .pair { display: flex; gap: 4px; } .bd .pair > button:not(.row) { border: 0; padding: 4px 7px; font-weight: 500; }
  .bd .drop-before { box-shadow: 0 -2px 0 var(--cw-accent); } .bd .drop-in { box-shadow: inset 0 0 0 2px var(--cw-accent); } .bd .drop-after { box-shadow: 0 2px 0 var(--cw-accent); }
  .bd .f { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; margin-bottom: 7px; } .bd .f > label, .bd .f > span:first-child { color: var(--cw-muted); }
  .bd .f label.scrub { cursor: ew-resize; user-select: none; touch-action: none; } .bd .f.set > label { color: var(--cw-accent); font-weight: 650; }
  .bd :is(aside, dialog) :is(input:not([type=color], [type=checkbox], [type=radio], [type=file]), select, textarea) { width: 100%; padding: 6px 8px; min-height: 32px; } .bd textarea { resize: vertical; } .bd textarea.code { font-family: var(--cw-font-mono); font-size: var(--cw-text-xs); }
  .bd input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .bd .four { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; } .bd .four input { padding: 5px 3px; text-align: center; } .bd .four small { text-align: center; color: var(--cw-muted); }
  .bd .sw { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; } .bd .sw button { width: 25px; height: 25px; padding: 0; border-radius: 50%; border: 1px solid var(--cw-line); } .bd .sw button.none { border-radius: 6px; }
  .bd .sw [aria-pressed=true] { outline: 2px solid var(--cw-accent); outline-offset: 2px; } .bd .sw input[type=color] { width: 32px; height: 27px; padding: 0; border-radius: 6px; } .bd .sw button.pic { width: 46px; height: 36px; border-radius: 6px; background-size: cover; background-position: center; }
  .bd .note { color: var(--cw-muted); margin: 6px 0; } .bd .note.new { color: var(--cw-fg); background: var(--cw-selected); padding: 8px 10px; border-radius: var(--cw-radius-sm); } .bd .acts { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 12px; } .bd .acts button { padding: 5px 9px; } .bd .wide { width: 100%; }
  .bd .stage { position: relative; overflow: auto; background: var(--cw-bg-sunken); border-top: 1px solid var(--cw-line); padding: 20px; overscroll-behavior: contain; } .bd .wrap { position: relative; margin: 0 auto; }
  .bd .canvas { transform-origin: 0 0; background: #fff; box-shadow: var(--cw-shadow-lg); color-scheme: light; }
  .bd .over { position: absolute; inset: 0; pointer-events: none; z-index: 2; } .bd .over > * { position: absolute; } .bd .sel { outline: 2px solid var(--cw-accent); } .bd .hov { outline: 1.5px dashed var(--cw-accent); }
  .bd .over .tag { background: var(--cw-accent); color: var(--cw-accent-fg); font-size: var(--cw-text-xs); font-weight: 650; border-radius: 5px; padding: 2px 7px; white-space: nowrap; translate: 0 -100%; } .bd .over .tag.in { translate: 0 0; }
  .bd .hd { width: 12px; height: 12px; margin: -6px; border-radius: 50%; background: #fff; border: 2px solid var(--cw-accent); pointer-events: auto; touch-action: none; } .bd :is(.line, .guide) { background: #e0218a; border-radius: 2px; }
  .bd .ghost { position: fixed; z-index: 30; pointer-events: none; background: var(--cw-accent); color: var(--cw-accent-fg); border-radius: 7px; padding: 6px 11px; font-weight: 650; }
  .bd .agent { position: fixed; left: 50%; translate: -50% 0; bottom: 16px; z-index: 12; display: flex; align-items: center; gap: 8px; background: var(--cw-fg); color: var(--cw-bg); border-radius: 12px; padding: 8px 10px 8px 16px; font-weight: 600; max-width: calc(100% - 20px); box-shadow: var(--cw-shadow-lg); } .bd .agent button { padding: 5px 10px; white-space: nowrap; }
  .bd dialog { max-width: 500px; width: calc(100% - 32px); padding: 22px 24px; } .bd dialog h2 { margin: 0 0 10px; font-size: var(--cw-text-xl); } .bd dialog p { margin: 0 0 10px; } .bd dialog .acts { margin: 14px 0 0; } .bd dialog .acts button, .bd dialog .acts a { padding: 7px 14px; }
  .bd dialog code { display: block; overflow-wrap: anywhere; background: var(--cw-chrome); border-radius: var(--cw-radius-sm); padding: 8px 10px; margin: 0 0 10px; user-select: all; } .bd dialog .bad { color: var(--cw-danger); } .bd dialog progress { width: 100%; }
  .bd .row.place { border: 1px dashed var(--cw-line); border-radius: var(--cw-radius-sm); color: var(--cw-muted); font-size: var(--cw-text-xs); margin: 3px 0; } .bd .row .badge { margin-left: auto; flex: none; font-size: 11px; font-weight: 500; color: var(--cw-muted); } .bd .row .badge.own { color: var(--cw-accent); font-weight: 650; } .bd .pair.off .row > span:first-child { opacity: .5; text-decoration: line-through; }
  .bd .whence { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 8px 10px; margin: 0 0 10px; } .bd .whence .acts { margin: 6px 0 0; }
  .bd .tick { display: flex; gap: 8px; align-items: baseline; font-weight: 600; margin-top: 12px; }
  .bd .choices { display: grid; gap: 6px; margin: 0 0 12px; } .bd .choice { display: flex; gap: 10px; align-items: baseline; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 8px 12px; cursor: pointer; } .bd .choice:has(:checked) { border-color: var(--cw-accent); background: var(--cw-accent-soft); }
  .bd .choice > input, .bd .tick > input, .bd .ver .pair > button { flex: none; } .bd .choice span { display: grid; gap: 1px; } .bd .choice small { color: var(--cw-muted); } .bd dialog :is(.new, .forever)[hidden] { display: none; } .bd dialog .forever { border: 1px solid var(--cw-danger); border-radius: var(--cw-radius-sm); padding: 10px 12px; margin: 0 0 12px; } .bd dialog .forever .tick { margin: 0; }
  .bd .ver { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); padding: 10px 12px; margin: 0 0 8px; } .bd .ver .pair { align-items: center; gap: 8px; } .bd .ver .vname { font-weight: 600; } .bd .ver .acts { margin: 0; } .bd .ver .pair > button { border: 1px solid var(--cw-line); padding: 6px 10px; font-weight: 600; } .bd .ver code { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 6px 10px; font-size: var(--cw-text-xs); } .bd .ver .badge { color: var(--cw-accent); flex: none; } .bd a.row { color: inherit; text-decoration: none; }
  .bd dialog:has(.from) { max-width: 860px; } .bd dialog .from { max-height: 62vh; overflow: auto; } .bd dialog .cw-make { display: grid; gap: 14px; } .bd dialog .cw-make .note { margin: 0; } .bd dialog .from .cw-templates > button { padding: 0; }
  .bd .sheets { display: none; }
  .bl > div > .bd.view { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); } .bd.view :is(aside, .over, .edit, .agent) { display: none !important; } .bd.view .stage { padding: 0; }
  @media (max-width: 900px) {
    .bl > div > .bd, .bl > div > .bd.view { grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr); }
    .bd aside { position: fixed; left: 0; right: 0; bottom: 52px; height: 46vh; z-index: 9; display: none; border: 0; border-top: 1px solid var(--cw-line); box-shadow: 0 -8px 30px #0002; } .bd.l .left, .bd.r .right { display: block; }
    .bd .sheets { display: flex; gap: 8px; padding: 6px 10px; background: var(--cw-surface); border-top: 1px solid var(--cw-line); } .bd .sheets button { flex: 1; min-height: 40px; } .bd .stage { padding: 10px; } .bd .agent { bottom: 64px; }
    .bd header { gap: 4px; padding: 6px 8px; } .bd header .kept { display: none; } .bd header select { max-width: 92px; } .bd header button { padding: 5px 6px; } .bd .seg { flex: none; } .bd .hd { width: 20px; height: 20px; margin: -10px; }
  }
  /* (A phone: what the page is and Publish above; undo, how it is saved and the sizes below.) */
  @media (max-width: 640px) {
    .bd header { flex-wrap: wrap; } .bd header select { flex: 1; min-width: 0; max-width: none; } .bd header > [data-do] { order: 1; padding: 5px 10px; }
    .bd header .sp { order: 2; flex: 0 0 100%; } .bd header .tools { order: 3; } .bd header .kept { order: 4; display: block; flex: 1; text-align: center; } .bd header .bps { order: 5; }
    .bd.view header .sp { display: none; }
  }
}`;
