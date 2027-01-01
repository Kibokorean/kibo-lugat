"use strict";

// Jonli darslar: Zoom darsi sayt ichida ochiladi, davomat va navbat shu yerda yuritiladi.
// Zoom kalitlari faqat serverda turadi (kiboLiveSettings/zoom), brauzerga qaytarilmaydi.
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { createHmac, randomUUID, timingSafeEqual } = require("crypto");
const { readStudentNames } = require("./student-name");

const STALE_MS = 75 * 1000;            // shuncha vaqt signal kelmasa, o'quvchi darsda emas
const SIGNATURE_SECONDS = 6 * 60 * 60; // Zoom imzosi amal qiladigan vaqt
const MAX_LESSON_MS = 10 * 60 * 60 * 1000;
const ACCESS_KEY = "liveLesson";

const currentRef = (db) => db.collection("kiboLive").doc("current");
const settingsRef = (db) => db.collection("kiboLiveSettings").doc("zoom");
const lessonRef = (db, id) => db.collection("kiboLiveLessons").doc(id);
const studentRef = (db, id, uid) => lessonRef(db, id).collection("students").doc(uid);
const hmac = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const idOf = (v) => { const s = text(v, 128); if (!s || s.includes("/")) throw new HttpsError("invalid-argument", "So'rov noto'g'ri."); return s; };

function needUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  return request.auth.uid;
}
async function needTeacher(request) {
  const uid = needUser(request);
  const snap = await getFirestore().collection("teacherProfiles").doc(uid).get();
  if (snap.data()?.active !== true) throw new HttpsError("permission-denied", "Bu amal faqat o'qituvchi uchun.");
  return uid;
}

