// STEP WORDS, a service: what the page asks of the node, in a person's words (onlyabrak, 2027-01-02: "State exactly what are the
// steps it is doing for all progress and process": a film's upload stood at "Reading the file 0%" while the node had not
// answered for minutes, and nothing on the page said so). One list, for `steps` and for a failure's own words (`fault.say`).
//
//   const words = await ctx.require("step-words");
//   words.asked("reading x3b1f…-posts", { space })   // "this space's posts" | null: nothing a person waits for
//   words.part("media-browse")                       // "the pages of Audio and Video": a part of the app, by what it is for
//
// Nothing of what is in it is ever said: a table by what it holds, a space as "this space" or "another space".
const SPACE = /^x([0-9a-f]{12})-(?:pub-)?(.+)$/;

// A table, by what it holds.
const TABLES = {
  posts: "posts", journal: "your private items", channels: "channels", acts: "members and settings", members: "members", about: "the description",
  files: "the list of files", card: "a person's name and picture", people: "the people you follow and your friends", tags: "your labels", installed: "your apps",
  spaces: "your list of spaces", blog: "a blog's settings", mailbox: "your mail", spacemail: "a space's mail", pins: "your pins and preferences",
  reads: "what you have read", drafts: "your drafts", uploads: "your uploads", uploaded: "your uploads", encodes: "the videos still being made", unsent: "what is still to be sent",
  yours: "the list of what you made", reported: "your reports", reports: "your reports", support: "your reports", home: "your Home", front: "the front page", catalogued: "the public lists of songs, films and books", vouches: "who vouches for whom", keypacks: "your devices' keys", mls: "your spaces' keys",
  asks: "requests to join", asked: "what you asked to join", river: "your River rooms", "river-sent": "what you sent to River rooms", appdata: "the app's own data",
  tables: "the index of the lists", log: "members and keys", messages: "messages", sites: "your websites", saved: "what you saved", usage: "how often things were opened", departed: "who left",
};
// (A space's own, said as its: "this space's posts".)
const ITS = new Set(["posts", "channels", "acts", "members", "about", "files", "departed", "log", "messages"]);

