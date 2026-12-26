// Yonsei 5: progress va yozma test. Yonsei 4 bilan bir xil tartibda ishlaydi. Darsni completeYonseiTopic (diktant.js) tugatadi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { randomUUID } = require("crypto");
const { COMPLETED_STATUSES, completePassedTopics, readDictationPractice } = require("./diktant");
const TOPICS = require("./yonsei5-answer-key.json");

const TOPIC_TITLES = Object.fromEntries(Object.entries(TOPICS).map(([number, topic]) => [number, topic.title]));
const TOPIC_COUNT = Object.keys(TOPICS).length;
const YONSEI5_ANSWER_KEY = Object.fromEntries(Object.entries(TOPICS).map(([number, topic]) => [number, topic.words]));

// Bo'sh joylar hisobga olinmaydi ("화를내다" = "화를 내다"); qavs ichidagi izohni yozish shart emas.
function normalizeWrittenAnswer(value) {
  return String(value || "").normalize("NFC").toLowerCase()
    .replace(/[\u200b\u200c\u200d]/g, "").replace(/\s+/g, "");
}

// Bitta darsda bir xil tarjimali so'zlar bo'lsa, savoldan qaysi biri so'ralganini
// bilib bo'lmaydi, shuning uchun ularning har biri to'g'ri javob hisoblanadi.
function isWrittenAnswerCorrect(answer, correct, topicWords) {
  const given = normalizeWrittenAnswer(answer);
  if (!given) return false;
  const meaning = String(correct.back || "").trim();
  return topicWords.filter((w) => w === correct || String(w.back || "").trim() === meaning)
    .some((w) => given === normalizeWrittenAnswer(w.front)
      || given === normalizeWrittenAnswer(String(w.front).replace(/\([^)]*\)/g, "")));
}