// Zoom Meeting SDK imzosi: role 0, ya'ni o'quvchi hech qachon boshlovchi bo'lolmaydi.
function meetingSignature(clientId, clientSecret, meetingNumber, nowMs = Date.now()) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(nowMs / 1000) - 30, exp = iat + SIGNATURE_SECONDS;
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ appKey: clientId, mn: meetingNumber, role: 0, iat, exp, tokenExp: exp, video_webrtc_mode: 1 })}`;
  return `${body}.${createHmac("sha256", clientSecret).update(body).digest("base64url")}`;
}

// O'quvchi darsda bo'lgan bo'lakni yopadi. Signal uzilgan bo'lsa, oxirgi signalgacha sanaydi.
function closeSegment(d, now) {
  const from = Number(d.segStart || 0), last = Number(d.seenAt || from);
  const end = now - last > STALE_MS ? last : now;
  return { end, seconds: Number(d.seconds || 0) + Math.max(0, Math.round((end - from) / 1000)) };
}

async function finishLesson(db, lessonId, now = Date.now()) {
  const students = await lessonRef(db, lessonId).collection("students").get();
  const writer = db.bulkWriter();
  let present = 0;
  students.forEach((s) => {
    const d = s.data();
    if (d.firstJoinAt) present++;
    if (d.state !== "in") { if (d.turn === "now") writer.update(s.ref, { turn: "done" }); return; }
    const { end, seconds } = closeSegment(d, now);
    const stayed = now - Number(d.seenAt || 0) <= STALE_MS;
    writer.update(s.ref, { state: stayed ? "stayed" : "out", leftAt: end, seconds, ...(d.turn === "now" ? { turn: "done" } : {}) });
  });
  writer.set(lessonRef(db, lessonId), { endedAt: now, total: students.size, present }, { merge: true });
  await writer.close();
}

// Dars ochiladi. Ochiq dars bo'lsa, yangisi yaratilmaydi.
async function openLesson(db, { source, zoomUuid = "", teacher = "" }) {
  const now = Date.now();
  const result = await db.runTransaction(async (tx) => {
    const cur = (await tx.get(currentRef(db))).data() || {};
    // Zoom bitta xabarni qayta yuborishi mumkin: tugagan dars qayta ochilmaydi.
    if (zoomUuid && !cur.active && cur.zoomUuid === zoomUuid) return { lessonId: cur.lessonId, created: false };
    const sameMeeting = !zoomUuid || !cur.zoomUuid || cur.zoomUuid === zoomUuid;
    if (cur.active && sameMeeting && now - Number(cur.startedAt) < MAX_LESSON_MS) {
      if (zoomUuid && !cur.zoomUuid) tx.set(currentRef(db), { zoomUuid }, { merge: true });
      return { lessonId: cur.lessonId, created: false };
    }
    const id = randomUUID();
    tx.set(currentRef(db), { active: true, lessonId: id, startedAt: now, zoomUuid });
    tx.set(lessonRef(db, id), { startedAt: now, endedAt: null, source, teacher });
    return { lessonId: id, created: true, previous: cur.active ? cur.lessonId : "" };
  });
  if (result.previous) await finishLesson(db, result.previous, now);
  if (result.created) await fillRoster(db, result.lessonId);
  return result;
}

async function fillRoster(db, lessonId) {
  const access = await db.collection("kiboCourseAccess").where(ACCESS_KEY, "==", true).get();
  const names = await readStudentNames(db, access.docs.map((d) => d.id));
  const writer = db.bulkWriter();
  // O'quvchi ro'yxatdan oldin kirib ulgurgan bo'lsa, uning yozuvi saqlanib qoladi.
  writer.onWriteError((e) => e.code !== 6 && e.failedAttempts < 3);
  access.docs.forEach((d) => {
    writer.create(studentRef(db, lessonId, d.id), {
      uid: d.id, name: names.get(d.id) || "", email: text(d.data().email, 200), state: "waiting", turn: "waiting", turnCount: 0, seconds: 0
    }).catch((e) => { if (e.code !== 6) console.error("Ro'yxatga yozilmadi", d.id, e); });
  });
  await writer.close();
}

async function closeLesson(db, matches) {
  const closed = await db.runTransaction(async (tx) => {
    const cur = (await tx.get(currentRef(db))).data();
    if (!cur?.active || !matches(cur)) return "";
    tx.set(currentRef(db), { active: false, endedAt: Date.now() }, { merge: true });
    return cur.lessonId;
  });
  if (closed) await finishLesson(db, closed);
  return !!closed;
}

// Brauzerdan keladigan signal. sessionId eski oynaning yangisini "chiqdi" qilib qo'yishining oldini oladi.
async function markPresence(uid, lessonId, sessionId, left) {
  const db = getFirestore(), ref = studentRef(db, lessonId, uid);
  return db.runTransaction(async (tx) => {
    const [curSnap, snap] = await tx.getAll(currentRef(db), ref);
    const cur = curSnap.data(), d = snap.data(), now = Date.now();
    if (!cur?.active || cur.lessonId !== lessonId) return { active: false };
    if (!d || !sessionId || d.sessionId !== sessionId) return { active: true, replaced: true };
    if (left) {
      if (d.state === "in") { const c = closeSegment(d, now); tx.update(ref, { state: "out", leftAt: c.end, seconds: c.seconds, question: 0 }); }
      return { active: true };
    }
    const patch = { seenAt: now };
    if (d.state !== "in") Object.assign(patch, { state: "in", segStart: now, joins: Number(d.joins || 0) + 1, ...(d.firstJoinAt ? {} : { firstJoinAt: now }) });
    else if (now - Number(d.seenAt || 0) > STALE_MS) Object.assign(patch, { segStart: now, seconds: closeSegment(d, now).seconds, joins: Number(d.joins || 0) + 1 });
    tx.update(ref, patch);
    return { active: true };
  });
}

exports.saveLiveSettings = onCall(async (request) => {
  const teacher = await needTeacher(request);
  const d = request.data || {};
  const meetingNumber = text(d.meetingNumber, 40).replace(/\D/g, "");
  if (!/^\d{9,12}$/.test(meetingNumber)) throw new HttpsError("invalid-argument", "Zoom dars raqami 9 dan 12 tagacha raqamdan iborat bo'ladi.");
  const patch = { meetingNumber, passcode: text(d.passcode, 40), updatedBy: teacher, updatedAt: FieldValue.serverTimestamp() };
  // Bo'sh qoldirilgan maxfiy maydon eski qiymatini saqlaydi.
  for (const key of ["clientId", "clientSecret", "webhookToken"]) { const v = text(d[key], 200); if (v) patch[key] = v; }
  await settingsRef(getFirestore()).set(patch, { merge: true });
  return { ok: true };
});

exports.getLiveSettings = onCall(async (request) => {
  await needTeacher(request);
  const d = (await settingsRef(getFirestore()).get()).data() || {};
  return {
    meetingNumber: d.meetingNumber || "", passcode: d.passcode || "",
    hasKeys: !!(d.clientId && d.clientSecret), hasWebhook: !!d.webhookToken, webhookSeenAt: Number(d.webhookSeenAt || 0),
    webhookUrl: `https://us-east1-${process.env.GCLOUD_PROJECT || "kibo-lug-at"}.cloudfunctions.net/zoomWebhook`
  };
});

