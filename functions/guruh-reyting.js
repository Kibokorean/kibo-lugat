"use strict";

// Guruhlar va guruh reytingi. Guruhlarni o'qituvchi tuzadi, o'quvchi faqat o'z guruhining reytingini ko'radi.
// kiboGroups va kiboGroupScores uchun firestore.rules da ruxsat yo'q: brauzer ularni to'g'ridan-to'g'ri o'qiy olmaydi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { readReviewEntries, REVIEW_PREFIX, dueNow } = require("./review-store");
const { readStudentNames } = require("./student-name");
const { COMPLETED_STATUSES } = require("./diktant");
const { testPoints, isScored, MAX_POINTS } = require("./mashq-test");

// Ballar. O'zgartirish uchun shu raqamlarni almashtirib, serverni qayta chiqarish kifoya.
const POINTS = {
  lesson: 30,       // to'liq tugatilgan har bir dars
  firstBonus: 30,   // darsni guruhda birinchi tugatganga; keyingilarga 1 balldan kam, 30-o'quvchiga 1
  onTime: 10,       // takrorlash kunida takrorlangan mavzu
  late: 5,          // kechikib takrorlangan mavzu
  live: 10,         // jonli darsda liveMinutes daqiqadan ko'p qatnashganga, har bir dars uchun
  liveMinutes: 30,
  test: MAX_POINTS, // mashq testida 100% uchun, qolgani foizga qarab (mashq-test.js)
  overdue: -10      // takrorlash kuni o'tib ketgan va hali takrorlanmagan mavzu (takrorlangach yo'qoladi)
};
// O'quvchining guruhdagi holati (faqat o'qituvchi ko'radi). Shu raqamlarni o'zgartirib, serverni qayta chiqarish kifoya.
const STATUS = {
  redMissed: 2,     // qizil: ketma-ket shuncha oxirgi jonli darsda qatnashmagan (1 tasi sariq)
  redIdleDays: 7,   // qizil: shuncha kun saytda hech narsa qilmagan
  redDrop: 15,      // qizil: oxirgi 3 mashq testining o'rtachasi oldingi 3 tanikidan shuncha foiz past
  overdue: 2,       // sariq: shuncha mavzuning takrorlash kuni o'tib ketgan
  lessonDays: 7,    // sariq: Yonsei 3, 4, 5 da shuncha kundan beri yangi dars tugatmagan
  lowTest: 70       // sariq: oxirgi 3 mashq testining o'rtachasi shundan past
};
const STATUS_RULES = {
  red: `Oxirgi ${STATUS.redMissed} ta jonli darsda ketma-ket ${POINTS.liveMinutes} daqiqadan ko‘p qatnashmagan, yoki ${STATUS.redIdleDays} kundan beri saytda hech narsa qilmagan, yoki oxirgi 3 ta mashq testining o‘rtachasi oldingi 3 tanikidan ${STATUS.redDrop}% va undan ko‘p tushgan.`,
  yellow: `Oxirgi jonli darsni qoldirgan, yoki ${STATUS.overdue} va undan ko‘p mavzuni takrorlash kuni o‘tib ketgan, yoki ${STATUS.lessonDays} kundan beri Yonsei 3, 4, 5 da yangi dars tugatmagan, yoki oxirgi 3 ta mashq testining o‘rtachasi ${STATUS.lowTest}% dan past.`,
  green: "Yuqoridagilarning hech biri yo‘q."
};
const DAY = 24 * 60 * 60 * 1000, LAST_STEP = 6, MAX_MEMBERS = 100, CACHE_MS = 15000;
const LIVE_GAP = 15 * 60 * 1000;      // Zoom uzilib, shu vaqt ichida qayta ochilgan dars bitta dars hisoblanadi
const LIVE_FREEZE = 5 * 60 * 1000;    // dars tugagandan shuncha keyin davomati o'zgarmaydi deb olinadi
// Guruhga birdaniga ochib-yopiladigan ruxsatlar. Nomlari index.html dagi COURSE_KEYS va firestore.rules bilan bir xil.
const ACCESS_KEYS = ["liveLesson", "yonsei3", "yonsei4", "yonsei5", "topik34", "topikSoz", "kiboKorean1", "kiboKorean2", "kiboKorean1FinalExam"];
const COURSE_TOPICS = { yonsei3: 30, yonsei4: 30, yonsei5: 52 };
const COURSES = ["yonsei3", "yonsei4", "yonsei5"];   // faollik va holat shu kurslardan
const SCORED = ["yonsei3", "yonsei4"];               // dars uchun ball shu kurslardan; Yonsei 5 ga hech qanday ball (minus ham) yo'q
// index.html dagi takrorlash bo'limi nomlari.
const REVIEW_TITLES = [["yonsei3", /^Foundation · Yonsei 3 · (\d+)-mavzu$/], ["yonsei4", /^Foundation · Yonsei 4 · (\d+)-mavzu$/],
  ["yonsei5", /^Foundation · Yonsei 5 · (\d+)-dars$/], ["topikSoz", /^TOPIK II so‘zlari · (\d+)-mavzu$/]];

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const hasAccess = (d) => Object.values(d || {}).some((v) => v === true);
const accessRef = (db, uid) => db.collection("kiboCourseAccess").doc(uid);
const groupsRef = (db) => db.collection("kiboGroups");
const idOf = (v) => { const s = text(v, 128); if (!s || s.includes("/")) throw new HttpsError("invalid-argument", "So'rov noto'g'ri."); return s; };

function needUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  return request.auth.uid;
}
const isTeacher = async (db, uid) => (await db.collection("teacherProfiles").doc(uid).get()).data()?.active === true;
async function needTeacher(request) {
  const uid = needUser(request);
  if (!await isTeacher(getFirestore(), uid)) throw new HttpsError("permission-denied", "Bu amal faqat o'qituvchi uchun.");
  return uid;
}

// So'zlardan mavzular holati: { "yonsei3:1": { due: eng yaqin muddat yoki 0, done: [[kun, kechikkanmi], ...] } }.
// So'zdagi h[bosqich] - o'sha bosqich takrorlangan kun (1970-yildan beri), kechikkan bo'lsa manfiy.
function summarizeReviews(entries) {
  const topics = new Map();
  for (const x of entries) {
    const title = String(x.sectionTitle || "");
    for (const [course, pattern] of REVIEW_TITLES) {
      const m = title.match(pattern);
      if (!m) continue;
      const key = `${course}:${m[1]}`;
      if (!topics.has(key)) topics.set(key, []);
      topics.get(key).push(x);
      break;
    }
  }
  const out = {};
  for (const [key, words] of topics) {
    const step = Math.min(...words.map((w) => Number(w.step) || 0));
    const dues = words.filter((w) => (Number(w.step) || 0) < LAST_STEP).map((w) => Number(w.due) || 0).filter((d) => d > 0);
    const done = [];
    // Bosqich mavzuning hamma so'zi takrorlangandagina hisoblanadi; bitta so'z kechiksa, mavzu ham kechikkan.
    for (let k = 0; k < Math.min(step, LAST_STEP); k++) {
      const marks = words.map((w) => (Array.isArray(w.h) ? Number(w.h[k]) || 0 : 0)).filter(Boolean);
      if (marks.length) done.push([Math.max(...marks.map(Math.abs)), marks.some((d) => d < 0) ? 1 : 0]);
    }
    out[key] = { due: dues.length ? Math.min(...dues) : 0, done };
  }
  return out;
}

const millis = (v) => (typeof v?.toMillis === "function" ? v.toMillis() : 0);
// O'quvchi o'zi tugatgan darslar: { yonsei3: { 1: tugagan vaqti } }. O'qituvchi "bajarilgan" qilganlari kirmaydi.
async function readLessons(db, uid, course) {
  const snap = await db.collection(`${course}DictationSubmissions`).where("uid", "==", uid)
    .select("topicNumber", "status", "completedAt", "submittedAt", "completedByTeacher").get();
  const out = {};
  snap.forEach((doc) => {
    const d = doc.data(), at = millis(d.completedAt) || millis(d.submittedAt);
    if (COMPLETED_STATUSES.includes(d.status) && !d.completedByTeacher && at) out[Number(d.topicNumber)] = at;
  });
  return out;
}

// Bitta o'quvchining ma'lumoti. Faqat o'zgargan qismi qayta o'qiladi, qolgani kiboGroupScores da saqlangan.
async function readStudent(db, uid, user, saved) {
  const old = saved.exists ? saved.data() : {};
  const data = old.v === 1 ? JSON.parse(old.data) : { lessons: {}, reviews: {} };
  const stamp = user.exists ? `${user.updateTime.seconds}.${user.updateTime.nanoseconds}` : "";
  const counts = await Promise.all(COURSES.map(async (c) =>
    (await db.collection(`${c}DictationSubmissions`).where("uid", "==", uid).count().get()).data().count));
  const changed = COURSES.filter((c, i) => old.v !== 1 || old.counts?.[c] !== counts[i]);
  const reviewChanged = old.v !== 1 || old.stamp !== stamp;
  if (!changed.length && !reviewChanged) return data;
  await Promise.all(changed.map(async (c) => { data.lessons[c] = await readLessons(db, uid, c); }));
  if (reviewChanged) {
    try { data.reviews = user.exists ? summarizeReviews(await readReviewEntries(await user.ref.get())) : {}; }
    // Bitta o'quvchining yozuvi o'qilmasa, butun guruh reytingi to'xtamaydi: oldingi hisob qoladi, keyingi safar qayta o'qiladi.
    catch (e) { console.error("Takrorlash yozuvi o'qilmadi", uid, e); return data; }
  }
  await saved.ref.set({ v: 1, stamp, counts: Object.fromEntries(COURSES.map((c, i) => [c, counts[i]])), data: JSON.stringify(data), updatedAt: Date.now() });
  return data;
}