// Server-owned written-test sessions. The browser receives prompts, never the answer key.
exports.startYonsei5WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > TOPIC_COUNT) {
    throw new HttpsError("invalid-argument", "Dars raqami noto'g'ri.");
  }
  const words = YONSEI5_ANSWER_KEY[String(topicNumber)] || [];
  if (!words.length) throw new HttpsError("failed-precondition", "Bu dars uchun test kaliti topilmadi.");
  const resumeSessionId = String(request.data?.resumeSessionId || "");
  const db = getFirestore();
  // Reopen an existing in-progress test from its server-authoritative position.
  // A returning student may renew an expired session without losing answered words.
  if (resumeSessionId) {
    if (!/^[a-f0-9-]{36}$/i.test(resumeSessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
    const resumeRef = db.collection("yonsei5WrittenTestSessions").doc(resumeSessionId);
    let resumed;
    await db.runTransaction(async tx => {
      const snap = await tx.get(resumeRef);
      if (!snap.exists) throw new HttpsError("not-found", "Saqlangan test sessiyasi topilmadi. Testni qayta boshlang.");
      const d = snap.data();
      if (d.uid !== uid || Number(d.topicNumber) !== topicNumber) throw new HttpsError("permission-denied", "Bu test sessiyasini davom ettirishga ruxsat yo'q.");
      if (d.completed === true) throw new HttpsError("failed-precondition", "Bu test allaqachon yakunlangan.", { reason: "finished" });
      if (!Array.isArray(d.indices) || !Number.isInteger(d.position) || d.position < 0 || d.position > d.indices.length) throw new HttpsError("failed-precondition", "Saqlangan test holati noto'g'ri.");
      const renewedExpiry = Date.now() + 7 * 24 * 60 * 60 * 1000;
      tx.update(resumeRef, { expiresAt: renewedExpiry, lastResumedAt: FieldValue.serverTimestamp() });
      resumed = { sessionId: resumeSessionId, topicNumber, total: d.indices.length, position: d.position,
        wrongIndices: Array.isArray(d.wrongIndices) ? d.wrongIndices : [],
        prompts: d.indices.map(i => ({ index: i, meaning: words[Number(i)]?.back || "" })) };
    });
    return resumed;
  }
  const previousSessionId = String(request.data?.previousSessionId || "");
  let indices = words.map((_, i) => i);
  if (previousSessionId) {
    if (!/^[a-f0-9-]{36}$/i.test(previousSessionId)) throw new HttpsError("invalid-argument", "Oldingi test sessiyasi noto'g'ri.");
    const previousRef = db.collection("yonsei5WrittenTestSessions").doc(previousSessionId);
    const previous = await previousRef.get();
    const d = previous.data();
    if (!previous.exists || d.uid !== uid || Number(d.topicNumber) !== topicNumber || d.completed !== true
      || Date.now() > Number(d.expiresAt || 0) || !Array.isArray(d.wrongIndices) || !d.wrongIndices.length) {
      throw new HttpsError("failed-precondition", "Qayta test uchun oldingi urinish tugallanmagan yoki mos emas.");
    }
    indices = [...new Set(d.wrongIndices.map(Number))].filter(i => Number.isInteger(i) && i >= 0 && i < words.length);
    if (!indices.length || indices.length !== d.wrongIndices.length) throw new HttpsError("failed-precondition", "Qayta test savollari noto'g'ri.");
  }
  const sessionId = randomUUID();
  await db.collection("yonsei5WrittenTestSessions").doc(sessionId).create({
    uid, topicNumber, indices, position: 0, wrongIndices: [], completed: false,
    createdAt: FieldValue.serverTimestamp(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
  });
  return { sessionId, topicNumber, total: indices.length,
    prompts: indices.map(i => ({ index: i, meaning: words[i].back })) };
});

exports.submitYonsei5WrittenTestAnswer = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const sessionId = String(request.data?.sessionId || "");
  const answer = request.data?.answer;
  const expectedPosition = Number(request.data?.expectedPosition);
  const requestId = String(request.data?.requestId || "");
  if (!/^[a-f0-9-]{36}$/i.test(sessionId) || typeof answer !== "string" || answer.length > 200
    || !Number.isInteger(expectedPosition) || expectedPosition < 0
    || !/^[a-f0-9-]{36}$/i.test(requestId)) {
    throw new HttpsError("invalid-argument", "Test javobi, savol pozitsiyasi yoki sessiya noto'g'ri.");
  }
  const db = getFirestore();
  const ref = db.collection("yonsei5WrittenTestSessions").doc(sessionId);
  let result;
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Test sessiyasi topilmadi.");
    const d = snap.data();
    if (d.uid !== uid) throw new HttpsError("permission-denied", "Bu test sessiyasi sizga tegishli emas.");
    // Idempotent retry: if the server committed the previous request but the
    // response was lost, return its exact result instead of advancing twice.
    if (d.lastAnswerRequestId === requestId && d.lastAnswerResult) {
      result = d.lastAnswerResult;
      return;
    }
    if (d.completed || Date.now() > Number(d.expiresAt || 0)) throw new HttpsError("failed-precondition", "Test sessiyasi tugagan. Testni qayta boshlang.");
    if (!Array.isArray(d.indices) || !Number.isInteger(d.position) || d.position < 0 || d.position >= d.indices.length) throw new HttpsError("failed-precondition", "Test holati noto'g'ri.");
    if (d.position !== expectedPosition) throw new HttpsError("aborted", "Test savoli holati yangilangan. Sahifani yangilab, davom eting.");
    const originalIndex = Number(d.indices[d.position]);
    const correct = YONSEI5_ANSWER_KEY[String(d.topicNumber)]?.[originalIndex];
    if (!correct) throw new HttpsError("internal", "Javob kaliti topilmadi.");
    const isCorrect = isWrittenAnswerCorrect(answer, correct, YONSEI5_ANSWER_KEY[String(d.topicNumber)]);
    const wrongIndices = Array.isArray(d.wrongIndices) ? d.wrongIndices.slice() : [];
    if (!isCorrect && !wrongIndices.includes(originalIndex)) wrongIndices.push(originalIndex);
    const nextPosition = d.position + 1;
    result = { correct: isCorrect, correctAnswer: isCorrect ? null : correct.front,
      position: nextPosition, total: d.indices.length, finished: nextPosition >= d.indices.length };
    tx.update(ref, { position: nextPosition, wrongIndices, lastAnsweredAt: FieldValue.serverTimestamp(),
      lastAnswerRequestId: requestId, lastAnswerResult: result });
  });
  return result;
});