exports.startLiveLesson = onCall(async (request) => {
  const teacher = await needTeacher(request), db = getFirestore();
  const s = (await settingsRef(db).get()).data() || {};
  if (!s.meetingNumber || !s.clientId || !s.clientSecret) throw new HttpsError("failed-precondition", "Avval Zoom sozlamalarini to'ldiring.");
  const { lessonId } = await openLesson(db, { source: "manual", teacher });
  return { lessonId, meetingNumber: s.meetingNumber };
});

exports.endLiveLesson = onCall(async (request) => {
  await needTeacher(request);
  const id = idOf(request.data?.lessonId);
  return { ok: await closeLesson(getFirestore(), (cur) => cur.lessonId === id) };
});

exports.joinLiveLesson = onCall(async (request) => {
  const uid = needUser(request), db = getFirestore();
  const [access, curSnap, settings] = await db.getAll(db.collection("kiboCourseAccess").doc(uid), currentRef(db), settingsRef(db));
  if (access.data()?.[ACCESS_KEY] !== true) throw new HttpsError("permission-denied", "Jonli darsga ruxsatingiz yo'q. O'qituvchingizga ayting.");
  const cur = curSnap.data(), s = settings.data() || {};
  if (!cur?.active) throw new HttpsError("failed-precondition", "Dars hali boshlanmagan yoki tugagan.");
  if (!s.meetingNumber || !s.clientId || !s.clientSecret) throw new HttpsError("failed-precondition", "Zoom hali sozlanmagan. O'qituvchingizga ayting.");
  const email = text(access.data().email || request.auth.token.email, 200);
  const name = (await readStudentNames(db, [uid])).get(uid) || email.split("@")[0] || "O'quvchi";
  const sessionId = randomUUID(), ref = studentRef(db, cur.lessonId, uid);
  await db.runTransaction(async (tx) => {
    const old = (await tx.get(ref)).data(), now = Date.now();
    const base = { uid, name, email, sessionId, question: 0 };
    if (!old) { tx.set(ref, { ...base, state: "waiting", turn: "waiting", turnCount: 0, seconds: 0 }); return; }
    // Oldingi oyna yopilmay qolgan bo'lsa, uning vaqti hisobga olinadi.
    if (old.state === "in") { const c = closeSegment(old, now); Object.assign(base, { state: "out", leftAt: c.end, seconds: c.seconds }); }
    tx.update(ref, base);
  });
  return {
    lessonId: cur.lessonId, sessionId, name, uid, meetingNumber: s.meetingNumber, passcode: s.passcode || "",
    signature: meetingSignature(s.clientId, s.clientSecret, s.meetingNumber)
  };
});

exports.pingLiveLesson = onCall(async (request) => {
  const uid = needUser(request);
  return markPresence(uid, idOf(request.data?.lessonId), text(request.data?.sessionId, 64), request.data?.left === true);
});

// Sahifa yopilayotganda brauzer yuboradigan oxirgi xabar (sendBeacon sarlavha qo'sha olmaydi).
exports.leaveLiveLesson = onRequest({ cors: true, invoker: "public" }, async (req, res) => {
  if (req.method !== "POST") { res.status(405).end(); return; }
  try {
    const d = typeof req.body === "object" && !Buffer.isBuffer(req.body) ? req.body : JSON.parse(String(req.rawBody || req.body || "{}"));
    const user = await getAuth().verifyIdToken(String(d.token || ""));
    await markPresence(user.uid, idOf(d.lessonId), text(d.sessionId, 64), true);
    res.status(204).end();
  } catch (e) { console.warn("leaveLiveLesson", e?.code || e?.message); res.status(400).end(); }
});

