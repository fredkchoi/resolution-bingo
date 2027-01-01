# Resolution Bingo: plan

A small web app for New Year's resolution bingo with family and friends. Built for a handful
of people; a second group is possible but unlikely.

## Decisions

| Area | Decision |
|---|---|
| Stack | One Next.js app on Vercel, Postgres, Drizzle ORM |
| Sign-in | No passwords. Joining from an invite signs a new person in on the spot; the emailed link is their way back. See "Joining" |
| Sign-in links | Reusable, valid for a year, included in every email the app sends, revocable with "sign out everywhere" |
| Email | Gmail SMTP with an app password, sent from Fred's address (as in five-iron-scraper) |
| Board | 5x5, centre is "Birthday" and free from day one |
| Resolutions | 24 per board: 8 easy, 8 medium, 8 hard |
| Placement | Server shuffles once at lock. Every row, column and diagonal gets at least 1 easy and at most 2 hard (`src/lib/shuffle.ts`) |
| After lock | Wording and color can change (the color is per group and also fills your profile circle); position and difficulty cannot. Site admin can override |
| Icons | Agent with two tools: search the icon library, or draw a family-friendly icon when nothing fits. Output is sanitized; a default icon is the fallback |
| Tick emails | Sent to the group 10 minutes after a tick; unticking inside that window cancels it. Settings just say an email follows; right after ticking, the app says others will hear shortly and offers Undo |
| Monthly email | 1st of the month: progress, lines closest to bingo, easy goals still open |
| Layout | One responsive layout with grid and list views; per-user large-text setting |

## Roles

- **Site admin (Fred):** admin dashboard listing every group, member and board;
  creates one-time "create a group" links; can "view as" any user (banner shown,
  changes logged).
- **Group admin:** named by the site admin when creating the group, or uses a create-a-group link;
  can make other members admins; shares the invite link, removes
  members (they lose access; their past boards are kept), sets and extends the entry deadline, opens next year's season.
- **Member:** fills in and ticks their own board; sees other boards in the group.

## Deadline

Reminders go to people with unfinished drafts 3 days and 1 day before. After the
deadline a draft cannot be locked unless the group admin extends it for that person.

## Years

A **season** is one group's bingo for one year. A **board** belongs to one member
and one season, with a unique constraint of one board per member per season.
Earlier seasons stay viewable, read-only.

## Data model

See `src/db/schema.ts`: users, groups, group_create_links, memberships, seasons,
boards, resolutions, login_tokens, sessions, events.

## Phases

1. **Usable board:** groups, invites, sign-in, resolution entry, shuffle, board
   and list views, tick/untick, celebration (with its own moment for a full card), themes, large text, admin dashboard.
2. **Social:** tick emails, icon agent, group page polish.
3. **Extras:** monthly email, "view as", profile photos.

## Open items

- Where Postgres lives (Railway, or a database added through Vercel).
- Which animated icon library to use (licence check).

## Joining

- A new address typed on an invite or a create-a-group link is signed in straight away, and emailed a link for getting back in.
- An address that already has an account always has to use the emailed link. Otherwise anyone with an invite could type someone else's address and be them. Same for the site admin's addresses.
- Until the emailed link has been opened, a slim row under the menu offers to send it again or fix the address. Fixing it cancels the links sent to the old one.
- Opening the emailed link for the first time confirms the address and puts every other browser in that account on hold (`sessions.held_at`), since anyone with an invite could have typed the address. The person is asked "Did you join on another browser?": Yes lets it back in, No signs it out.
- Someone already signed in joins with one tap, or goes straight to the group if they're in it.

## Tick emails

- Each tick is queued in `events`. A message on Vercel's queue, held back ten minutes, wakes `sendTickEmails`, which decides what to send from the database. (Vercel's free cron runs once a day, so it can't do this.)
- While someone keeps ticking, their news waits and goes out as one email, for at most 20 more minutes.
- `mail_log` notes each person before their email leaves and again once it has, so a retry never repeats one and never misses one. News over a day old isn't sent, and at most 300 go out a day, so sign-in links always fit in Gmail's limit.
- Only confirmed addresses get them: ones whose owner has opened a link we emailed.

## Playing in several groups

- The home page shows every card at a glance and the latest ticks across all your groups. With one group, you go straight to that board. Latest shows the six newest ticks of the year, however old.
- "Add from my other boards" copies resolutions into the empty lines of a board you're still writing. It never replaces anything.
- The same words are the same resolution: ticking one ticks it on your other locked boards for that year too, and undoing takes back what was ticked together. Reword one and they part ways. Something already done elsewhere starts unticked when it's added to a new board.
- Only the site admin can delete a group. It takes every board in it, for every year, including those of people who left; people keep their accounts.
- A card being written can be open on two devices. Saves are numbered, and each one says which save it builds on. If another device got in since, the two are combined line by line instead of one replacing the other.
