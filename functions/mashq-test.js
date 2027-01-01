"use strict";

// Yonsei 3, 4 va 5 dagi har bir mavzuning ixtiyoriy mashq testi: 10 savol (5 tasi matndan, 5 tasi grammatikadan).
// Darsni tugatishga va keyingi mavzu ochilishiga ta'sir qilmaydi. Javoblar serverda turadi, brauzerga faqat test topshirilgach yuboriladi.
// Natijalar kiboMashqTests/{uid} da; unga firestore.rules da ruxsat yo'q, ya'ni brauzer o'zi yoza yoki o'qiy olmaydi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore } = require("firebase-admin/firestore");
const { COMPLETED_STATUSES } = require("./diktant");
const TESTS = require("./mashq-testlari.json");

const MAX_POINTS = 10;   // 100% uchun; qolgani foizga qarab: 80% = 8 ball
// Ball birinchi urinishdan olinadi: test topshirilgach to'g'ri javoblar ko'rsatiladi, qayta ishlash faqat mashq.
const testPoints = (result) => Math.round((Number(result?.first) || 0) * MAX_POINTS / 100);

const resultsRef = (db, uid) => db.collection("kiboMashqTests").doc(uid);
// Ball beriladigan kurslar. Yonsei 5 dagi testlar faqat mashq.
const isScored = (key) => !key.startsWith("yonsei5_");
const publicResult = (r, key) => ({ first: r.first, best: r.best, points: isScored(key) ? testPoints(r) : 0 });

function needUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  return request.auth.uid;
}

// Mavzu ochiq bo'lishi kerak: kursga ruxsat bor va oldingi mavzu (yoki shu mavzuning o'zi) tugagan. O'qituvchiga hammasi ochiq.
async function readTopic(request) {
  const uid = needUser(request), db = getFirestore();
  const courseKey = String(request.data?.courseKey || ""), n = Number(request.data?.topicNumber);
  const questions = Object.hasOwn(TESTS, courseKey) && Number.isInteger(n) ? TESTS[courseKey][String(n)] : null;
  if (!questions) throw new HttpsError("invalid-argument", "Bu mavzuda mashq testi yo'q.");
  const done = (k) => db.collection(`${courseKey}DictationSubmissions`).doc(`${uid}_${courseKey}_${k}`);
  const [access, teacher, ...topics] = await db.getAll(db.collection("kiboCourseAccess").doc(uid), db.collection("teacherProfiles").doc(uid),
    ...(n > 1 ? [done(n - 1), done(n)] : []));
  if (teacher.data()?.active !== true) {
    if (access.data()?.[courseKey] !== true) throw new HttpsError("permission-denied", "Bu kursga ruxsatingiz yo'q.");
    if (n > 1 && !topics.some((t) => COMPLETED_STATUSES.includes(t.data()?.status))) {
      throw new HttpsError("failed-precondition", `Avval ${n - 1}-mavzuni tugating.`);
    }
  }
  return { uid, db, key: `${courseKey}_${n}`, questions };
}

// Hamma saqlangan natija: { yonsei3_1: { first, best, points } }.
exports.getMashqResults = onCall(async (request) => {
  const uid = needUser(request), saved = (await resultsRef(getFirestore(), uid).get()).data()?.topics || {};
  return { results: Object.fromEntries(Object.entries(saved).map(([k, r]) => [k, publicResult(r, k)])) };
});

exports.getMashqTest = onCall(async (request) => {
  const { uid, db, key, questions } = await readTopic(request);
  const saved = (await resultsRef(db, uid).get()).data()?.topics?.[key];
  return { questions: questions.map((x) => ({ type: x.t, text: x.q, options: x.o })), result: saved ? publicResult(saved, key) : null };
});

exports.submitMashqTest = onCall(async (request) => {
  const { uid, db, key, questions } = await readTopic(request);
  const answers = request.data?.answers;
  if (!Array.isArray(answers) || answers.length !== questions.length
    || !answers.every((a, i) => Number.isInteger(a) && a >= 0 && a < questions[i].o.length)) {
    throw new HttpsError("invalid-argument", "Hamma savolga javob belgilang.");
  }
  const correct = questions.filter((x, i) => x.a === answers[i]).length;
  const percent = Math.round(correct * 100 / questions.length), ref = resultsRef(db, uid);
  const { result, counted } = await db.runTransaction(async (tx) => {
    const old = (await tx.get(ref)).data()?.topics?.[key], now = Date.now();
    const next = old ? { ...old, best: Math.max(old.best, percent), tries: old.tries + 1, lastAt: now }
      : { first: percent, best: percent, tries: 1, firstAt: now, lastAt: now };
    tx.set(ref, { uid, topics: { [key]: next }, updatedAt: now }, { merge: true });
    return { result: publicResult(next, key), counted: !old };
  });
  return { percent, correct, total: questions.length, counted, result,
    answers: questions.map((x) => ({ correct: x.a, why: x.e })) };
});

exports.testPoints = testPoints;
exports.isScored = isScored;
exports.MAX_POINTS = MAX_POINTS;
