// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// net-firebase.js — online tables on Firebase, for the public website version of the game.
// It offers the same small interface the game uses with Claude's database (doc → onSnapshot / set / update / get),
// plus claimSeat, which takes a seat inside a transaction so two people can never sit in the same seat at once.
// Players sign in anonymously: they only type a name, and Firebase gives each device a private id.

const V = '10.12.2';
const BASE = `https://www.gstatic.com/firebasejs/${V}/`;

export async function startFirebase(config) {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(BASE + 'firebase-app.js'),
    import(BASE + 'firebase-auth.js'),
    import(BASE + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(config);
  const a = auth.getAuth(app);
  const cred = a.currentUser ? { user: a.currentUser } : await auth.signInAnonymously(a);
  const uid = cred.user.uid;
  const store = fs.getFirestore(app);

  // Firestore keeps no undefined values; game state is plain JSON, so a JSON round trip cleans it
  const clean = d => JSON.parse(JSON.stringify(d));
  // a patch like { seats: { 2: {...} } } merges one seat: write it as the field path "seats.2"; null removes it
  const flatten = o => {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v)) out[k + '.' + k2] = v2 === null ? fs.deleteField() : clean(v2);
      } else out[k] = v === null ? fs.deleteField() : clean(v);
    }
    return out;
  };
  // Reads a document over a plain web request. The live feed, and every ordinary read, share one long-lived connection;
  // when a phone's connection stalls, they all stall with it. This doesn't use that connection, and gives up after 6 s.
  const plain = v => 'nullValue' in v ? null : 'integerValue' in v ? Number(v.integerValue) : 'arrayValue' in v ? (v.arrayValue.values || []).map(plain)
    : 'mapValue' in v ? fields(v.mapValue.fields) : Object.values(v)[0];
  const fields = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, plain(v)]));
  const direct = async path => {
    const stop = new AbortController(), late = setTimeout(() => stop.abort(), 6000);
    try {
      const r = await fetch(`https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents/${path}`,
        { headers: { Authorization: 'Bearer ' + await cred.user.getIdToken() }, cache: 'no-store', signal: stop.signal });
      if (r.status === 404) return { exists: false, metadata: { fromCache: false }, data: () => undefined };
      if (!r.ok) throw Object.assign(new Error('read failed: ' + r.status), { code: r.status === 429 ? 'resource-exhausted' : 'http-' + r.status });
      const d = fields((await r.json()).fields); return { exists: true, metadata: { fromCache: false }, data: () => d };
    } finally { clearTimeout(late); }
  };
  const soon = (p, ms) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(Object.assign(new Error('no answer'), { code: 'slow' })), ms))]);
  const wrap = s => ({ exists: s.exists(), metadata: { fromCache: s.metadata.fromCache }, data: () => s.data() });

  const db = {
    doc(path) {
      const ref = fs.doc(store, path);
      return {
        onSnapshot: (cb, err) => fs.onSnapshot(ref, s => cb(wrap(s)), err),
        set: d => fs.setDoc(ref, clean(d)),
        update: o => fs.updateDoc(ref, flatten(o)),
        get: async () => wrap(await fs.getDoc(ref)),
        // straight from the server, past a stalled connection: used to catch up when the live feed has gone quiet
        fetch: () => direct(path).catch(async () => wrap(await soon(fs.getDocFromServer(ref), 5000))),
        // apply a move to the table as the database has it right now, so two moves made at once never erase each other;
        // fn edits a copy and returns false to make no change. Resolves the table as saved, or null.
        tx: fn => fs.runTransaction(store, async tx => {
          const s = await tx.get(ref); if (!s.exists()) return null;
          const d = JSON.parse(JSON.stringify(s.data()));
          if (fn(d) === false) return null;
          tx.set(ref, clean(d)); return d;
        }),
        // take seat i for this player, leaving any other seat they held; false if someone got there first
        claimSeat: (i, seat) => fs.runTransaction(store, async tx => {
          const s = await tx.get(ref); if (!s.exists()) return false;
          const st = s.data(); if (st.seats && st.seats[i]) return false;
          const upd = { ['seats.' + i]: clean(seat) };
          for (let j = 0; j < 4; j++) if (j !== i && st.seats && st.seats[j] && st.seats[j].uid === seat.uid) upd['seats.' + j] = fs.deleteField();
          tx.update(ref, upd); return true;
        }),
      };
    },
  };
  // play statistics for the dashboard (stats.js): add an event, keep or remove a small note, all stamped by the server
  const log = (col, d) => fs.addDoc(fs.collection(store, col), { ...clean(d), at: fs.serverTimestamp() });
  const put = (path, d) => fs.setDoc(fs.doc(store, path), { ...clean(d), at: fs.serverTimestamp() });
  const drop = path => fs.deleteDoc(fs.doc(store, path));
  // one piece of a picture or video (attach.js)
  const piece = (path, d, bytes) => fs.setDoc(fs.doc(store, path), { ...d, data: fs.Bytes.fromUint8Array(bytes), at: fs.serverTimestamp() });
  // drops a stalled live connection and opens a new one
  const revive = async () => { try { await soon(fs.disableNetwork(store), 3000); } catch (e) { /* open it again anyway */ } await fs.enableNetwork(store); };
  return { db, uid, revive, log, put, drop, piece };
}
