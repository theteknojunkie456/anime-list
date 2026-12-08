// A show with no AniList number gets one when its page opens, so Watch can build
// the episode address instead of sending the person to a search.
import fs from 'node:fs';
const h = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const grab = re => { const m = re.exec(h); if (!m) throw new Error('could not find ' + re); return m[0]; };
const src = grab(/const _aniIdAsked=new Set\(\);\nasync function learnAniId\(a\)\{[\s\S]*?\n\}\n/);
let pass = 0, fail = 0;
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ', n, '->', JSON.stringify(got), '(want', JSON.stringify(want) + ')'); } };
let calls = 0, reply = null, saved = 0;
const env = {
  kindOf: a => a.kind || 'watch',
  fetch: async () => { calls++; return { json: async () => reply }; },
  titleLooksRight: (c, t) => c.toLowerCase().includes(t.toLowerCase()),
  rememberNames: () => {}, save: () => { saved++; },
};
const mk = () => new Function(...Object.keys(env), src + '; return learnAniId;')(...Object.values(env));
const media = m => ({ data: { a: { media: [m] } } });

let learn = mk(); let a = { id: 'a', title: 'Blue Box' };
reply = media({ id: 171018, idMal: 54321, title: { english: 'Blue Box', romaji: 'Ao no Hako' } });
await learn(a);
check('number learned', a.aniId, 171018);
check('MAL id learned too', a.malId, 54321);
check('saved', saved, 1);
await learn(a); check('already has one: no second lookup', calls, 1);

learn = mk(); calls = 0; const b = { id: 'b', title: 'Naruto' };
reply = media({ id: 1, title: { english: 'Something Else Entirely', romaji: 'x' } });
await learn(b); check('a title that does not look right is refused', b.aniId, undefined);
await learn(b); check('asked once per visit', calls, 1);

learn = mk(); calls = 0; const c = { id: 'c', title: 'A Manga', kind: 'read' };
await learn(c); check('reading lists are not looked up as anime', calls, 0);

learn = mk(); env.fetch = async () => { throw new Error('offline'); };
const d = { id: 'd', title: 'Blue Box' };
await new Function(...Object.keys(env), src + '; return learnAniId;')(...Object.values(env))(d);
check('offline does not throw', d.aniId, undefined);
{ let n=0; env.fetch=async()=>{n++;throw new Error('offline');}; const l=mk(); const e={id:'e',title:'Blue Box'}; await l(e); await l(e); check('a failed request is asked again', n, 2); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
