# WatchList

Keep track of every anime, show and manga you're watching or reading. It tells
you when new episodes air, and it syncs across your devices — with no account to
make and nothing to pay.

**Open it:** https://theteknojunkie456.github.io/anime-list

It runs in your browser and saves your list on your own device. Add it to your
home screen and it behaves like an app, offline included.

## What it does

- **One list for everything** — anime, shows, movies, manga, manhwa and webtoons,
  each marked Plan, Watching, Done or Dropped, with the episode or chapter you're on.
- **Anime first** — two tabs, Anime and Manga. Films and shows that are not anime
  sit behind a Movies & TV filter on the anime list, off unless you turn it on.
  A Letterboxd export imports there (Settings → Import / Export), with ratings,
  dates, reviews and the watchlist.
- **When did I watch it?** — every title shows the day you finished it, or how
  long since you last picked it up; the full list is in Settings.
- **Your own Jellyfin server** — connect it (Settings → Jellyfin) and Watch on a
  movie or show opens that title on your server.
- **It fills itself in** — type a title and it finds the cover art, the episode
  count and the air dates (AniList, TVMaze, Cinemeta and Open Library).
- **Moments** — keep a line from a chapter or episode. Each one is tagged with
  where you were and the day you saved it, lives on the title, and syncs with it.
  Settings → Import / Export copies all of them as plain text.
- **Airing times and a weekly schedule** — what's out today, what's coming, and
  how long until the next episode.
- **Notifications** — a new episode or chapter lands, your phone tells you.
  Nothing else: no promotions, no digests.
- **For You** — picks that aren't on your list yet, from what you already rate.
- **Where to watch** — every title links out to the official services that carry
  it (Crunchyroll, Netflix, Hulu and so on). Tap a service once and it remembers.
- **Import what you already have** — from AniList, MyAnimeList, or a list you paste.
- **Sync, without an account** — a sync code links your devices. Lock it with a
  password and keep the recovery key; nobody else can read it, including us.
- **Friends** — share your list as a link, see theirs, send each other titles.
- **Themes** — including the ones with the silly names.

## Getting started

1. Open the link above.
2. **iPhone / iPad:** Share → *Add to Home Screen*. **Android:** Chrome offers to
   install it. **Desktop:** it just runs.
3. Add your first show. Everything else is optional.
4. If you want episode alerts, say yes when it asks.

Your list lives on your device. Turning on sync also keeps an encrypted copy in a
private store so a second device can pick it up — nothing is published anywhere.

## Privacy

This repository is the app's code and nothing else: no list of anyone's is in it.
The app makes no account, has no server of its own to log into, and sends your
list nowhere unless you turn sync on. With a password set, the cloud copy is
encrypted before it leaves the device.

## Anything missing?

There's a feedback button in the app — it sends a screenshot with your note.
Tell us what's confusing, what's missing, and whether you'd mention it to a friend.

---

Building it, or looking for the official app's extra features? See
[OFFICIAL-APP.md](docs/OFFICIAL-APP.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md) and
[V1_PLAN.md](docs/V1_PLAN.md).
