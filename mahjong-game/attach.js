// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// attach.js — screenshots and short videos for the Feedback form. Pictures are redrawn smaller as JPEG, which also leaves
// out where they were taken. Videos go as they are. Files are sent in pieces that fit in Firestore:
// feedback/{id}/files/{n}-{i} is piece i of file n. Only the studio's staff can open them.

export const MAX_FILES = 3, MAX_VIDEO = 15 * 1048576, PIECE = 900000;
const VIDEO = ['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'];

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'), g = c.getContext('2d');
    for (let side = 1800, q = 0.85; side > 500; side *= 0.8, q = 0.75) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q)); if (b && b.size <= PIECE) return b;
    }
  } finally { URL.revokeObjectURL(url); }
  throw new Error('big');
}
// a picked file, ready to send; throws a sentence the player can read
export async function prepare(file) {
  const name = (file.name || 'file').slice(-60), video = /^video\//.test(file.type) || /\.(mov|mp4|webm|3gp)$/i.test(file.name || '');
  if (video) {
    const type = VIDEO.includes(file.type) ? file.type : /\.mov$/i.test(name) ? 'video/quicktime' : /\.mp4$/i.test(name) ? 'video/mp4' : '';
    if (!type) throw new Error('That kind of video can’t be sent. Try an MP4 or MOV.');
    if (file.size > MAX_VIDEO) throw new Error(`That video is ${Math.ceil(file.size / 1048576)} MB. Trim it to under 15 MB, about 10 to 20 seconds.`);
    if (!file.size) throw new Error('That video looks empty. Try another one.');
    return { name, type, blob: file, video: true };
  }
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|heic|heif|webp|gif)$/i.test(file.name || '')) throw new Error('Only pictures and videos can be added.');
  try { return { name: name.replace(/\.\w+$/, '') + '.jpg', type: 'image/jpeg', blob: await shrink(file), video: false }; }
  catch (e) { throw new Error('That picture couldn’t be opened. Try a screenshot, or another picture.'); }
}
// sends every piece, a few at a time; tell(0..1) reports how far it is
export async function upload(put, id, files, tell) {
  const jobs = []; let done = 0;
  files.forEach((f, n) => { const of = Math.ceil(f.blob.size / PIECE); for (let i = 0; i < of; i++) jobs.push({ f, n, i, of }); });
  const all = jobs.length, slow = p => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('slow')), 90000))]);
  const work = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const bytes = new Uint8Array(await j.f.blob.slice(j.i * PIECE, (j.i + 1) * PIECE).arrayBuffer()), d = { n: j.n, i: j.i, of: j.of, name: j.f.name, type: j.f.type };
      await slow(put(`feedback/${id}/files/${j.n}-${j.i}`, d, bytes)); tell(++done / all);
    }
  };
  await Promise.all([work(), work(), work()]);
}
