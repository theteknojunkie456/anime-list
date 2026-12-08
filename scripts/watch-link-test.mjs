// DOES WATCH GO TO THE SHOW AND THE EPISODE, OR TO A SEARCH PAGE?
//
// AniList hands the app two exact things: externalLinks (this show's own page on
// each service) and streamingEpisodes (per-episode URLs the services publish
// themselves). Both were fetched, rendered once into the detail sheet, and
// dropped — while Watch built a search URL out of the title. So pressing Watch
// on episode 12 opened a search results page for a show whose episode 12 URL
// the app was holding at the time.
import { readFileSync } from 'node:fs';
const h = readFileSync('index.html', 'utf8');
const grab = re => { const m = re.exec(h); if (!m) throw new Error('could not find ' + re); return m[0]; };
const src = [
  grab(/function rememberOfficialLinks\(a,d\)\{[\s\S]*?\n\}/),
  grab(/function officialWatch\(a,ep\)\{[\s\S]*?\n\}/),
].join('\n');
const looksOpaque = new Function(
  (/function looksOpaqueSeg\(x\)\{[\s\S]*?\n\}/.exec(h) || ['']) [0] + '; return looksOpaqueSeg;')();
const ctx = { srcHost: u => { try { return new URL(u).hostname; } catch { return ''; } },
              effectiveSource: a => (a && a.srcUrl) || 'https://www.crunchyroll.com/search?q={title}' };
const { rememberOfficialLinks, officialWatch } =
  new Function('srcHost', 'effectiveSource', src + '; return {rememberOfficialLinks, officialWatch};')(ctx.srcHost, ctx.effectiveSource);

const d = {
  externalLinks: [
    { site: 'Crunchyroll', type: 'STREAMING', url: 'https://www.crunchyroll.com/series/GABC123/love-unseen' },
    { site: 'Netflix',     type: 'STREAMING', url: 'https://www.netflix.com/title/81234567' },
    { site: 'Twitter',     type: 'SOCIAL',    url: 'https://twitter.com/whatever' },
  ],
  streamingEpisodes: [
    { title: 'Episode 1 - The First Night',  url: 'https://www.crunchyroll.com/watch/E1/first-night' },
    { title: 'Episode 12 - Beneath the Sky', url: 'https://www.crunchyroll.com/watch/E12/beneath-the-sky' },
  ],
};
let pass = 0, fail = 0;
const check = (name, got, want) => { const o = got === want; o ? pass++ : fail++;
  console.log((o ? 'ok  ' : 'FAIL') + '  ' + name + '  -> ' + JSON.stringify(got) + (o ? '' : ' (want ' + JSON.stringify(want) + ')')); };

const a = { id: 'lu', title: 'Love Unseen Beneath the Night Sky', aniId: 999 };
check('the links are worth storing', rememberOfficialLinks(a, d), true);
check('episode 12 resolves to episode 12, not a search',
  (officialWatch(a, 12) || {}).url, 'https://www.crunchyroll.com/watch/E12/beneath-the-sky');
check('and it counts as addressing that episode', (officialWatch(a, 12) || {}).exact, true);
check('episode 1 resolves to episode 1',
  (officialWatch(a, 1) || {}).url, 'https://www.crunchyroll.com/watch/E1/first-night');
check('an episode with no published URL falls back to the show page on the chosen service',
  (officialWatch(a, 7) || {}).url, 'https://www.crunchyroll.com/series/GABC123/love-unseen');
check('that fallback does NOT claim to be the episode', (officialWatch(a, 7) || {}).exact, false);
check('a non-streaming link is never offered as somewhere to watch',
  Object.keys(a.svc).includes('twitter.com'), false);
check('the service the user chose wins over the others',
  (officialWatch({ ...a, svc: a.svc, srcUrl: 'https://www.netflix.com/search?q={title}' }, 7) || {}).url,
  'https://www.netflix.com/title/81234567');
check('a show we know nothing about asks for no link', officialWatch({ id: 'x', title: 'Unknown' }, 3), null);
// The whole point of a source setting is that it decides. An episode URL on a
// service the person did not choose is not a better address, it is a different
// place — and nearly every published episode URL is Crunchyroll's, so without
// this the setting was being quietly overruled on almost every show.
check('an episode URL on another service is NOT used when a source is set',
  (officialWatch({ ...a, srcUrl: 'https://hidive.com/search?q={title}' }, 12) || {}).url, undefined);
check('and nor is some other service\u2019s show page',
  officialWatch({ id: 'z', title: 'T', svc: { 'crunchyroll.com': 'https://www.crunchyroll.com/series/X' },
                  srcUrl: 'https://hidive.com/search?q={title}' }, 4), null);
check('the chosen service still gets its exact episode',
  (officialWatch({ ...a, srcUrl: 'https://www.crunchyroll.com/search?q={title}' }, 12) || {}).url,
  'https://www.crunchyroll.com/watch/E12/beneath-the-sky');
check('re-storing identical data reports no change', rememberOfficialLinks(a, d), false);

