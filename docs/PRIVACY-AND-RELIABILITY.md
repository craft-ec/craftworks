# Privacy and reliability

What you can count on when you use Craftworks, and what you can't. Checked against version 497 (28 December 2026); the parts on newcomers, reports to moderators and closed-off apps against version 536 (2 January 2027).

**In short**

- What you mark private is encrypted before it leaves your node. What you make public can be read by anyone.
- Craftworks is not an archive. Things can disappear, so keep your own copy of anything you can't afford to lose.
- Your 12 recovery words are your account. If you lose them and every device you are logged in on, nobody can get you back in.
- No outside expert has reviewed the security. Don't trust it with anything that would put you in danger if it leaked.

## How it works

Craftworks has no server. It runs on [Freenet](https://freenet.org), a network of computers ("nodes") that store and pass on small pieces of data for each other. You use it through a node, normally one on your own computer. Your node holds your keys and does the encrypting and signing.

Much of what follows comes from Freenet: the storage, the lack of a central server, and the chance that unused data is dropped. The accounts, the encryption, the spaces and the apps are Craftworks' own work.

## Who can read what

| What | Who can read it |
|---|---|
| Something set to "Everyone (public)" | Anyone, without an account |
| "Only you" | You, on the devices logged in to your account |
| "Your friends", "Your followers", or shared with chosen people | Those people |
| Something in a private space | The members of that space, or fewer if you chose so |
| Direct messages, group chats and mail | The people in the conversation |
| A River room in Chat | A public room: anyone. A private room: its members. A private message there: the two of you |
| An unlisted paste | Anyone who has the link. It isn't listed, but it isn't secret |
| Your name, account id, public keys and device keys, and whom you vouch for | Anyone who has your account id |
| Your comments and votes on public things | Anyone |
| Whom you follow, your friends, what you saved, your contacts | You. A person you follow is told that you do |

Private things are encrypted, and so are private files. The nodes that store them hold data they can't read.

**What encryption doesn't hide.** Other nodes can see your internet address, as in any direct network. Someone who watches the network may be able to tell when data changes and roughly how much. Craftworks doesn't try to hide this yet. It does not make you anonymous. A website you open from a link can see your internet address too. For links in posts and messages, Craftworks shows you the whole address and asks first.

**Who else is in a document.** In Docs, Sheets and Slides, the people who may edit a document see each other's names, and where each one is in it, while they have it open. The other members of its space can see this too. Someone who may only read it is not shown. In a public document you are shown only while you type and for a minute or two after, and anyone can see it then.

**Who someone is.** Anyone can choose any name and picture. Don't take a name or a picture as proof of who someone is. When it matters, ask them another way.

**Members of a space** can read what is there, including what was written before they joined, for as long as the network still has it. This is the same in every space, and there is no setting for it. Anyone who can read something can also copy it.

**When someone is removed from a space**, they can't read what is written afterwards. They keep what they had already read or saved, and may still be able to read other things from before, because they already had the keys. The space's files are copied under new keys. The first time this happens to a file, the uploader's own node erases the original, but only while the uploader is still a member, and once that node is running and has read the new copy back whole. Copies made this way can't be erased by anyone, so after a later removal the earlier copy only fades when the network drops it. As long as an old copy is still there, someone who was removed and kept its key could read it. What the removed person wrote stays in the space.

**River rooms** belong to River, Freenet's own group chat. They are not Craftworks spaces, and River's rules decide who can read, write and remove people. When someone other than the owner removes a person from a private room, that person may still be able to read new messages until the owner is online and the room's key changes. Your name in a room is not linked to your Craftworks account unless you choose to show it. The room's identity text is your key to it: anyone who has it can write as you there.

**Deleting** takes something out of view for everyone. It is not a guarantee that every copy is gone: other nodes may hold the old data for a while, earlier versions are kept for up to 7 days, and someone may have saved it. The same goes for making something private after it was public. Treat anything that was ever public as public.

## What can disappear

Each Freenet node has limited room and drops what is used least. Nobody promises to store your data.

- **Photos, videos, songs, books and other files** are not kept for you by anyone, whether private or public. They stay around while people open them. A file nobody opens for a long time can disappear.
- **What you write** (documents, notes, posts, messages, settings) is looked after by your own node. The node also keeps a separate copy and puts back what the network has lost, even when Craftworks is closed. This only works while the node is running. The copy has limited room, so a very large account may not fit completely. If your node is off for a long time, or you lose it, parts can be lost.
- **What other people wrote** depends on their nodes in the same way, and on how many others read it.
- **Earlier versions** of what you write are kept for at most 7 days.

We have seen data lost in our own tests: after nodes filled up while their owners were away, some of what those people had written was gone from every node. The separate copy is there to prevent this. It is new, so don't rely on it alone.

**Keep your own copy.**

- Docs, Sheets and Slides: open the file, then File, Download. You get a Word, Excel or PowerPoint file, or Markdown or CSV.
- Photos, videos and other files: keep the original on your own disk. Don't use Drive as your only copy.
- There is no button yet that downloads your whole account at once, and a downloaded document can't be loaded back in as a document.

**When two people edit at once.** In Docs, Sheets and Slides everyone's changes are merged. If two people change the same cell or the same slide's text, the last change wins. In most other places the last save wins.

## Your PIN, your words and your devices

| You lost | What happens |
|---|---|
| Your PIN | Log in with your recovery words and choose a new PIN (or with your recovery passphrase, if you set one). Nothing is lost. After 5 wrong tries the PIN is locked until you do this |
| Your recovery words, but you are still logged in | You can go on using the account there, but you can't change the words without the old ones. Copy out what matters and consider a new account |
| Your recovery words and all your devices | The account can't be opened again, unless you had set a recovery passphrase. Nobody can reset it, not even us |
| A device | Log in elsewhere with your words and remove that device in Settings. It then can't read anything new |

- **Your recovery words** open everything in your account, on any node. Whoever has them is you. Write them down and keep them offline. If someone may have seen them, change them in Settings: the old ones stop working.
- **Your PIN** only works on the node where you set it. It stops someone from using your account through the page. It does not protect you against someone who has full access to that computer, because your keys are stored there.
- **You stay logged in** on a node until you log out, also after closing the page. Anyone who can open Craftworks through that node is then logged in as you. Log out on shared computers, and don't log in through a node you don't trust, because its owner could get at your keys.
- **A recovery passphrase** is optional and replaces typing the words on a new device. The words, locked with it, are stored where anyone can fetch them and try guesses. Only use a long one, such as a sentence.

## How the apps are connected

All the apps come from the same maker, are published together, and share one account and one login. There is one set of spaces, contacts and permissions, so a space's members and rules are the same in every app.

Most apps run closed off from each other: Docs, Sheets, Slides, Notes, Board, Blog, Wiki, Vote, Form, Drive, Bookmarks, Captions, Bundles, Studio, Builder, Templates, and Audio, Video, Image and Book.

- Such an app never gets your keys, your PIN or your words, and can't connect to the internet by itself. It asks the main page for what it needs.
- It can only make the requests on its own fixed list, and can only list the kinds of things it is for. Docs can list your documents, but not your notes. Drive, Studio and Bookmarks can list more, because they show things from several apps.
- It can only save or change something just after you click or type in it.

Paste is closed off in the same way, with an even shorter list. Chat, Mail, Contacts, Settings, Home and the App Store are part of the main page. They are not closed off like this.

This limits the damage if one app has a fault. It does not protect you from the maker: see below.

## What you have to trust

- **The maker of Craftworks.** Craftworks updates itself, and whoever holds the publishing key can publish a new version. A bad version could misuse your account. The code is public, but nothing checks for you that the published version matches it.
- **Your own computer and node**, and Freenet's software.
- **The code we build on**, including the encryption libraries.

## Counting views and time

When you are logged in and open something that isn't yours, your page counts one view for it and the time you spend on it, from 5 seconds on. Visitors who aren't logged in aren't counted.

- **On public things**, this is added to the thing's own list without your name or account: a code that is different for every item, the day you first opened it, and your time, rounded down. Anyone can see the totals and how many new viewers there were each day. Nobody can see who viewed it, and the codes on two items can't be matched to each other. Someone who watches the network closely could still guess.
- **On things only members of a space can read**, the other members can see that you viewed it and for how long.
- **Your own record** of what you opened, and for how long, is encrypted and only yours. You see it in Settings.
- **Totals for all of Craftworks** are added up from these public lists, on the computer of whoever looks. Craftworks shows that page to its moderators. Nothing more is collected for it.
- **Counts can be made up.** Each page tells its own, and there is no central server that checks them. Old entries can't be taken back.

There is no switch to turn counting off yet.

## Problem reports

Craftworks sends short reports by itself when something fails, and about how it is running. They hold technical facts: what failed, how long things took, the version, and shortened ids of your account and of the space concerned. They are made to leave out what you write, names, titles and file names. They are encrypted so that only the maker can read them. There is no switch to turn this off yet.

**Reporting something public.** "Report" on a public item sends your report to Craftworks' moderators, encrypted so that only they and you can read it. They see the first letters of your account id; the uploader isn't told who sent it. A report hides nothing by itself. If a moderator confirms it, Craftworks stops showing the item to everyone but its uploader, and that can be undone. It doesn't delete the item from the network.

## What we don't promise

- That your data will be there tomorrow, or that the network or Craftworks will always work.
- That public lists and inboxes always show everything.
- That the security has no holes. No outside expert has reviewed it. It is young, changes often, and has had faults that were fixed later.
- Anonymity.
- That a public item can ever be fully taken back.

Found a mistake on this page or a security problem? Use "Report a problem" in Craftworks, or [open an issue](https://github.com/craft-ec/craftworks/issues). Don't put the details of a security problem in a public issue.
