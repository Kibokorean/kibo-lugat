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
  // Bir so'z eski va yangi kalit bilan ikki marta yozilgan bo'lsa, bittasi qoladi (index.html dagi merge bilan bir xil qoida).
  const started = (x) => Number(x.step) > 0, best = new Map();
  const newer = (a, b) => (started(a) !== started(b) ? (started(a) ? a : b) : (Number(b.last) || 0) > (Number(a.last) || 0) ? b : a);
  for (const [k, x] of [...Object.entries(old), ...Object.entries(out)]) {
    if (!plain(x)) continue;
    const key = x.sectionTitle && x.ko && x.uz ? JSON.stringify([x.sectionTitle, x.ko, x.uz]) : k;
    best.set(key, best.has(key) ? newer(best.get(key), x) : x);
  }
  return [...best.values()];
}
const REVIEW_PREFIX = { kiboKorean1: "KIBO Korean 1 ·", kiboKorean2: "KIBO Korean 2 ·", yonsei3: "Foundation · Yonsei 3 ·",
  yonsei4: "Foundation · Yonsei 4 ·", yonsei5: "Foundation · Yonsei 5 ·", topikSoz: "TOPIK II so‘zlari ·" };
// Shu kurslarning bugun va undan oldin takrorlanishi kerak bo'lgan so'zlari.
// due - o'quvchining o'z vaqtidagi kun boshlanishi, shuning uchun due <= hozir "bugun yoki oldinroq" degani.
function dueNow(entries, courses) {
  const now = Date.now(), prefixes = courses.map((c) => REVIEW_PREFIX[c]).filter(Boolean);
  return entries.filter((w) => w.ko && Number(w.due) > 0 && Number(w.due) <= now && prefixes.some((p) => String(w.sectionTitle || "").startsWith(p)));
}

module.exports = { readReviewEntries, REVIEW_PREFIX, dueNow };