exports.setLiveTurn = onCall(async (request) => {
  await needTeacher(request);
  const db = getFirestore(), lessonId = idOf(request.data?.lessonId), action = request.data?.action;
  const students = lessonRef(db, lessonId).collection("students");
  if (!["give", "done", "waiting", "reset"].includes(action)) throw new HttpsError("invalid-argument", "So'rov noto'g'ri.");
  const uid = action === "reset" ? "" : idOf(request.data?.uid);
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(currentRef(db))).data();
    if (!cur?.active || cur.lessonId !== lessonId) throw new HttpsError("failed-precondition", "Bu dars tugagan.");
    const now = Date.now();
    if (action === "reset") {
      (await tx.get(students)).forEach((s) => tx.update(s.ref, { turn: "waiting", queueAt: 0 }));
      return;
    }
    const active = await tx.get(students.where("turn", "==", "now")), target = await tx.get(students.doc(uid));
    if (!target.exists) throw new HttpsError("not-found", "O'quvchi ro'yxatda yo'q.");
    if (action === "give") {
      // O'quvchi shu onda "Qatnashmayman" ni bosgan bo'lishi mumkin. Savol bergan bo'lsa, unga so'z berish mumkin.
      if (target.data().skip && !target.data().question) throw new HttpsError("failed-precondition", "Bu o'quvchi hozir navbatda qatnashmayapti.");
      // Navbat bir vaqtda bitta o'quvchida bo'ladi; oldingisi qatnashdi deb belgilanadi.
      active.forEach((s) => { if (s.id !== uid) tx.update(s.ref, { turn: "done" }); });
      if (target.data().turn !== "now") tx.update(target.ref, { turn: "now", turnAt: now, question: 0, turnCount: Number(target.data().turnCount || 0) + 1 });
      return;
    }
    const patch = { turn: action };
    if (action === "done" && target.data().turn === "waiting") Object.assign(patch, { turnAt: now, turnCount: Number(target.data().turnCount || 0) + 1 });
    if (action === "waiting" && target.data().turn !== "waiting") patch.turnCount = Math.max(0, Number(target.data().turnCount || 0) - 1);
    tx.update(target.ref, patch);
  });
  return { ok: true };
});

// "Savolim bor": o'quvchi yoqadi yoki bekor qiladi, o'qituvchi javob bergach olib tashlaydi.
exports.setLiveQuestion = onCall(async (request) => {
  const me = needUser(request), db = getFirestore(), lessonId = idOf(request.data?.lessonId);
  const other = request.data?.uid ? idOf(request.data.uid) : "";
  if (other && other !== me) await needTeacher(request);
  const on = request.data?.on === true && (!other || other === me), ref = studentRef(db, lessonId, other || me);
  await db.runTransaction(async (tx) => {
    const [curSnap, snap] = await tx.getAll(currentRef(db), ref);
    if (!curSnap.data()?.active || curSnap.data().lessonId !== lessonId) throw new HttpsError("failed-precondition", "Bu dars tugagan.");
    if (!snap.exists || (on && snap.data().state !== "in")) throw new HttpsError("failed-precondition", "Avval darsga kiring.");
    // Qayta bosish savol navbatidagi o'rnini o'zgartirmaydi.
    if (on !== !!snap.data().question) tx.update(ref, { question: on ? Date.now() : 0 });
  });
  return { ok: true };
});

// "Qatnashmayman": o'quvchi navbatdan chiqadi. "Qatnashaman" bossa, navbatning oxiriga qo'shiladi.
exports.setLiveSkip = onCall(async (request) => {
  const uid = needUser(request), db = getFirestore(), lessonId = idOf(request.data?.lessonId);
  const on = request.data?.on === true, ref = studentRef(db, lessonId, uid);
  await db.runTransaction(async (tx) => {
    const [curSnap, snap] = await tx.getAll(currentRef(db), ref), d = snap.data();
    if (!curSnap.data()?.active || curSnap.data().lessonId !== lessonId) throw new HttpsError("failed-precondition", "Bu dars tugagan.");
    if (d?.state !== "in") throw new HttpsError("failed-precondition", "Avval darsga kiring.");
    // Takror bosish navbatdagi o'rinni o'zgartirmaydi.
    if (on === !!d.skip) return;
    const patch = { skip: on };
    if (on && d.turn === "now") Object.assign(patch, { turn: "waiting", turnCount: Math.max(0, Number(d.turnCount || 0) - 1) });
    if (!on) Object.assign(patch, { queueAt: Date.now(), ...(d.turn === "now" ? {} : { turn: "waiting" }) });
    tx.update(ref, patch);
  });
  return { ok: true };
});

