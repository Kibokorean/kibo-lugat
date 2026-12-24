// Takrorlash so'zlarini o'qish (yozuvchi kod index.html dagi "kibo-review-cloud" skriptida).
// Yangi ko'rinish: progress.kibo_spaced_review_v2 matni va users/{uid}/reviewParts/{1,2,...} bo'laklari.
// Eski ko'rinish: progress.kibo_spaced_review_v1 xaritasi, o'quvchi yangi saytni ochguncha shu holda turadi.
const plain = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

function unpack(part, out) {
  const d = JSON.parse(part);
  if (d.v !== 1 || !Array.isArray(d.w)) throw new Error("Takrorlash yozuvi formati noma'lum");
  for (const [i, ko, uz, step, last, due, section, more] of d.w) {
    const x = { step, last, due, ko, uz, section, sectionTitle: d.t[i], ...(more?.x || {}) };
    for (const k of more?.n || []) delete x[k];
    out[more?.k || JSON.stringify([x.sectionTitle, x.ko, x.uz])] = x;
  }
}

async function readReviewEntries(doc) {
  const d = doc.data() || {}, p = plain(d.progress) ? d.progress : {}, out = {};
  if (typeof p.kibo_spaced_review_v2 === "string") {
    unpack(p.kibo_spaced_review_v2, out);
    const extra = Math.max(0, (Number(d.reviewParts) || 1) - 1);
    const parts = await Promise.all(Array.from({ length: extra }, (_, i) => doc.ref.collection("reviewParts").doc(String(i + 1)).get()));
    for (const s of parts) if (s.exists) unpack(s.data().data, out);
  }
  const old = plain(p.kibo_spaced_review_v1) ? p.kibo_spaced_review_v1 : {};
  for (const [k, x] of Object.entries(old)) if (!(k in out) || (Number(out[k].last) || 0) <= (Number(x?.last) || 0)) out[k] = x;
  return Object.values(out).filter(plain);
}
module.exports = { readReviewEntries };
