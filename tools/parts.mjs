// A PACKAGE IN PARTS (docs/CODE-GUIDE.md, "A package in several files"), as a test loads it: the package asks for its
// parts by name through `ctx.require`, so a test's own `require` hands them over, the real ones.
//
//   require: async name => (await part(name, ctx)) ?? …
const PARTS = new Set(["identity-keys", "lifecycle-machines", "lifecycle-journal", "storage-keys", "storage-tail", "storage-writers", "storage-merged",
  "items-rooms", "items-counts", "items-read", "items-feed", "items-yours", "items-front", "items-one", "items-write", "items-answers",
  "builder-save", "builder-draw", "builder-tree", "builder-canvas", "builder-left", "builder-right", "builder-insert", "builder-master", "builder-do", "builder-publish", "builder-versions", "builder-agent", "builder-templates", "builder-file",
  "files-pieces", "files-notes", "node-line", "node-waits", "files-mend", "media-parts", "river-program"]);
export const part = async (name, ctx) => (PARTS.has(name) ? (await import(new URL(`../packages/${name}.js`, import.meta.url).href)).start(ctx) : undefined);