// Jonli darslar davomati: [{ from, to, seconds: { uid: soniya } }]. Tugagan darsniki dars yozuvining o'zida (attendance)
// saqlanadi, shuning uchun o'quvchilar ro'yxati har bir dars uchun faqat bir marta o'qiladi.
async function readLiveLessons(db, now) {
  const snap = await db.collection("kiboLiveLessons").orderBy("startedAt").get();
  const lessons = await Promise.all(snap.docs.map(async (doc) => {
    const d = doc.data(), ended = Number(d.endedAt) || 0;
    if (typeof d.attendance === "string") return { from: d.startedAt, to: ended, open: false, seconds: JSON.parse(d.attendance) };
    const students = await doc.ref.collection("students").where("firstJoinAt", ">", 0).get(), seconds = {};
    students.forEach((s) => {
      const x = s.data(), open = x.state === "in" ? Math.max(0, Number(x.seenAt || 0) - Number(x.segStart || 0)) / 1000 : 0;
      seconds[s.id] = Math.round((Number(x.seconds) || 0) + open);
    });
    if (ended && now - ended > LIVE_FREEZE) await doc.ref.update({ attendance: JSON.stringify(seconds) });
    return { from: d.startedAt, to: ended || now, open: !ended, seconds };
  }));
  const out = [];
  for (const x of lessons) {
    const last = out[out.length - 1];
    if (!last || x.from - last.to > LIVE_GAP) { out.push(x); continue; }
    last.to = Math.max(last.to, x.to);
    last.open = last.open || x.open;
    last.seconds = { ...last.seconds };
    for (const [uid, n] of Object.entries(x.seconds)) last.seconds[uid] = (last.seconds[uid] || 0) + n;
  }
  return out;
}

// Hisob: students = [{ uid, lessons, reviews, tests, joinedAt }]. startAt bo'lsa, undan oldingi darslar va takrorlashlar kirmaydi.
function scoreGroup(students, live, startAt, now) {
  const start = Number(startAt) || 0, rows = new Map(students.map((s) => [s.uid, { uid: s.uid, lessons: 0, bonus: 0, onTime: 0, late: 0, overdue: 0, missed: 0, live: 0, tests: 0, testPoints: 0 }]));
  const finishes = new Map();
  for (const x of live) if (x.from >= start) for (const [uid, n] of Object.entries(x.seconds)) if (n > POINTS.liveMinutes * 60 && rows.has(uid)) rows.get(uid).live++;
  for (const s of students) {
    for (const course of SCORED) for (const [n, at] of Object.entries(s.lessons?.[course] || {})) {
      if (at < start) continue;
      const key = `${course}:${n}`;
      if (!finishes.has(key)) finishes.set(key, []);
      finishes.get(key).push({ uid: s.uid, at });
    }
    const row = rows.get(s.uid);
    for (const [key, x] of Object.entries(s.tests || {})) if (isScored(key) && x.firstAt >= start) { row.tests++; row.testPoints += testPoints(x); }
    // Guruhga qo'shilgan kuni eskidan kechikib turgan mavzular uchun darrov minus berilmaydi: bir kun muhlat bor.
    const from = Math.max(start, Number(s.joinedAt) || 0);
    for (const [key, t] of Object.entries(s.reviews || {})) {
      const missed = t.due && Math.max(t.due, from) + DAY <= now;
      if (missed) row.missed++;   // holat uchun: hamma kurs
      if (key.startsWith("yonsei5:")) continue;
      for (const [day, late] of t.done) if (day * DAY + DAY / 2 > start) row[late ? "late" : "onTime"]++;
      if (missed) row.overdue++;
    }
  }
  for (const list of finishes.values()) {
    list.sort((a, b) => a.at - b.at || (a.uid < b.uid ? -1 : 1));
    list.forEach((f, i) => { const row = rows.get(f.uid); row.lessons++; row.bonus += Math.max(0, POINTS.firstBonus - i); });
  }
  const out = [...rows.values()].map((r) => ({ ...r,
    total: r.lessons * POINTS.lesson + r.bonus + r.onTime * POINTS.onTime + r.late * POINTS.late + r.overdue * POINTS.overdue + r.live * POINTS.live + r.testPoints }));
  out.sort((a, b) => b.total - a.total || b.lessons - a.lessons);
  out.forEach((r, i) => { r.place = i && out[i - 1].total === r.total ? out[i - 1].place : i + 1; });
  return out;
}

