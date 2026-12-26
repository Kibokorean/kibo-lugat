// Yonsei 3, 4 va 5: mavzuni rasm yubormasdan yakunlash va "Eshitib yozish mashqi" natijalari.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldPath, FieldValue } = require("firebase-admin/firestore");

// Mavzu faqat diktant ("Eshitib yozish mashqi") oxirigacha yozilgandan keyin tugaydi. Oldin tugagan mavzularga ta'sir qilmaydi.
const DICTATION_PRACTICE_REQUIRED = true;

const YONSEI5_TOPICS = require("./yonsei5-answer-key.json");
const TOPIC_COUNTS = { yonsei3: 30, yonsei4: 30, yonsei5: Object.keys(YONSEI5_TOPICS).length };
// Yonsei 5 da audiosi yo'q darslarning diktanti ham yo'q: ular matn, yodlash va test bilan tugaydi.
const hasDictation = (courseKey, n) => courseKey !== "yonsei5" || YONSEI5_TOPICS[String(n)]?.dictation === true;
const MAX_PARTS = 300;
const PRACTICE_COLLECTION = "yonseiDictationPractice";

// "completed" - yangi tartib (rasmsiz). Qolganlari rasm yuborilgan davrdan qolgan:
// har birida yozma test o'tilgan, shuning uchun rad etilgani ham mavzuni qulflamaydi.
const COMPLETED_STATUSES = ["completed", "submitted", "approved", "rejected"];

function parseTopic(data) {
  const courseKey = String(data?.courseKey || "");
  const topicNumber = Number(data?.topicNumber);
  if (!["yonsei3", "yonsei4", "yonsei5"].includes(courseKey)) throw new HttpsError("invalid-argument", "Kurs turi noto'g'ri.");
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > TOPIC_COUNTS[courseKey]) {
    throw new HttpsError("invalid-argument", "Mavzu raqami noto'g'ri.");
  }
  return { courseKey, topicNumber };
}

function practiceRef(uid, courseKey) {
  return getFirestore().collection(PRACTICE_COLLECTION).doc(`${uid}_${courseKey}`);
}

function toInteger(value, max) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.max(0, Math.min(max, number)) : 0;
}

function toPartIndexes(value, total) {
  return [...new Set((Array.isArray(value) ? value : []).slice(0, MAX_PARTS).map(Number))]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < total).sort((a, b) => a - b);
}

// Birdan ortiq urinilgan qismlar: { qism raqami: urinishlar soni }.
function toTries(value, total) {
  const tries = value && typeof value === "object" ? value : {};
  return Object.fromEntries(toPartIndexes(Object.keys(tries).slice(0, MAX_PARTS), total)
    .map((index) => [index, toInteger(tries[index], 999)]).filter(([, count]) => count > 1));
}

// Oxirigacha qilingan natija keyingi chala urinish bilan yo'qolib qolmaydi.
function mergePractice(previous, input) {
  const total = toInteger(input?.total, MAX_PARTS);
  const written = Math.min(total, toInteger(input?.written, MAX_PARTS));
  if (!total) throw new HttpsError("invalid-argument", "Mashq natijasi noto'g'ri.");
  const old = previous && previous.total === total ? previous : null;
  const done = input.done === true && written === total;
  if (old?.done && !done) return { ...old, updatedAt: Date.now() };
  const score = toInteger(input.score, 100);
  const result = { total, written, score, done, wrong: toPartIndexes(input.wrong, total),
    tries: toTries(input.tries, total), updatedAt: Date.now() };
  if (!done) {
    // Chala diktant boshqa qurilmada davom etishi uchun: birinchi urinish foizlari va o'tilgan qismlar.
    const scores = input.scores && typeof input.scores === "object" ? input.scores : {};
    result.scores = { ...Object.fromEntries(toPartIndexes(Object.keys(scores), total).map((i) => [i, toInteger(scores[i], 100)])), ...(old?.scores || {}) };
    result.passed = toPartIndexes([...toPartIndexes(input.passed, total), ...(old?.passed || [])], total);
    result.written = Math.max(written, result.passed.length);
    result.stuck = Number.isInteger(input.stuck) && input.stuck >= 0 && input.stuck < total ? input.stuck : null;
    return result;
  }
  result.doneAt = old?.doneAt || Date.now();
  result.best = Math.max(score, toInteger(input.best, 100), old?.best || 0);
  // Birinchi yozishdagi natija keyin o'zgarmaydi. Eski yozuvlarda u noma'lum (null).
  if (old?.done) {
    result.first = old.first;
    result.firstWrong = old.firstWrong;
    if (old.tries) result.tries = old.tries;
  } else {
    const known = input.first !== null && input.first !== undefined;
    result.first = known ? toInteger(input.first, 100) : null;
    result.firstWrong = known ? toPartIndexes(input.firstWrong, total) : result.wrong;
  }
  return result;
}

// topics: o'quvchining o'z natijalari; teacherDone: o'qituvchi bajarilgan deb belgilagan mavzular (foizsiz).
async function readDictationPractice(uid, courseKey) {
  const data = (await practiceRef(uid, courseKey).get()).data() || {};
  const topics = data.topics || {};
  const drafts = Object.fromEntries(Object.entries(topics).filter(([, x]) => x?.done !== true && x?.passed?.length)
    .map(([n, x]) => [n, { total: x.total, scores: x.scores || {}, passed: x.passed, tries: x.tries || {} }]));
  return { topics, drafts, done: Object.keys(topics).filter((n) => topics[n]?.done === true).map(Number),
    teacherDone: Array.isArray(data.teacherDone) ? data.teacherDone : [] };
}

