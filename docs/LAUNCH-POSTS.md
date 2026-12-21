# Posting about WatchList

Drafts for you to post from your own accounts, after v1 is live (Dec 21) and the
sync deploy in cloud/DEPLOY.md has been run. Posting before that sends people to
the one bug they would notice first.

Read each community's rules before posting. Most ban self-promotion outright or
allow it only on a particular day or in a particular thread, and a post that
breaks those rules gets removed and the account marked, which is worse than not
posting. The ones below are where a free, no-account tracker is actually on topic.

## Where

- **r/SideProject** and **r/InternetIsBeautiful** — built-it-myself posts are the
  point. IIB is strict: no sign-up walls (we have none), and it must work on first
  click.
- **r/anime** — self-promotion is allowed only under their rules; check the current
  wiki, it changes. Their users already have trackers, so lead with what is
  different, not with "I made an app".
- **r/webdev** / **r/PWA** — the interesting angle here is technical: a 29,000-line
  single-file PWA with no backend account system, local-first with optional
  encrypted sync.
- **Discord servers you are already in** — better than any of the above for the
  first five testers, because they know you.

## The short one (r/SideProject, Discord)

> I built a tracker for anime, shows and manga that doesn't make you sign up.
>
> It fills in cover art and air dates for you, tells you when a new episode is
> out, and syncs across your devices with a code instead of an account. Your list
> lives on your own device; the cloud copy is encrypted if you set a password.
>
> It's free, there are no ads, and I'm not selling anything. I'd like to know what
> is confusing and what is missing.
>
> <link>

## The technical one (r/webdev, r/PWA)

> Local-first anime/manga tracker: one HTML file, no accounts, optional encrypted sync
>
> The whole app is a single file served from GitHub Pages. Lists live in
> localStorage; sync is opt-in and keyed by a code you generate, with the cloud
> copy encrypted client-side when you set a password, so the server stores a blob
> it cannot read. Episode alerts come from a Cloudflare Worker on a cron. The cloud
> store is a Durable Object per code rather than KV, because KV's free tier is
> 1,000 writes a day and is eventually consistent, which showed up as two devices
> disagreeing after a push.
>
> Happy to answer anything about the approach.
>
> <link>

## Asking someone directly (the one that matters)

> I made a thing for tracking what you're watching — would you try it for a week
> and tell me what's annoying? It's free and there's no sign-up. <link>

## After a week, ask each tester three things

1. What was confusing?
2. What was missing?
3. Would you mention it to a friend?

The number that matters is not how many tried it. It is how many opened it again
on their own.