// Yashil, sariq yoki qizil va sabablari. x = { uid, lessons, tests, joinedAt, access, seenAt, done }, lessons - guruh qatnashgan tugagan jonli darslar.
function statusOf(x, overdue, lessons, now) {
  const red = [], yellow = [], days = (at) => Math.floor((now - at) / DAY);
  if (x.access.liveLesson === true) {
    let missed = 0;
    for (const l of lessons.filter((l) => l.from >= x.joinedAt).reverse()) { if ((l.seconds[x.uid] || 0) > POINTS.liveMinutes * 60) break; missed++; }
    if (missed >= STATUS.redMissed) red.push(`oxirgi ${missed} ta jonli darsda qatnashmagan`);
    else if (missed) yellow.push("oxirgi jonli darsda qatnashmagan");
  }
  const tests = Object.values(x.tests || {}).sort((a, b) => a.firstAt - b.firstAt), mean = (l) => l.reduce((n, t) => n + (Number(t.first) || 0), 0) / l.length;
  const finished = COURSES.flatMap((c) => Object.values(x.lessons?.[c] || {})), attended = lessons.filter((l) => l.seconds[x.uid] > 0).map((l) => l.to);
  const active = Math.max(0, x.seenAt, ...finished, ...attended, ...tests.map((t) => t.lastAt || t.firstAt)) || x.joinedAt;
  const idle = active ? days(active) : 0;
  if (idle >= STATUS.redIdleDays) red.push(`${idle} kundan beri saytda hech narsa qilmagan`);
  const recent = tests.slice(-3), before = tests.slice(-6, -3);
  if (recent.length === 3) {
    const now3 = Math.round(mean(recent)), old3 = before.length === 3 ? Math.round(mean(before)) : 0;
    if (old3 - now3 >= STATUS.redDrop) red.push(`mashq testlari natijasi ${old3}% dan ${now3}% ga tushgan`);
    else if (now3 < STATUS.lowTest) yellow.push(`mashq testlari o‘rtachasi ${now3}%`);
  }
  if (overdue >= STATUS.overdue) yellow.push(`${overdue} ta mavzuni takrorlash kuni o‘tib ketgan`);
  // Kursi ochiq va hali tugatmagan bo'lsagina yangi dars kutiladi.
  if (COURSES.some((c) => x.access[c] === true && Math.max(x.done[c] || 0, Object.keys(x.lessons?.[c] || {}).length) < COURSE_TOPICS[c])) {
    const last = Math.max(0, ...finished) || x.joinedAt, wait = last ? days(last) : 0;
    if (wait >= STATUS.lessonDays && idle < STATUS.redIdleDays) yellow.push(`${wait} kundan beri yangi dars tugatmagan`);
  }
  return { status: red.length ? "red" : yellow.length ? "yellow" : "green", reasons: [...red, ...yellow] };
}