// Test xatosiz yozilganmi? Oxirgi javobdan keyin "Natijani ko'rish" bosilmagan bo'lsa ham hisobga olinadi.
function isTestPassed(test) {
  if (test.completed === true) return test.passed === true;
  return Array.isArray(test.indices) && test.indices.length > 0 && test.position === test.indices.length
    && Array.isArray(test.wrongIndices) && test.wrongIndices.length === 0;
}

// Testdan o'tgan, lekin "yakunlash" so'rovi serverga yetib kelmagan mavzuni (internet uzilgan, sahifa yopilgan,
// boshqa qurilmadan kirilgan) tugatadi. completed ro'yxatini joyida to'ldiradi.
async function completePassedTopics(uid, courseKey, completed, titles) {
  const db = getFirestore();
  try {
    for (let n = completed.length + 1; n <= TOPIC_COUNTS[courseKey]; n++) {
      const tests = await db.collection(`${courseKey}WrittenTestSessions`)
        .where("uid", "==", uid).where("topicNumber", "==", n).get();
      const passed = tests.docs.find((doc) => isTestPassed(doc.data()));
      if (!passed) return;
      if (DICTATION_PRACTICE_REQUIRED && hasDictation(courseKey, n)) {
        const practice = await readDictationPractice(uid, courseKey);
        if (practice.topics[n]?.done !== true && !practice.teacherDone.includes(n)) return;
      }
      const ref = db.collection(`${courseKey}DictationSubmissions`).doc(`${uid}_${courseKey}_${n}`);
      await db.runTransaction(async (tx) => {
        const topic = await tx.get(ref);
        if (topic.exists && COMPLETED_STATUSES.includes(topic.data().status)) return;
        tx.update(passed.ref, { completed: true, passed: true, consumed: true, consumedAt: FieldValue.serverTimestamp() });
        tx.set(ref, { uid, topicNumber: n, topicTitle: titles[String(n)] || "", course: courseKey,
          status: "completed", completedAt: FieldValue.serverTimestamp() }, { merge: true });
      });
      completed.push(n);
    }
  } catch (error) {
    console.error("O'tilgan mavzuni yakunlab bo'lmadi", courseKey, uid, error); // progress baribir qaytariladi
  }
}

function createDictationFunctions(topicTitles) {
  return {
    // Yozma testdan o'tgan o'quvchi mavzuni yakunlaydi. Takroriy chaqiruv xato bermaydi.
    completeYonseiTopic: onCall(async (request) => {
      if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
      const uid = request.auth.uid;
      const { courseKey, topicNumber } = parseTopic(request.data);
      const sessionId = String(request.data?.writtenTestSessionId || "");
      const db = getFirestore();
      const topics = db.collection(`${courseKey}DictationSubmissions`);
      const topicRef = (number) => topics.doc(`${uid}_${courseKey}_${number}`);
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(topicRef(topicNumber));
        if (existing.exists && COMPLETED_STATUSES.includes(existing.data().status)) return;

        const testRef = /^[a-f0-9-]{36}$/i.test(sessionId)
          ? db.collection(`${courseKey}WrittenTestSessions`).doc(sessionId) : null;
        const testSnap = testRef ? await tx.get(testRef) : null;
        const test = testSnap?.exists ? testSnap.data() : null;
        if (!test || test.uid !== uid || Number(test.topicNumber) !== topicNumber
          || test.completed !== true || test.passed !== true || test.consumed === true) {
          throw new HttpsError("failed-precondition", "Yozma test natijasi topilmadi. Testni qayta topshiring.", { reason: "test" });
        }
        for (let number = 1; number < topicNumber; number++) {
          const previous = await tx.get(topicRef(number));
          if (!previous.exists || !COMPLETED_STATUSES.includes(previous.data().status)) {
            throw new HttpsError("failed-precondition", `Avval ${number}-mavzuni tugating.`);
          }
        }
        if (DICTATION_PRACTICE_REQUIRED && hasDictation(courseKey, topicNumber)) {
          const practice = await tx.get(practiceRef(uid, courseKey));
          if (practice.data()?.topics?.[topicNumber]?.done !== true && !(practice.data()?.teacherDone || []).includes(topicNumber)) {
            throw new HttpsError("failed-precondition", "Mavzuni yakunlash uchun avval diktantni oxirigacha yozing.", { reason: "practice" });
          }
        }
        tx.update(testRef, { consumed: true, consumedAt: FieldValue.serverTimestamp() });
        tx.set(topicRef(topicNumber), {
          uid, topicNumber, topicTitle: topicTitles[courseKey][String(topicNumber)] || "", course: courseKey,
          status: "completed", completedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      });
      return { ok: true, topicNumber };
    }),

    // O'quvchi faqat o'z natijasini yozadi. O'qituvchi uni getTeacherCourseProgress orqali ko'radi.
    saveDictationPractice: onCall(async (request) => {
      if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
      const uid = request.auth.uid;
      const { courseKey, topicNumber } = parseTopic(request.data);
      if (!hasDictation(courseKey, topicNumber)) throw new HttpsError("invalid-argument", "Bu darsda diktant yo'q.");
      const ref = practiceRef(uid, courseKey);
      await getFirestore().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const topic = mergePractice(snap.exists ? snap.data().topics?.[topicNumber] : null, request.data?.result);
        tx.set(ref, { uid, course: courseKey, topics: { [topicNumber]: topic }, updatedAt: FieldValue.serverTimestamp() },
          { mergeFields: ["uid", "course", "updatedAt", new FieldPath("topics", String(topicNumber))] });
      });
      return { ok: true };
    })
  };
}

module.exports = { COMPLETED_STATUSES, completePassedTopics, createDictationFunctions, hasDictation, practiceRef, readDictationPractice };