exports.finishYonsei5WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const sessionId = String(request.data?.sessionId || "");
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
  const ref = getFirestore().collection("yonsei5WrittenTestSessions").doc(sessionId);
  let result;
  await getFirestore().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Test sessiyasi topilmadi.");
    const d = snap.data();
    if (d.uid !== request.auth.uid) throw new HttpsError("permission-denied", "Test sessiyasi sizga tegishli emas.");
    // Idempotent yakunlash: client tarmoq kechikishi yoki takroriy chaqiruv
    // sabab finish so'rovini qayta yuborsa, oldingi natijani qaytaramiz.
    // Aks holda birinchi so'rov muvaffaqiyatli tugab, ikkinchisi xato qaytarishi
    // frontendda darsni yakunlash oqimini to'xtatib qo'yishi mumkin.
    if (d.completed === true) {
      result = {
        passed: d.passed === true,
        wrongIndices: Array.isArray(d.wrongIndices) ? d.wrongIndices : [],
        total: Array.isArray(d.indices) ? d.indices.length : 0
      };
      return;
    }
    if (Date.now() > Number(d.expiresAt || 0)) {
      throw new HttpsError("failed-precondition", "Test sessiyasi muddati tugagan. Testni qayta boshlang.");
    }
    if (!Array.isArray(d.indices) || !Number.isInteger(d.position) || d.position !== d.indices.length) {
      throw new HttpsError("failed-precondition", "Barcha savollarga javob berilmagan.");
    }
    const passed = Array.isArray(d.wrongIndices) && d.wrongIndices.length === 0;
    tx.update(ref, { completed: true, passed, finishedAt: FieldValue.serverTimestamp() });
    result = { passed, wrongIndices: Array.isArray(d.wrongIndices) ? d.wrongIndices : [], total: d.indices.length };
  });
  return result;
});

exports.getYonsei5Progress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const [snap, practice] = await Promise.all([getFirestore().collection("yonsei5DictationSubmissions")
    .where("uid", "==", uid).where("course", "==", "yonsei5").get(), readDictationPractice(uid, "yonsei5")]);
  const byTopic = new Map();
  for (const doc of snap.docs) {
    const data = doc.data();
    const n = Number(data.topicNumber);
    if (!Number.isInteger(n) || n < 1 || n > TOPIC_COUNT) continue;
    byTopic.set(n, { id: doc.id, status: data.status, topicNumber: n,
      topicTitle: data.topicTitle || TOPIC_TITLES[String(n)],
      teacherComment: data.teacherComment || "", reviewedAt: data.reviewedAt?.toMillis?.() || null });
  }
  // Only the continuous sequence counts. This automatically locks later topics.
  const completed = [];
  for (let n = 1; n <= TOPIC_COUNT; n++) {
    const item = byTopic.get(n);
    if (!item || !COMPLETED_STATUSES.includes(item.status)) break;
    completed.push(n);
  }
  await completePassedTopics(uid, "yonsei5", completed, TOPIC_TITLES);
  return { completed, dictationSubmitted: completed, rejected: [], dictationDone: practice.done, dictationDrafts: practice.drafts, dictationTeacherDone: practice.teacherDone };
});

module.exports.YONSEI5_TOPIC_TITLES = TOPIC_TITLES;