// ── the background pass that fills the whole library ───────────────────────
// Two things here have bitten this app before. A needy-list predicate that
// never stops being true is how the cover fetcher ended up saving every two
// seconds for days, so the stamp has to go on whether or not AniList had
// anything to give. And the query has to survive an id AniList does not carry:
// an aliased batch fails whole ("Not Found") where Page(id_in:) just omits it.
const body = h.slice(h.indexOf('async function fetchWatchLinks'), h.indexOf('async function fetchWatchLinks') + 1800);
const needy = /function linksNeedy\(\)\{[\s\S]*?\n\}/.exec(h)[0];
const linksNeedy = new Function('anime', 'kindOf',
  needy.replace('function linksNeedy()', 'return (function linksNeedy()') + ')();');
const kindOf = a => (a && a.kind) === 'read' ? 'read' : 'watch';

check('a show with links already stored is not asked about again',
  linksNeedy([{ id: '1', aniId: 5, svcTried: 1 }], kindOf).length, 0);
check('a show AniList had nothing for is still not asked again',
  linksNeedy([{ id: '1', aniId: 5, svcTried: 1 }], kindOf).length, 0);
check('a show never asked about is picked up',
  linksNeedy([{ id: '1', aniId: 5 }], kindOf).length, 1);
check('a title with no AniList id is skipped, not queried with a blank',
  linksNeedy([{ id: '1' }], kindOf).length, 0);
check('reading titles are left out — this is where to WATCH',
  linksNeedy([{ id: '1', aniId: 5, kind: 'read' }], kindOf).length, 0);
check('the pass stamps every title in the batch, hit or miss',
  /a\.svcTried=1;\s*changed=true;/.test(body), true);