export async function start() {
  function table(name, { space = null } = {}) {
    const [, id, own] = SPACE.exec(name) ?? [];
    const base = own ?? name;
    if (/^doc-/.test(base)) return "the document";
    if (/^(moves|log)-/.test(base)) return null; // (the page's own journal: nobody waits for it)
    const what = TABLES[base];
    if (!id) return what ?? `your list “${base.slice(0, 24)}”`;
    const whose = space && String(space).startsWith(id) ? "this space" : "another space";
    if (ITS.has(base)) return `${whose}'s ${what.replace(/^the /, "")}`;
    return what ? `${what}, in ${whose}` : /^c[0-9a-z]/.test(base) ? `${whose}'s messages` : `${whose}'s list “${base.slice(0, 24)}”`;
  }
  // THE QUESTIONS, by the words their asker gives them (`node.ask`'s label), the first that fits. Null: the page's own
  // housekeeping, never said as what a person waits for.
  const Q = [
    [/^(reporting health|telling upkeep|handing upkeep|upkeep's status|a write (carried|sent again)|a copy put back|the copy of|what this node keeps|how a contract is made|is a side connection|looking for a write|what is to be sent|the node's (writes|debug)|a read for the node|asking the node to follow|registering|unregistering|marking an earlier|keeping an earlier|a table's copies)/, () => null],
    [/: its copy|as the other nodes have (it|them)$/, () => null],
    [/^reading (?:the )?(account's )?(key log|devices)|a voucher's key log|reading their devices/, () => "which devices belong to a person"],
    [/^reading the inbox|^opening the inbox|^the inbox/, () => "your inbox"],
    [/^reading (\S+?)(?:'s tree)?$/, (m, at) => table(m[1], at)],
    [/^(?:putting|keeping|saving to) (\S+?)(?:'s tree)?$/, (m, at) => (table(m[1], at) ? `to keep ${table(m[1], at)}` : null)],
    [/^signing/, () => "to sign a change with your login"],
    [/^(?:the key of|asking for) “(.+?)”/, (m, at) => (table(m[1], at) ? `the key that opens ${table(m[1], at)}` : null)],
    [/^the keys of (\d+) tables/, m => `the keys that open ${m[1]} lists`],
    [/^(\d+) questions in one|^what the node waits for/, () => "your keys, from your login"],
    [/^unlocking/, () => "to check your PIN"],
    [/^(the accounts on|asking which account|the new words)/, () => "which accounts are saved here"],
    [/^asking an earlier|^the earlier builds/, () => "accounts saved by an earlier version"],
    [/^(the space's earlier keys|reading the group's keys|the account's earlier keys|the keys held here)/, () => "a space's keys"],
    [/^(this device's|the account's) member|^adding this node|credential/, () => "this device’s place in your account"],
    [/^the public spaces/, () => "the list of public spaces"],
    [/^an invite/, () => "the invitation"],
    [/^(a|the) River/, () => "a River room"],
    [/^the bag of discover:\w+:(\d{4})-(\d\d)/, m => `the public list of ${new Date(Date.UTC(+m[1], m[2] - 1)).toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" })}`],
    [/^the bag of vouch/, () => "who vouches for a person"],
    [/^the bag of/, () => "an item's comments, votes and links"],
    [/^the space's (\S+)/, m => `a space's ${m[1]}`],
    [/^a (?:website|permanent copy)/, () => "a website"],
    [/^(storing|putting a piece)/, () => "to keep a piece of a file"],
    [/^(getting the newest|repairing)/, () => null],
    [/^asking whether the node holds/, () => "to say whether it has the login part of Craftworks"],
    [/^the node deciding/, () => "to decide on a space's keys"],
    [/^(the account's key log|the account's devices|reading a key log)/, () => "which devices belong to a person"],
    [/^(your reports|what you reported|an agent's)/, () => "your reports"],
    [/^an inbox/, () => "an inbox"],
    [/^logging out/, () => "to log you out"],
    [/^(listing the apps|removing an app)/, () => "which sites you let in"],
    [/^(a report's|an answer to a report)/, () => "your report"],
    [/^signing a vouch/, () => "to sign it with your login"],
    [/\.[a-z0-9]{2,5}( |$)/i, () => "a piece of a file"],
  ];
  function asked(what, at = {}) {
    const text = String(what ?? "");
    for (const [re, say] of Q) {
      const m = re.exec(text);
      if (m) return say(m, at);
    }
    return undefined; // (a question with no words here: said as that, `steps`)
  }
  // A PART OF THE APP (a package), by what it is for; any other by its own name.
  const PARTS = {
    mediabunny: "the film reader", "mediabunny-ac3": "the Dolby sound reader", "video-studio": "the video maker", "image-studio": "the picture maker", "book-studio": "the book reader",
    "media-browse": "the pages of Audio and Video", "media-catalog": "the library of songs and films", "media-details": "the details form", "video-player": "the video player",
    cards: "the cards of a list", "text-card": "the cards of a list", directory: "people's names and pictures", "label-menu": "the labels menu", files: "the file reader", "drive-store": "Drive's folders",
    "request-page": "the requests page",
    "md-editor": "the text editor", "doc-editor": "the document editor", publisher: "the form to post with", header: "the top bar", "places-side": "the side panel", login: "the login window", report: "the form to report a problem",
  };
  // (The programs, `<name>-wasm`.)
  const PROGRAMS = { groups: "the keys program", doc: "the document program", river: "the River program", core: "the program that talks to your node" };
  const part = name => PARTS[name] ?? PROGRAMS[/^(.+)-wasm$/.exec(name)?.[1]] ?? `“${String(name).replace(/-(wasm|glue|build|config)$/, "").replace(/-/g, " ")}”`;
  return { asked, part, table };
}