const cache = new Map();
async function rankGroup(db, doc) {
  const g = doc.data(), key = `${doc.id}:${doc.updateTime.seconds}.${doc.updateTime.nanoseconds}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_MS) cache.delete(k);
  const promise = (async () => {
    const uids = g.members || [];
    if (!uids.length) return [];
    const [users, saved, tests, access, progress] = await Promise.all([
      db.getAll(...uids.map((u) => db.collection("users").doc(u)), { fieldMask: ["profileName", "accountDisplayName", "profileImage", "updatedAt"] }),
      db.getAll(...uids.map((u) => db.collection("kiboGroupScores").doc(u))),
      db.getAll(...uids.map((u) => db.collection("kiboMashqTests").doc(u))),
      db.getAll(...uids.map((u) => accessRef(db, u))),
      db.getAll(...uids.map((u) => db.collection("kiboStudentCourseProgress").doc(u)), { fieldMask: ["updatedAt", ...COURSES.map((c) => `courses.${c}.completedTopics`)] })]);
    const now = Date.now(), live = await readLiveLessons(db, now), students = [];
    // Takrorlash yozuvi katta bo'lishi mumkin, shuning uchun beshtadan o'qiladi.
    for (let i = 0; i < uids.length; i += 5) {
      students.push(...await Promise.all(uids.slice(i, i + 5).map(async (uid, j) =>
        ({ uid, joinedAt: g.joined?.[uid] || 0, tests: tests[i + j].data()?.topics, access: access[i + j].data() || {},
          seenAt: Math.max(millis(users[i + j].data()?.updatedAt), millis(progress[i + j].data()?.updatedAt)),
          done: Object.fromEntries(COURSES.map((c) => [c, progress[i + j].data()?.courses?.[c]?.completedTopics?.length || 0])), ...await readStudent(db, uid, users[i + j], saved[i + j]) }))));
    }
    const names = await readStudentNames(db, uids), profiles = new Map(users.map((s) => [s.id, s.data() || {}]));
    // Jonli dars hamma guruhga umumiy: shu guruhdan hech kim qatnashmagan dars davomatga kirmaydi.
    const ours = live.filter((l) => !l.open && uids.some((u) => l.seconds[u] > POINTS.liveMinutes * 60)), byId = new Map(students.map((x) => [x.uid, x]));
    return scoreGroup(students, live, g.startAt, now).map(({ missed, ...r }) => {
      const p = profiles.get(r.uid), own = text(p.profileName, 80);
      // Guruhdoshlarga profilda yozilgan ism ko'rinadi, o'qituvchiga ism-familiya. Email hech kimga yuborilmaydi.
      return { ...r, ...statusOf(byId.get(r.uid), missed, ours, now), publicName: (own.includes("@") ? "" : own) || names.get(r.uid) || "", realName: names.get(r.uid) || "", photoURL: String(p.profileImage || "") };
    });
  })();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

const options = { memory: "512MiB" };

// O'quvchi: o'zi qo'shilgan guruhlar. O'qituvchi: groupId bilan istalgan guruh.
exports.getGroupRanking = onCall(options, async (request) => {
  const uid = needUser(request), db = getFirestore();
  let docs, teacher = false;
  if (request.data?.groupId) {
    await needTeacher(request);
    teacher = true;
    const doc = await groupsRef(db).doc(idOf(request.data.groupId)).get();
    if (!doc.exists) throw new HttpsError("not-found", "Guruh topilmadi.");
    docs = [doc];
  } else {
    docs = (await groupsRef(db).where("members", "array-contains", uid).get()).docs;
  }
  const groups = await Promise.all(docs.map(async (doc) => ({
    id: doc.id, name: doc.data().name, startAt: doc.data().startAt || null,
    // Holat va sabablari faqat o'qituvchiga yuboriladi.
    rows: (await rankGroup(db, doc)).map(({ uid: id, realName, publicName, status, reasons, ...r }) =>
      ({ ...r, name: (teacher ? realName : publicName) || "KIBO o‘quvchisi", me: id === uid, ...(teacher ? { uid: id, status, reasons } : {}) }))
  })));
  groups.sort((a, b) => a.name.localeCompare(b.name, "uz"));
  return { points: POINTS, groups, ...(teacher ? { statusRules: STATUS_RULES } : {}) };
});

// O'qituvchi: guruhdagi har bir o'quvchining bugun va undan oldin takrorlanishi kerak bo'lgan so'zlari soni,
// guruhning hamma kurslari bo'yicha birga. Guruh kursi - guruhga ochilgan yoki hamma a'zosida ochiq kurs.
exports.getGroupReviewDue = onCall(options, async (request) => {
  await needTeacher(request);
  const db = getFirestore(), doc = await groupsRef(db).doc(idOf(request.data?.groupId)).get();
  if (!doc.exists) throw new HttpsError("not-found", "Guruh topilmadi.");
  const g = doc.data(), uids = g.members || [];
  if (!uids.length) return { courses: [], rows: [] };
  const access = (await db.getAll(...uids.map((u) => accessRef(db, u)))).map((d) => d.data() || {});
  const courses = ACCESS_KEYS.filter((c) => REVIEW_PREFIX[c] && ((g.courses || []).includes(c) || access.every((a) => a[c] === true)));
  if (!courses.length) return { courses, rows: [] };
  const names = await readStudentNames(db, uids), rows = [];
  // Takrorlash yozuvi katta bo'lishi mumkin, shuning uchun beshtadan o'qiladi.
  for (let i = 0; i < uids.length; i += 5) {
    rows.push(...await Promise.all(uids.slice(i, i + 5).map(async (uid) => {
      const row = { uid, name: names.get(uid) || "KIBO o‘quvchisi", due: null };
      try {
        const user = await db.collection("users").doc(uid).get();
        row.due = user.exists ? dueNow(await readReviewEntries(user), courses).length : 0;
      } catch (e) { console.error("Takrorlash yozuvi o'qilmadi", uid, e); }
      return row;
    })));
  }
  rows.sort((a, b) => (b.due ?? -1) - (a.due ?? -1) || a.name.localeCompare(b.name, "uz"));
  return { courses, rows };
});

// ---------- Guruh a'zolari va guruh orqali beriladigan ruxsatlar ----------
// Guruh yozuvida: courses - guruhga ochilgan ruxsatlar; granted - { ruxsat: [uid] }, shu ruxsatni aynan guruh ochib bergan
// o'quvchilar; pending - saytga hali kirmagan o'quvchilarning emaillari. Guruhga yopilganda faqat granted dagilar yopiladi:
// o'qituvchi alohida bergan ruxsat va boshqa guruh ochib turgan ruxsat qoladi.
async function changeGroups(db, work) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(groupsRef(db));
    const groups = new Map(snap.docs.map((d) => [d.id, { courses: [], granted: {}, pending: [], members: [], joined: {}, ...d.data() }]));
    const access = new Map(), patches = new Map(), dirty = new Set(), removed = new Set();
    const given = (g, key) => g.granted[key] || [];
    const set = (uid, key, value) => {
      access.get(uid)[key] = value;
      patches.set(uid, { ...patches.get(uid), [key]: value });
    };
    const byOther = (id, key, uid) => [...groups].some(([other, g]) => other !== id && !removed.has(other) && given(g, key).includes(uid));
    const s = {
      groups,
      touch: (id) => dirty.add(id),
      remove: (id) => removed.add(id),
      // Ruxsatlar yozishdan oldin o'qilishi kerak.
      load: async (uids) => {
        const need = [...new Set(uids)].filter((u) => !access.has(u));
        if (need.length) (await tx.getAll(...need.map((u) => accessRef(db, u)))).forEach((d) => access.set(d.id, { ...d.data() }));
      },
      give: (id, uids, keys) => {
        const g = groups.get(id);
        for (const key of keys) for (const uid of uids) {
          const had = access.get(uid)[key] === true;
          if (!had) set(uid, key, true);
          if ((!had || byOther(id, key, uid)) && !given(g, key).includes(uid)) g.granted[key] = [...given(g, key), uid];
        }
        dirty.add(id);
      },
      // all: alohida berilgan ruxsat ham yopiladi.
      take: (id, uids, keys, all) => {
        const g = groups.get(id);
        for (const key of keys) for (const uid of uids) {
          const mine = given(g, key).includes(uid);
          if (mine) g.granted[key] = given(g, key).filter((u) => u !== uid);
          if (access.get(uid)[key] === true && (all || (mine && !byOther(id, key, uid)))) set(uid, key, false);
        }
        dirty.add(id);
      }
    };
    const { result, teacher, emails = new Map() } = await work(s);
    for (const [uid, patch] of patches) {
      tx.set(accessRef(db, uid), { uid, email: String(access.get(uid).email || emails.get(uid) || ""), grantedBy: teacher, updatedAt: FieldValue.serverTimestamp(), ...patch }, { merge: true });
    }
    for (const id of removed) tx.delete(groupsRef(db).doc(id));
    for (const id of dirty) if (!removed.has(id)) tx.set(groupsRef(db).doc(id), { ...groups.get(id), updatedAt: Date.now() });
    return result;
  });
}

const EMAIL = /^[^\s@,;/]+@[^\s@,;/]+\.[^\s@,;/]+$/;
function readEmails(list) {
  const out = [...new Set((Array.isArray(list) ? list : []).map((v) => text(v, 254).toLowerCase()).filter(Boolean))];
  const wrong = out.find((e) => !EMAIL.test(e));
  if (wrong) throw new HttpsError("invalid-argument", `Email noto'g'ri yozilgan: ${wrong}`);
  if (out.length > MAX_MEMBERS) throw new HttpsError("invalid-argument", `Birdaniga ko'pi bilan ${MAX_MEMBERS} ta email yozing.`);
  return out;
}
// Hisoblar faqat Firebase Authentication dan qidiriladi: users yozuvini o'quvchining o'zi o'zgartira oladi.
async function readAccounts(ids) {
  const users = [];
  for (let i = 0; i < ids.length; i += 100) users.push(...(await getAuth().getUsers(ids.slice(i, i + 100))).users);
  return users;
}
const findByEmail = async (emails) => new Map((await readAccounts(emails.map((email) => ({ email }))))
  .filter((u) => u.emailVerified && u.email).map((u) => [u.email.toLowerCase(), u.uid]));