check('it asks via Page(id_in:), which tolerates an id AniList lacks',
  /Page\(perPage:50\)\{media\(id_in:\$ids/.test(body), true);
check('it does not drag per-episode lists into a batch query',
  /streamingEpisodes/.test(body), false);

// ── buying one show's episode list at the moment it is watched ─────────────
const ens = h.slice(h.indexOf('async function ensureEpisodeLinks'),
                    h.indexOf('async function watchAnime'));
check('a request that failed is not stamped, so the next press retries',
  /if\(!r\|\|!r\.ok\)return;[\s\S]*?a\.epTried=1/.test(ens), true);
check('and the lookup cannot hold up the tap for more than a moment',
  /Promise\.race\(\[[\s\S]*?timeout\]\)/.test(ens) && /,2500\)/.test(ens), true);
check('an answer IS stamped, so a show with no episode list is asked once',
  /a\.epTried=1/.test(ens), true);
check('an episode already known costs no request',
  /if\(a\.epUrl&&a\.epUrl\[ep\]\)return;/.test(ens), true);
check('it asks for one show, not a batch', /Media\(id:\$id,type:ANIME\)/.test(ens), true);

// ── http:// is never handed to a service that answers on https ─────────────
const b = { id: 'b', title: 'Bleach', aniId: 269 };
rememberOfficialLinks(b, {
  externalLinks: [{ site: 'Hulu', type: 'STREAMING', url: 'http://www.hulu.com/bleach' }],
  streamingEpisodes: [{ title: 'Episode 3 - Foo', url: 'http://www.crunchyroll.com/watch/X/3' }],
});
check('a show link arrives over https', b.svc['hulu.com'], 'https://www.hulu.com/bleach');
check('an episode link arrives over https', b.epUrl[3], 'https://www.crunchyroll.com/watch/X/3');

// ── reading a real episode address, from three sites that differ ──────────
// All three are addresses the user was actually on. The first is why Watch kept
// opening a homepage: the opaque-id test only knew about digits, so miruro's
// id was mistaken for the show name and the REAL show name was left in the
// template as a literal — every other show then built an address with Bleach
// still in it. The third is the easy shape and must keep working with no setup.
const tmpl = [
  grab(/const SEARCH_PARAMS=[\s\S]*?;/),
  grab(/const SRC_TOKEN_RE=[^\n]*/),
  grab(/function looksOpaqueSeg\(x\)\{[\s\S]*?\n\}/),
  grab(/function templatizeSearchURL\(raw(?:,\s*show)?\)\{[\s\S]*?\n\}/),
  grab(/function slugFromURL\(url,tpl\)\{[\s\S]*?\n\}/),
].join('\n');
const { templatizeSearchURL: T, slugFromURL: S } =
  new Function(tmpl + '; return {templatizeSearchURL,slugFromURL};')();

const MIRURO = 'https://www.miruro.tv/watch/tsBNvEVjxHOc9c180Uofl1l8b0FjbExW/bleach-sennen-kessen-hen-kashin-tan?ep=2';
const REANIME = 'https://reanime.to/watch/hyouka-gv8xca?ep=2&lang=sub&server=HD-2';
const KAI = 'https://animekai.be/watch/daemons-of-the-shadow-realm/ep-1';

check('an opaque id is not mistaken for the show name',
  T(MIRURO), 'https://www.miruro.tv/watch/{slug}?ep={ep}');
check('and no single show\u2019s name is baked into the template',
  /bleach/i.test(T(MIRURO)), false);
check('the learned address keeps BOTH segments, id and name',
  S(MIRURO, T(MIRURO)), 'tsBNvEVjxHOc9c180Uofl1l8b0FjbExW/bleach-sennen-kessen-hen-kashin-tan');
check('a slug carrying a random suffix is learned whole',
  S(REANIME, T(REANIME)), 'hyouka-gv8xca');
check('an episode in the query is recognised as the episode',
  T(REANIME), 'https://reanime.to/watch/{slug}?ep={ep}&lang=sub&server=HD-2');
check('the straightforward shape still needs no setup at all',
  T(KAI), 'https://animekai.be/watch/{slug}/ep-{ep}');
check('a plain word is not called an id', looksOpaque('daemons-of-the-shadow-realm'), false);
check('a long mixed-case token is', looksOpaque('tsBNvEVjxHOc9c180Uofl1l8b0FjbExW'), true);
check('and so is a bare number', looksOpaque('118541'), true);

// ── pasting episode 1 must not pin you to episode 1 ───────────────────────
// What a person pastes is the page they are standing on, and it names one
// episode. That was stored verbatim, and streamURL has a branch for an address
// with no tokens — "open it as-is" — so pressing episode 2 opened episode 1,
// every time, with nothing to say why.
const savePin = h.slice(h.indexOf('function pinURL('), h.indexOf('function clearPin(id)'));
check('a pinned address is read, not just stored',
  /templatizeSearchURL\(v(,a)?\)/.test(savePin), true);
check('and what the site calls this show is learned from it',
  /slugFromURL\(v,tpl\)/.test(savePin) && /setLearnedSlug\(a,sl,tpl\)/.test(savePin), true);
check('a link that already carries tokens is left alone',
  /tpl!==v&&SRC_TOKEN_RE\.test\(tpl\)/.test(savePin), true);

const OVERLORD = 'https://www.miruro.tv/watch/xwihANStirjP8A22XOxxXqqCddztkM7X/overlord?ep=1';
const otpl = T(OVERLORD), oslug = S(OVERLORD, otpl);
check('episode 1 pasted becomes an episode-shaped template',
  otpl, 'https://www.miruro.tv/watch/{slug}?ep={ep}');
check('with the id and name kept together as the show',
  oslug, 'xwihANStirjP8A22XOxxXqqCddztkM7X/overlord');

// ── a learned address that has rotted ─────────────────────────────────────
// Aggregators retire an entry and mint a new one for the same show. The name we
// learned keeps resolving — to a page saying the entry is gone. WatchList cannot
// see that: the frame is cross-origin, so "it loaded" is all it will ever know.
// The person can see it, so the recovery has to be reachable by them, and until
// now nothing anywhere could forget ONE learned name.
const forget = h.slice(h.indexOf('function forgetLearnedSlug'), h.indexOf('function pvForgetLink'));
check('there is a way to forget one learned address', forget.length > 0, true);

// Run it rather than reading it. The first version of this function reassigned a
// const, which parses perfectly and throws the moment a show has a srcSlug — the
// syntax check cannot see that, and neither can a regex.
let _map = {'miruro.tv': {'21': 'dead-token/one-piece', '20': 'naruto'}};
const forgetFn = new Function('srcHost','effectiveSource','slugMap','saveSlugMap',
  forget + '; return forgetLearnedSlug;')(
  () => 'miruro.tv', () => '', () => _map, m => { _map = m; });

const op = {aniId: 21, srcSlug: 'dead-token/one-piece'};
const ret = forgetFn(op);
check('it does not throw on a show that has one', ret, true);
check('the learned name is gone from the site map', !!(_map['miruro.tv']||{})['21'], false);
// effectiveSource reads the per-title copy FIRST, so clearing only the map
// leaves Watch going straight back to the page that is gone.
check('and gone from the title itself', op.srcSlug, undefined);
check('another show on the same site is untouched', (_map['miruro.tv']||{})['20'], 'naruto');

const unknown = {aniId: 99};
check('forgetting one that was never learned is harmless', forgetFn(unknown), false);
check('a show with no database id is left alone', forgetFn({srcSlug: 'x'}), false);

// The site entry itself should not linger once its last show is forgotten.
let _solo = {'miruro.tv': {'21': 'dead'}};
const forgetSolo = new Function('srcHost','effectiveSource','slugMap','saveSlugMap',
  forget + '; return forgetLearnedSlug;')(
  () => 'miruro.tv', () => '', () => _solo, m => { _solo = m; });
forgetSolo({aniId: 21});
check('an emptied site leaves no entry behind', Object.keys(_solo).length, 0);

check('the player offers it on the rescue panel', /onclick="pvForgetLink\(\)"/.test(h), true);
check('and says when to use it', /it says the page is gone/.test(h), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
