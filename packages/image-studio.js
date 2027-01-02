// IMAGE STUDIO, a capability: the ONE way an image is uploaded, from any app (an editor's 🖼, a 📎, Drive, and the
// Images app to come) — as `video-studio` is for videos and audio: put (`files`) with its THUMBNAIL (at most 320 px,
// WebP, kept in the reference: what every list and cover shows). `kinds` names it the image domain's maker.
//
//   const studio = await ctx.require("image-studio");
//   const ref = await studio.make(file, { space, public, app, onProgress })   // the image's reference, with `preview`,
//                                                                             // `width` and `height`
//   await studio.shapeOf(ref)                                                 // { width, height }: its proportions, or null
//   await studio.ready(url)                                                   // an <img> that can be drawn at once
//   await studio.thumbnail(file)                                              // a data: URL, or null
export async function start(ctx) {
  const files = await ctx.require("files");

  const thumbnail = async file => (await look(file)).preview;
  // Its preview, and its own size (so a page keeps its place before it is read).
  async function look(file) {
    const size = {};
    try {
      const bmp = await createImageBitmap(file);
      Object.assign(size, { width: bmp.width, height: bmp.height });
      const s = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
      const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(bmp.width * s)), height: Math.max(1, Math.round(bmp.height * s)) });
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      // (At most 20 KB, a picture full of detail a little coarser for it: it shares its item's row, `attachments.light`.)
      let blob = null;
      for (const q of [0.75, 0.5, 0.25]) if (!blob || blob.size > 20 * 1024) blob = await new Promise(r => c.toBlob(r, "image/webp", q));
      if (!blob || blob.size > 30 * 1024) return { ...size, preview: null };
      const preview = await new Promise(r => {
        const fr = new FileReader();
        fr.onload = () => r(fr.result);
        fr.readAsDataURL(blob);
      });
      return { ...size, preview };
    } catch {
      return { ...size, preview: null };
    }
  }

  // A picture's SHAPE and, where it can be, its size: as its reference says; else (one made before that) as its preview is.
  // `ready`: one that can be drawn at once.
  const ready = async src => {
    const p = Object.assign(new Image(), { src });
    await ctx.optional("image-studio: decode", p.decode(), () => null);
    return p;
  };
  async function shapeOf(ref) {
    if (ref?.width && ref?.height) return { width: ref.width, height: ref.height };
    const p = ref?.preview ? await ready(ref.preview) : null;
    return p?.naturalWidth ? { width: p.naturalWidth, height: p.naturalHeight } : null;
  }

  async function make(file, { space = null, public: pub = false, app = "images", draft = null, inline = true, onProgress = () => {} } = {}) {
    const { preview, ...size } = await look(file);
    // (WHOLE IN ITS ROW only when tiny: an item is one row of at most 64 KiB, and a picture has its preview to show at
    // once — two of 45 KB in one article were refused, 12-24; one of 50 KB alone would be.)
    const up = await files.put(file, { space, public: !!pub, app, inline: inline && file.size <= 8 * 1024, draft, onProgress: p => p.phase !== "reading" && onProgress({ stage: "uploading", slow: !!p.slow, done: p.done, size: p.size, p: p.done / Math.max(1, p.size) }) });
    return { ...up, name: file.name, ...size, ...(preview ? { preview } : {}) };
  }
  return { make, thumbnail, shapeOf, ready };
}