// Emaili guruhga oldindan yozilgan o'quvchi saytga kirdi: guruhga a'zo bo'ladi va guruhga ochilgan kurslar unga ham ochiladi.
const joinPending = (db, found) => changeGroups(db, async (s) => {
  const ids = [...s.groups].filter(([, g]) => g.pending.some((e) => found.has(e))).map(([id]) => id);
  let teacher = "", joined = 0;
  await s.load([...found.values()]);
  for (const id of ids) {
    const g = s.groups.get(id), fresh = g.pending.filter((e) => found.has(e)).map((e) => found.get(e)).filter((u) => !g.members.includes(u));
    g.pending = g.pending.filter((e) => !found.has(e));
    g.members = [...g.members, ...fresh];
    fresh.forEach((u) => { g.joined[u] = Date.now(); });
    s.give(id, fresh, g.courses);
    teacher = teacher || g.createdBy; joined += fresh.length;
  }
  return { result: joined, teacher, emails: new Map([...found].map(([e, u]) => [u, e])) };
});

// O'quvchi kirganda sahifa bir marta chaqiradi.
exports.joinInvitedGroups = onCall(async (request) => {
  const uid = needUser(request), token = request.auth.token, email = String(token.email || "").toLowerCase(), db = getFirestore();
  if (!email || token.email_verified !== true) return { joined: 0 };
  if ((await groupsRef(db).where("pending", "array-contains", email).limit(1).get()).empty) return { joined: 0 };
  return { joined: await joinPending(db, new Map([[email, uid]])) };
});