// Dars chati. Yozuvlar dars ro'yxati bilan birga saqlanadi.
exports.sendLiveMessage = onCall(async (request) => {
  const uid = needUser(request), db = getFirestore(), lessonId = idOf(request.data?.lessonId);
  const body = text(request.data?.text, 500);
  if (!body) throw new HttpsError("invalid-argument", "Xabar bo'sh.");
  const teacher = (await db.collection("teacherProfiles").doc(uid).get()).data()?.active === true;
  const ref = studentRef(db, lessonId, uid);
  await db.runTransaction(async (tx) => {
    const [curSnap, snap] = await tx.getAll(currentRef(db), ref);
    const now = Date.now(), d = snap.data();
    if (!curSnap.data()?.active || curSnap.data().lessonId !== lessonId) throw new HttpsError("failed-precondition", "Bu dars tugagan.");
    if (!teacher) {
      if (d?.state !== "in") throw new HttpsError("failed-precondition", "Avval darsga kiring.");
      if (now - Number(d.messageAt || 0) < 1000) throw new HttpsError("resource-exhausted", "Juda tez yozyapsiz. Bir soniya kuting.");
      tx.update(ref, { messageAt: now });
    }
    tx.create(lessonRef(db, lessonId).collection("messages").doc(), { uid, name: teacher ? "O'qituvchi" : d.name, teacher, text: body, at: now });
  });
  return { ok: true };
});

exports.deleteLiveMessage = onCall(async (request) => {
  await needTeacher(request);
  await lessonRef(getFirestore(), idOf(request.data?.lessonId)).collection("messages").doc(idOf(request.data?.messageId)).delete();
  return { ok: true };
});

// Zoom'da dars boshlansa yoki tugasa, Zoom shu manzilga xabar beradi.
exports.zoomWebhook = onRequest({ invoker: "public" }, async (req, res) => {
  if (req.method !== "POST") { res.status(405).end(); return; }
  const db = getFirestore(), s = (await settingsRef(db).get()).data() || {};
  if (!s.webhookToken) { res.status(401).json({ error: "webhook token yo'q" }); return; }
  const stamp = String(req.get("x-zm-request-timestamp") || ""), raw = req.rawBody ? req.rawBody.toString("utf8") : "";
  const sent = Buffer.from(String(req.get("x-zm-signature") || "")), want = Buffer.from("v0=" + hmac(s.webhookToken, `v0:${stamp}:${raw}`));
  const seconds = Number(stamp) > 1e11 ? Number(stamp) / 1000 : Number(stamp);
  if (sent.length !== want.length || !timingSafeEqual(sent, want) || !(Math.abs(Date.now() / 1000 - seconds) < 300)) { res.status(401).end(); return; }
  const event = req.body?.event, payload = req.body?.payload || {}, meeting = payload.object || {};
  if (event === "endpoint.url_validation") {
    const plainToken = String(payload.plainToken || "");
    res.json({ plainToken, encryptedToken: hmac(s.webhookToken, plainToken) });
    return;
  }
  // Faqat sozlangan dars raqami hisobga olinadi: boshqa Zoom uchrashuvlari saytga chiqmaydi.
  if (String(meeting.id || "") === s.meetingNumber) {
    const zoomUuid = text(meeting.uuid, 200);
    if (event === "meeting.started") { await openLesson(db, { source: "zoom", zoomUuid }); await settingsRef(db).set({ webhookSeenAt: Date.now() }, { merge: true }); }
    if (event === "meeting.ended") await closeLesson(db, (cur) => !cur.zoomUuid || !zoomUuid || cur.zoomUuid === zoomUuid);
  }
  res.status(200).end();
});

