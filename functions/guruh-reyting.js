"use strict";

// Guruhlar va guruh reytingi. Guruhlarni o'qituvchi tuzadi, o'quvchi faqat o'z guruhining reytingini ko'radi.
// kiboGroups va kiboGroupScores uchun firestore.rules da ruxsat yo'q: brauzer ularni to'g'ridan-to'g'ri o'qiy olmaydi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore } = require("firebase-admin/firestore");
const { readReviewEntries } = require("./review-store");
const { readStudentNames } = require("./student-name");
const { COMPLETED_STATUSES } = require("./diktant");
const { testPoints, MAX_POINTS } = require("./mashq-test");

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
const DAY = 24 * 60 * 60 * 1000, LAST_STEP = 6, MAX_MEMBERS = 100, CACHE_MS = 15000;
const LIVE_GAP = 15 * 60 * 1000;      // Zoom uzilib, shu vaqt ichida qayta ochilgan dars bitta dars hisoblanadi
const LIVE_FREEZE = 5 * 60 * 1000;    // dars tugagandan shuncha keyin davomati o'zgarmaydi deb olinadi
const COURSES = ["yonsei3", "yonsei4", "yonsei5"];
// index.html dagi takrorlash bo'limi nomlari.
const REVIEW_TITLES = [["yonsei3", /^Foundation · Yonsei 3 · (\d+)-mavzu$/], ["yonsei4", /^Foundation · Yonsei 4 · (\d+)-mavzu$/],
  ["yonsei5", /^Foundation · Yonsei 5 · (\d+)-dars$/], ["topikSoz", /^TOPIK II so‘zlari · (\d+)-mavzu$/]];

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const hasAccess = (d) => Object.values(d || {}).some((v) => v === true);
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
  if (reviewChanged) data.reviews = user.exists ? summarizeReviews(await readReviewEntries(await user.ref.get())) : {};
  await saved.ref.set({ v: 1, stamp, counts: Object.fromEntries(COURSES.map((c, i) => [c, counts[i]])), data: JSON.stringify(data), updatedAt: Date.now() });
  return data;
}

// Jonli darslar davomati: [{ from, to, seconds: { uid: soniya } }]. Tugagan darsniki dars yozuvining o'zida (attendance)
// saqlanadi, shuning uchun o'quvchilar ro'yxati har bir dars uchun faqat bir marta o'qiladi.
async function readLiveLessons(db, now) {
  const snap = await db.collection("kiboLiveLessons").orderBy("startedAt").get();
  const lessons = await Promise.all(snap.docs.map(async (doc) => {
    const d = doc.data(), ended = Number(d.endedAt) || 0;
    if (typeof d.attendance === "string") return { from: d.startedAt, to: ended, seconds: JSON.parse(d.attendance) };
    const students = await doc.ref.collection("students").where("firstJoinAt", ">", 0).get(), seconds = {};
    students.forEach((s) => {
      const x = s.data(), open = x.state === "in" ? Math.max(0, Number(x.seenAt || 0) - Number(x.segStart || 0)) / 1000 : 0;
      seconds[s.id] = Math.round((Number(x.seconds) || 0) + open);
    });
    if (ended && now - ended > LIVE_FREEZE) await doc.ref.update({ attendance: JSON.stringify(seconds) });
    return { from: d.startedAt, to: ended || now, seconds };
  }));
  const out = [];
  for (const x of lessons) {
    const last = out[out.length - 1];
    if (!last || x.from - last.to > LIVE_GAP) { out.push(x); continue; }
    last.to = Math.max(last.to, x.to);
    last.seconds = { ...last.seconds };
    for (const [uid, n] of Object.entries(x.seconds)) last.seconds[uid] = (last.seconds[uid] || 0) + n;
  }
  return out;
}