// Guruhlar, ularning a'zolari va ruxsati bor boshqa o'quvchilar.
exports.getTeacherGroups = onCall(async (request) => {
  await needTeacher(request);
  const db = getFirestore();
  let groups = await groupsRef(db).get();
  const waiting = [...new Set(groups.docs.flatMap((d) => d.data().pending || []))];
  if (waiting.length) {
    try {
      const found = await findByEmail(waiting);
      if (found.size && await joinPending(db, found)) groups = await groupsRef(db).get();
    } catch (e) { console.warn("Kutilayotgan o'quvchilar tekshirilmadi", e?.code || e?.message); }
  }
  const snap = await db.collection("kiboCourseAccess").get(), access = new Map(snap.docs.map((d) => [d.id, d.data()]));
  const ids = [...new Set([...snap.docs.filter((d) => hasAccess(d.data())).map((d) => d.id), ...groups.docs.flatMap((d) => d.data().members || [])])];
  const names = await readStudentNames(db, ids), noEmail = ids.filter((u) => !access.get(u)?.email);
  const emails = new Map((await readAccounts(noEmail.map((uid) => ({ uid })))).map((u) => [u.uid, u.email]));
  const students = ids.map((uid) => ({ uid, name: names.get(uid) || "", email: text(access.get(uid)?.email || emails.get(uid), 200) }))
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, "uz"));
  return { students, groups: groups.docs.map((doc) => {
    const d = doc.data(), members = d.members || [];
    return { id: doc.id, name: d.name, startAt: d.startAt || null, members, pending: d.pending || [], access: ACCESS_KEYS.map((key) => ({
      key, open: (d.courses || []).includes(key), count: members.filter((u) => access.get(u)?.[key] === true).length })) };
  }).sort((a, b) => a.name.localeCompare(b.name, "uz")) };
});

// Guruh formasida yozilgan emaillar: saytda hisobi borlar uid va ismi bilan qaytadi.
exports.findStudentsByEmail = onCall(async (request) => {
  await needTeacher(request);
  const emails = readEmails(request.data?.emails), found = await findByEmail(emails);
  const names = await readStudentNames(getFirestore(), [...found.values()]);
  return { students: emails.map((email) => ({ email, uid: found.get(email) || "", name: names.get(found.get(email)) || "" })) };
});

exports.saveTeacherGroup = onCall(async (request) => {
  const teacher = await needTeacher(request), db = getFirestore();
  const name = text(request.data?.name, 60), startAt = Number(request.data?.startAt) || null;
  const emails = readEmails(request.data?.emails), found = await findByEmail(emails);
  const wanted = [...new Set([...(Array.isArray(request.data?.members) ? request.data.members : []).map(idOf), ...found.values()])];
  const pending = emails.filter((e) => !found.has(e)), size = wanted.length + pending.length;
  if (!name) throw new HttpsError("invalid-argument", "Guruh nomini yozing.");
  if (!size) throw new HttpsError("invalid-argument", "Kamida bitta o'quvchini tanlang yoki emailini yozing.");
  if (size > MAX_MEMBERS) throw new HttpsError("invalid-argument", `Bitta guruhda ko'pi bilan ${MAX_MEMBERS} ta o'quvchi bo'ladi.`);
  if (startAt !== null && !(startAt > 0 && startAt < Date.now() + 366 * DAY)) throw new HttpsError("invalid-argument", "Sana noto'g'ri.");
  const access = wanted.length ? await db.getAll(...wanted.map((u) => accessRef(db, u))) : [];
  const accounts = new Map((await readAccounts(wanted.map((uid) => ({ uid })))).map((u) => [u.uid, String(u.email || "").toLowerCase()]));
  if (access.some((d) => !d.exists && !accounts.has(d.id))) throw new HttpsError("failed-precondition", "Tanlangan o'quvchilardan birining hisobi topilmadi. Ro'yxatni yangilab, qayta saqlang.");
  const editing = request.data?.groupId ? idOf(request.data.groupId) : "", id = editing || groupsRef(db).doc().id;
  return changeGroups(db, async (s) => {
    if (editing && !s.groups.has(id)) throw new HttpsError("not-found", "Bu guruh o'chirilgan.");
    const now = Date.now(), old = s.groups.get(id) || { courses: [], granted: {}, members: [], joined: {}, createdAt: now, createdBy: teacher };
    const added = wanted.filter((u) => !old.members.includes(u)), left = old.members.filter((u) => !wanted.includes(u));
    await s.load([...added, ...left]);
    s.groups.set(id, { ...old, name, startAt, members: wanted, pending, joined: Object.fromEntries(wanted.map((u) => [u, old.joined[u] || now])) });
    // Yangi a'zoga guruhga ochilgan kurslar ochiladi, guruhdan chiqqan o'quvchida guruh ochgani yopiladi.
    s.give(id, added, old.courses);
    s.take(id, left, ACCESS_KEYS);
    return { teacher, emails: accounts, result: { ok: true, id, members: wanted.length, pending: pending.length } };
  });
});

// Butun guruhga bitta kurs yoki jonli darsni ochish-yopish. all: yopishda alohida berilgan ruxsatlar ham yopiladi.
exports.setGroupAccess = onCall(async (request) => {
  const teacher = await needTeacher(request), db = getFirestore(), id = idOf(request.data?.groupId);
  const key = String(request.data?.key || ""), open = request.data?.open === true, all = request.data?.all === true;
  if (!ACCESS_KEYS.includes(key)) throw new HttpsError("invalid-argument", "Kurs noto'g'ri.");
  const members = (await groupsRef(db).doc(id).get()).data()?.members || [];
  const accounts = new Map((await readAccounts(members.map((uid) => ({ uid })))).map((u) => [u.uid, String(u.email || "").toLowerCase()]));
  return changeGroups(db, async (s) => {
    const g = s.groups.get(id);
    if (!g) throw new HttpsError("not-found", "Bu guruh o'chirilgan.");
    await s.load(g.members);
    g.courses = open ? [...new Set([...g.courses, key])] : g.courses.filter((k) => k !== key);
    if (open) s.give(id, g.members, [key]); else s.take(id, g.members, [key], all);
    return { teacher, emails: accounts, result: { ok: true } };
  });
});

// "Ruxsatlar" bo'limida o'quvchiga alohida ruxsat berildi: endi guruh yopilsa ham bu ruxsat o'zida qoladi.
exports.keepStudentAccess = onCall(async (request) => {
  const teacher = await needTeacher(request), uid = idOf(request.data?.uid), keys = Array.isArray(request.data?.keys) ? request.data.keys : [];
  return changeGroups(getFirestore(), async (s) => {
    for (const [id, g] of s.groups) for (const key of ACCESS_KEYS) if (keys.includes(key) && g.granted[key]?.includes(uid)) {
      g.granted[key] = g.granted[key].filter((u) => u !== uid);
      s.touch(id);
    }
    return { teacher, result: { ok: true } };
  });
});

// Guruh o'chirilsa, guruh ochib bergan ruxsatlar ham yopiladi.
exports.deleteTeacherGroup = onCall(async (request) => {
  const teacher = await needTeacher(request), id = idOf(request.data?.groupId);
  return changeGroups(getFirestore(), async (s) => {
    const g = s.groups.get(id);
    if (g) { await s.load(g.members); s.take(id, g.members, ACCESS_KEYS); s.remove(id); }
    return { teacher, result: { ok: true } };
  });
});