// Hisob: students = [{ uid, lessons, reviews, tests, joinedAt }]. startAt bo'lsa, undan oldingi darslar va takrorlashlar kirmaydi.
function scoreGroup(students, live, startAt, now) {
  const start = Number(startAt) || 0, rows = new Map(students.map((s) => [s.uid, { uid: s.uid, lessons: 0, bonus: 0, onTime: 0, late: 0, overdue: 0, live: 0, tests: 0, testPoints: 0 }]));
  const finishes = new Map();
  for (const x of live) if (x.from >= start) for (const [uid, n] of Object.entries(x.seconds)) if (n > POINTS.liveMinutes * 60 && rows.has(uid)) rows.get(uid).live++;
  for (const s of students) {
    for (const course of COURSES) for (const [n, at] of Object.entries(s.lessons?.[course] || {})) {
      if (at < start) continue;
      const key = `${course}:${n}`;
      if (!finishes.has(key)) finishes.set(key, []);
      finishes.get(key).push({ uid: s.uid, at });
    }
    const row = rows.get(s.uid);
    for (const x of Object.values(s.tests || {})) if (x.firstAt >= start) { row.tests++; row.testPoints += testPoints(x); }
    // Guruhga qo'shilgan kuni eskidan kechikib turgan mavzular uchun darrov minus berilmaydi: bir kun muhlat bor.
    const from = Math.max(start, Number(s.joinedAt) || 0);
    for (const t of Object.values(s.reviews || {})) {
      for (const [day, late] of t.done) if (day * DAY + DAY / 2 > start) row[late ? "late" : "onTime"]++;
      if (t.due && Math.max(t.due, from) + DAY <= now) row.overdue++;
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

const cache = new Map();
async function rankGroup(db, doc) {
  const g = doc.data(), key = `${doc.id}:${doc.updateTime.seconds}.${doc.updateTime.nanoseconds}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_MS) cache.delete(k);
  const promise = (async () => {
    const uids = g.members || [];
    if (!uids.length) return [];
    const access = await db.getAll(...uids.map((u) => db.collection("kiboCourseAccess").doc(u)));
    const allowed = access.filter((s) => hasAccess(s.data())).map((s) => s.id);
    if (!allowed.length) return [];
    const [users, saved, tests] = await Promise.all([
      db.getAll(...allowed.map((u) => db.collection("users").doc(u)), { fieldMask: ["profileName", "accountDisplayName", "profileImage"] }),
      db.getAll(...allowed.map((u) => db.collection("kiboGroupScores").doc(u))),
      db.getAll(...allowed.map((u) => db.collection("kiboMashqTests").doc(u)))]);
    const live = await readLiveLessons(db, Date.now()), students = [];
    // Takrorlash yozuvi katta bo'lishi mumkin, shuning uchun beshtadan o'qiladi.
    for (let i = 0; i < allowed.length; i += 5) {
      students.push(...await Promise.all(allowed.slice(i, i + 5).map(async (uid, j) =>
        ({ uid, joinedAt: g.joined?.[uid] || 0, tests: tests[i + j].data()?.topics, ...await readStudent(db, uid, users[i + j], saved[i + j]) }))));
    }
    const names = await readStudentNames(db, allowed), profiles = new Map(users.map((s) => [s.id, s.data() || {}]));
    return scoreGroup(students, live, g.startAt, Date.now()).map((r) => {
      const p = profiles.get(r.uid), own = text(p.profileName, 80);
      // Guruhdoshlarga profilda yozilgan ism ko'rinadi, o'qituvchiga ism-familiya. Email hech kimga yuborilmaydi.
      return { ...r, publicName: (own.includes("@") ? "" : own) || names.get(r.uid) || "", realName: names.get(r.uid) || "", photoURL: String(p.profileImage || "") };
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
    const access = await db.collection("kiboCourseAccess").doc(uid).get();
    if (!hasAccess(access.data())) return { points: POINTS, groups: [] };
    docs = (await groupsRef(db).where("members", "array-contains", uid).get()).docs;
  }
  const groups = await Promise.all(docs.map(async (doc) => ({
    id: doc.id, name: doc.data().name, startAt: doc.data().startAt || null,
    rows: (await rankGroup(db, doc)).map(({ uid: id, realName, publicName, ...r }) =>
      ({ ...r, name: (teacher ? realName : publicName) || "KIBO o‘quvchisi", me: id === uid, ...(teacher ? { uid: id } : {}) }))
  })));
  groups.sort((a, b) => a.name.localeCompare(b.name, "uz"));
  return { points: POINTS, groups };
});

// Guruhlar va qo'shish mumkin bo'lgan (kamida bitta ruxsati bor) o'quvchilar.
exports.getTeacherGroups = onCall(async (request) => {
  await needTeacher(request);
  const db = getFirestore();
  const [groups, access] = await Promise.all([groupsRef(db).get(), db.collection("kiboCourseAccess").get()]);
  const allowed = access.docs.filter((d) => hasAccess(d.data()));
  const names = await readStudentNames(db, allowed.map((d) => d.id)), ids = new Set(allowed.map((d) => d.id));
  const students = allowed.map((d) => ({ uid: d.id, name: names.get(d.id) || "", email: text(d.data().email, 200) }))
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, "uz"));
  return { students, groups: groups.docs.map((d) => ({ id: d.id, name: d.data().name, startAt: d.data().startAt || null,
    members: (d.data().members || []).filter((u) => ids.has(u)) })).sort((a, b) => a.name.localeCompare(b.name, "uz")) };
});

exports.saveTeacherGroup = onCall(async (request) => {
  const teacher = await needTeacher(request), db = getFirestore();
  const name = text(request.data?.name, 60), startAt = Number(request.data?.startAt) || null;
  const wanted = [...new Set((Array.isArray(request.data?.members) ? request.data.members : []).map(idOf))];
  if (!name) throw new HttpsError("invalid-argument", "Guruh nomini yozing.");
  if (!wanted.length) throw new HttpsError("invalid-argument", "Kamida bitta o'quvchini tanlang.");
  if (wanted.length > MAX_MEMBERS) throw new HttpsError("invalid-argument", `Bitta guruhda ko'pi bilan ${MAX_MEMBERS} ta o'quvchi bo'ladi.`);
  if (startAt !== null && !(startAt > 0 && startAt < Date.now() + 366 * DAY)) throw new HttpsError("invalid-argument", "Sana noto'g'ri.");
  const access = await db.getAll(...wanted.map((u) => db.collection("kiboCourseAccess").doc(u)));
  const members = access.filter((s) => hasAccess(s.data())).map((s) => s.id);
  if (members.length !== wanted.length) throw new HttpsError("failed-precondition", "Tanlangan o'quvchilardan birida ruxsat yo'q. Ro'yxatni yangilab, qayta saqlang.");
  const ref = request.data?.groupId ? groupsRef(db).doc(idOf(request.data.groupId)) : groupsRef(db).doc();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref), old = snap.data() || {}, now = Date.now();
    if (request.data?.groupId && !snap.exists) throw new HttpsError("not-found", "Bu guruh o'chirilgan.");
    tx.set(ref, { name, startAt, members, joined: Object.fromEntries(members.map((u) => [u, old.joined?.[u] || now])),
      createdAt: old.createdAt || now, createdBy: old.createdBy || teacher, updatedAt: now });
  });
  return { ok: true, id: ref.id };
});

exports.deleteTeacherGroup = onCall(async (request) => {
  await needTeacher(request);
  await groupsRef(getFirestore()).doc(idOf(request.data?.groupId)).delete();
  return { ok: true };
});
