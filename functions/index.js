const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { studentName, readStudentNames } = require("./student-name");
const { createTeacherComplete } = require("./teacher-complete");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, FieldPath } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { randomUUID } = require("crypto");
const { COMPLETED_STATUSES, completePassedTopics, createDictationFunctions, readDictationPractice } = require("./diktant");
const YONSEI3_ANSWER_KEY = require("./yonsei3-answer-key.json");

initializeApp();
setGlobalOptions({ region: "us-east1", maxInstances: 10 });

const { YONSEI4_TOPIC_TITLES, ...yonsei4Functions } = require("./yonsei4");
Object.assign(exports, yonsei4Functions);
const { YONSEI5_TOPIC_TITLES, ...yonsei5Functions } = require("./yonsei5");
Object.assign(exports, yonsei5Functions);
Object.assign(exports, require("./jonli-dars"));
Object.assign(exports, require("./guruh-reyting"));
const { testPoints: _testPoints, MAX_POINTS: _maxPoints, ...mashqFunctions } = require("./mashq-test");
Object.assign(exports, mashqFunctions);

const TOPIC_TITLES = {
  "1": "노벨 이야기",
  "2": "세계인의 취미",
  "3": "수집광 가족",
  "4": "이사 떡",
  "5": "우리 동네 슈퍼 이야기",
  "6": "숫자",
  "7": "감기",
  "8": "화",
  "9": "느리게 살기",
  "10": "담양 대나무 축제",
  "11": "1 달러짜리 공연",
  "12": "보는 그림, 읽는 그림",
  "13": "한국을 사랑한 언더우드",
  "14": "바보 온달과 평강공주",
  "15": "아버지",
  "16": "라면천국",
  "17": "그 남자, 그 여자",
  "18": "국경 없는 의사회",
  "19": "실수",
  "20": "실수에서 태어난 발명",
  "21": "노란 손수건",
  "22": "존경하는 선생님께",
  "23": "기적을 만든 선생님",
  "24": "서당 풍경",
  "25": "어머니의 마지막 부탁",
  "26": "완곡한 거절",
  "27": "부탁하는 광고",
  "28": "한국 속의 외국인",
  "29": "재미있는 지명 이야기",
  "30": "옛날에 쓰던 물건들"
};
Object.assign(exports, createDictationFunctions({ yonsei3: TOPIC_TITLES, yonsei4: YONSEI4_TOPIC_TITLES, yonsei5: YONSEI5_TOPIC_TITLES }));
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function imageSignatureIsValid(buffer, contentType) {
  if (contentType === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if (contentType === "image/webp") return buffer.length >= 12 && buffer.toString("ascii",0,4) === "RIFF" && buffer.toString("ascii",8,12) === "WEBP";
  return false;
}

async function requireActiveTeacher(uid) {
  const profile = await getFirestore().collection("teacherProfiles").doc(uid).get();
  if (!profile.exists || profile.data().active !== true) {
    throw new HttpsError("permission-denied", "Bu amal faqat tasdiqlangan o'qituvchilar uchun.");
  }
}

// Storage yo'lini UID yoki topic qiymatini regex ichiga qo'shmasdan tekshirish.
function isValidStoredDictationPath(storagePath, uid, topicNumber) {
  if (typeof storagePath !== "string" || typeof uid !== "string") return false;
  const prefix = `dictations/${uid}/`;
  if (!storagePath.startsWith(prefix) || storagePath.includes("..") || storagePath.includes("\\")) return false;
  const relative = storagePath.slice(prefix.length);
  const legacy = new RegExp(`^yonsei3-lesson-${Number(topicNumber)}-[0-9]+\\.(jpg|png|webp)$`);
  const batched = new RegExp(`^yonsei3-lesson-${Number(topicNumber)}-[a-f0-9-]{36}/[a-f0-9-]{36}\\.(jpg|png|webp)$`, "i");
  return legacy.test(relative) || batched.test(relative);
}

function isValidBatchId(value) {
  return typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
}

function hasCanonicalSubmissionIdentity(submissionId, data) {
  const uid = data?.uid;
  const topicNumber = Number(data?.topicNumber);
  return typeof uid === "string" && uid.length >= 1 && uid.length <= 128 && !uid.includes("/")
    && Number.isInteger(topicNumber) && topicNumber >= 1 && topicNumber <= 30
    && submissionId === `${uid}_yonsei3_${topicNumber}`;
}

// Bo'sh joylar hisobga olinmaydi ("화를내다" = "화를 내다"); qavs ichidagi izohni yozish shart emas.
function normalizeWrittenAnswer(value) {
  return String(value || "").normalize("NFC").toLowerCase()
    .replace(/[\u200b\u200c\u200d]/g, "").replace(/\s+/g, "");
}

// Bitta mavzuda bir xil tarjimali so'zlar bo'lsa, savoldan qaysi biri so'ralganini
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
exports.startYonsei3WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > 30) {
    throw new HttpsError("invalid-argument", "Mavzu raqami noto'g'ri.");
  }
  const words = YONSEI3_ANSWER_KEY[String(topicNumber)] || [];
  if (!words.length) throw new HttpsError("failed-precondition", "Bu mavzu uchun test kaliti topilmadi.");
  const resumeSessionId = String(request.data?.resumeSessionId || "");
  const db = getFirestore();
  // Reopen an existing in-progress test from its server-authoritative position.
  // A returning student may renew an expired session without losing answered words.
  if (resumeSessionId) {
    if (!/^[a-f0-9-]{36}$/i.test(resumeSessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
    const resumeRef = db.collection("yonsei3WrittenTestSessions").doc(resumeSessionId);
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
    const previousRef = db.collection("yonsei3WrittenTestSessions").doc(previousSessionId);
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
  await db.collection("yonsei3WrittenTestSessions").doc(sessionId).create({
    uid, topicNumber, indices, position: 0, wrongIndices: [], completed: false,
    createdAt: FieldValue.serverTimestamp(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
  });
  return { sessionId, topicNumber, total: indices.length,
    prompts: indices.map(i => ({ index: i, meaning: words[i].back })) };
});

exports.submitYonsei3WrittenTestAnswer = onCall(async (request) => {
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
  const ref = db.collection("yonsei3WrittenTestSessions").doc(sessionId);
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
    const correct = YONSEI3_ANSWER_KEY[String(d.topicNumber)]?.[originalIndex];
    if (!correct) throw new HttpsError("internal", "Javob kaliti topilmadi.");
    const isCorrect = isWrittenAnswerCorrect(answer, correct, YONSEI3_ANSWER_KEY[String(d.topicNumber)]);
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

exports.finishYonsei3WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const sessionId = String(request.data?.sessionId || "");
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
  const ref = getFirestore().collection("yonsei3WrittenTestSessions").doc(sessionId);
  let result;
  await getFirestore().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Test sessiyasi topilmadi.");
    const d = snap.data();
    if (d.uid !== request.auth.uid) throw new HttpsError("permission-denied", "Test sessiyasi sizga tegishli emas.");
    // Idempotent yakunlash: client tarmoq kechikishi yoki takroriy chaqiruv
    // sabab finish so'rovini qayta yuborsa, oldingi natijani qaytaramiz.
    // Aks holda birinchi so'rov muvaffaqiyatli tugab, ikkinchisi xato qaytarishi
    // frontendda mavzuni yakunlash oqimini to'xtatib qo'yishi mumkin.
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

exports.cleanupYonsei3DictationBatch = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  const batchId = String(request.data?.batchId || "");
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > 30
    || !TOPIC_TITLES[String(topicNumber)] || !isValidBatchId(batchId)) {
    throw new HttpsError("invalid-argument", "Diktant paketi ma'lumotlari noto'g'ri.");
  }
  const prefix = `dictations/${uid}/yonsei3-lesson-${topicNumber}-${batchId}/`;
  const bucket = getStorage().bucket();
  const [files] = await bucket.getFiles({ prefix, maxResults: 30 });
  let deleted = 0;
  for (const file of files) {
    try {
      const [meta] = await file.getMetadata();
      const custom = meta.metadata || {};
      if (custom.ownerUid !== uid || custom.course !== "yonsei3"
        || custom.topic !== String(topicNumber) || custom.batchId !== batchId) continue;
      await file.delete({ ignoreNotFound: true });
      deleted++;
    } catch (error) {
      console.warn("Yonsei 3 batch cleanup skipped an object", file.name, error);
    }
  }
  return { ok: true, deleted };
});

exports.submitYonsei3Dictation = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  const batchId = String(request.data?.batchId || "");
  const legacyStoragePath = request.data?.storagePath;
  const writtenTestSessionId = String(request.data?.writtenTestSessionId || "");

  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > 30 || !TOPIC_TITLES[String(topicNumber)]) {
    throw new HttpsError("invalid-argument", "Mavzu raqami noto'g'ri.");
  }

  const bucket = getStorage().bucket();
  let uploadedFiles = [];
  if (isValidBatchId(batchId)) {
    const prefix = `dictations/${uid}/yonsei3-lesson-${topicNumber}-${batchId}/`;
    const [files] = await bucket.getFiles({ prefix, maxResults: 30 });
    uploadedFiles = files;
    if (!uploadedFiles.length) throw new HttpsError("not-found", "Yuklangan diktant rasmlari topilmadi.");
  } else if (isValidStoredDictationPath(legacyStoragePath, uid, topicNumber)) {
    uploadedFiles = [bucket.file(legacyStoragePath)];
  } else {
    throw new HttpsError("permission-denied", "Diktant paketi yoki fayl yo'li noto'g'ri.");
  }
  if (uploadedFiles.length > 20) throw new HttpsError("resource-exhausted", "Bir topshiriqda 20 tadan ortiq rasm yuborib bo'lmaydi.");

  const validated = [];
  let totalSize = 0;
  for (const file of uploadedFiles) {
    const storagePath = file.name;
    if (!isValidStoredDictationPath(storagePath, uid, topicNumber)) {
      throw new HttpsError("permission-denied", "Diktant fayli yo'li yoki nomi noto'g'ri.");
    }
    let metadata;
    try { [metadata] = await file.getMetadata(); }
    catch (_) { throw new HttpsError("not-found", "Diktant rasmi Storage'da topilmadi."); }
    const size = Number(metadata.size || 0);
    const contentType = metadata.contentType || "";
    const custom = metadata.metadata || {};
    if (!size || size > MAX_BYTES || !ALLOWED_TYPES.has(contentType)) {
      throw new HttpsError("failed-precondition", "Rasmlardan birining hajmi yoki formati talabga mos emas.");
    }
    if (custom.ownerUid !== uid || custom.course !== "yonsei3" || custom.topic !== String(topicNumber)
      || (isValidBatchId(batchId) && custom.batchId !== batchId)) {
      throw new HttpsError("permission-denied", "Rasm metama'lumotlari mos kelmadi.");
    }
    const [bytes] = await file.download();
    if (bytes.length !== size || !imageSignatureIsValid(bytes, contentType)) {
      throw new HttpsError("invalid-argument", "Yuklangan fayllardan biri haqiqiy JPG, PNG yoki WEBP rasm emas.");
    }
    totalSize += size;
    validated.push({ storagePath, contentType, size });
  }
  validated.sort((a, b) => a.storagePath.localeCompare(b.storagePath));
  const storagePaths = validated.map((item) => item.storagePath);
  const firstImage = validated[0];

  const db = getFirestore();
  const submissionId = `${uid}_yonsei3_${topicNumber}`;
  const ref = db.collection("yonsei3DictationSubmissions").doc(submissionId);
  try {
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists && existing.data().status !== "rejected") {
        throw new HttpsError("already-exists", "Bu mavzu uchun topshiriq allaqachon yuborilgan yoki tasdiqlangan.");
      }
      let writtenTestRef = null;
      if (!existing.exists || existing.data().status !== "rejected") {
        if (!/^[a-f0-9-]{36}$/i.test(writtenTestSessionId)) {
          throw new HttpsError("failed-precondition", "Yozma test serverda yakunlanmagan.");
        }
        writtenTestRef = db.collection("yonsei3WrittenTestSessions").doc(writtenTestSessionId);
        const writtenTestSnap = await tx.get(writtenTestRef);
        const testData = writtenTestSnap.exists ? writtenTestSnap.data() : null;
        if (!testData || testData.uid !== uid || Number(testData.topicNumber) !== topicNumber
          || testData.completed !== true || testData.passed !== true || testData.consumed === true) {
          throw new HttpsError("failed-precondition", "Yozma test natijasi server tomonidan tasdiqlanmagan yoki avval ishlatilgan.");
        }
      }
      for (let previousNumber = 1; previousNumber < topicNumber; previousNumber++) {
        const previousRef = db.collection("yonsei3DictationSubmissions").doc(`${uid}_yonsei3_${previousNumber}`);
        const previous = await tx.get(previousRef);
        const previousData = previous.exists ? previous.data() : null;
        if (!previousData || previousData.uid !== uid || previousData.course !== "yonsei3"
          || !COMPLETED_STATUSES.includes(previousData.status)) {
          throw new HttpsError("failed-precondition", `${previousNumber}-mavzu diktanti hali muvaffaqiyatli topshirilmagan yoki rad etilgan. Avval shu mavzuni qayta topshiring.`);
        }
      }
      if (writtenTestRef) tx.update(writtenTestRef, { consumed: true, consumedAt: FieldValue.serverTimestamp() });
      const old = existing.exists ? existing.data() : null;
      const attempts = Array.isArray(old?.attempts) ? old.attempts.slice(-9) : [];
      if (old) {
        const oldVersion = Number(old.submissionVersion || 1);
        const oldPaths = Array.isArray(old.storagePaths) && old.storagePaths.length ? old.storagePaths : (old.storagePath ? [old.storagePath] : []);
        const history = {
          storagePath: old.storagePath || oldPaths[0] || "", storagePaths: oldPaths,
          contentType: old.contentType || "", size: Number(old.size || 0),
          submittedAt: old.submittedAt || null, status: old.status || "unknown",
          reviewedAt: old.reviewedAt || null, reviewedBy: old.reviewedBy || null,
          teacherComment: old.teacherComment || "", submissionVersion: oldVersion
        };
        tx.set(ref.collection("attempts").doc(String(oldVersion)), history);
        attempts.push(history);
      }
      const submissionVersion = Number(old?.submissionVersion || 0) + 1;
      tx.set(ref, {
        uid, topicNumber, topicTitle: TOPIC_TITLES[String(topicNumber)], course: "yonsei3",
        storagePath: firstImage.storagePath, storagePaths,
        contentType: firstImage.contentType, size: totalSize, imageCount: storagePaths.length,
        status: "submitted", submissionVersion,
        submittedAt: FieldValue.serverTimestamp(), verifiedAt: FieldValue.serverTimestamp(), attempts,
        reviewedAt: FieldValue.delete(), reviewedBy: FieldValue.delete(), teacherComment: FieldValue.delete()
      }, { merge: true });
    });
  } catch (error) {
    // Do not remove files on transaction failure: the same batch may have been
    // committed by a concurrent retry. The explicit cleanup callable is used only
    // for failed uploads before this submission call.
    if (error instanceof HttpsError) throw error;
    console.error("submitYonsei3Dictation transaction failed", error);
    throw new HttpsError("internal", "Topshiriqni saqlashda server xatoligi yuz berdi.");
  }
  const latest = await ref.get();
  return { ok: true, submissionId, topicNumber, topicTitle: TOPIC_TITLES[String(topicNumber)],
    status: "submitted", submissionVersion: Number(latest.data()?.submissionVersion || 1), imageCount: storagePaths.length };
});

// Mavzu completeYonseiTopic orqali tugaydi. Eski rasmli topshiriqlar ham, rad etilgani ham tugagan hisoblanadi.
// "rejected" doim bo'sh: eski ochiq sahifalar undan rasm qayta so'ramasin.
exports.getYonsei3Progress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const [snap, practice] = await Promise.all([getFirestore().collection("yonsei3DictationSubmissions")
    .where("uid", "==", uid).where("course", "==", "yonsei3").get(), readDictationPractice(uid, "yonsei3")]);
  const byTopic = new Map();
  for (const doc of snap.docs) {
    const data = doc.data();
    const n = Number(data.topicNumber);
    if (!Number.isInteger(n) || n < 1 || n > 30) continue;
    byTopic.set(n, { id: doc.id, status: data.status, topicNumber: n,
      topicTitle: data.topicTitle || TOPIC_TITLES[String(n)],
      teacherComment: data.teacherComment || "", reviewedAt: data.reviewedAt?.toMillis?.() || null });
  }
  // Only the continuous sequence counts. This automatically locks later topics.
  const completed = [];
  for (let n = 1; n <= 30; n++) {
    const item = byTopic.get(n);
    if (!item || !COMPLETED_STATUSES.includes(item.status)) break;
    completed.push(n);
  }
  await completePassedTopics(uid, "yonsei3", completed, TOPIC_TITLES);
  return { completed, dictationSubmitted: completed, rejected: [], dictationDone: practice.done, dictationDrafts: practice.drafts, dictationTeacherDone: practice.teacherDone };
});

// Teacher-only queue. The server independently checks the teacher profile.
exports.listYonsei3Submissions = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const status = ["submitted", "approved", "rejected"].includes(request.data?.status) ? request.data.status : "submitted";
  const snap = await getFirestore().collection("yonsei3DictationSubmissions")
    .where("course", "==", "yonsei3").where("status", "==", status)
    .orderBy("submittedAt", "desc").limit(50).get();
  // Read only the profiles belonging to the latest 50 submissions; never scan the full users collection.
  const profileNames = await readStudentNames(getFirestore(), snap.docs.map((doc) => doc.data().uid));

  const items = await Promise.all(snap.docs.map(async (doc) => {
    const d = doc.data();
    const legacyAttempts = Array.isArray(d.attempts) ? d.attempts : [];
    const historySnap = await doc.ref.collection("attempts").orderBy("submissionVersion", "asc").get();
    const byVersion = new Map();
    for (const a of legacyAttempts) byVersion.set(Number(a.submissionVersion || 0), a);
    for (const attemptDoc of historySnap.docs) byVersion.set(Number(attemptDoc.data().submissionVersion || attemptDoc.id), attemptDoc.data());
    const attempts = [...byVersion.values()].sort((a, b) => Number(a.submissionVersion || 0) - Number(b.submissionVersion || 0)).map((a) => ({
      contentType: a.contentType || "",
      size: Number(a.size || 0),
      submittedAt: a.submittedAt?.toMillis?.() || null,
      status: a.status || "unknown",
      reviewedAt: a.reviewedAt?.toMillis?.() || null,
      reviewedBy: a.reviewedBy || null,
      teacherComment: a.teacherComment || "",
      imageCount: Array.isArray(a.storagePaths) ? a.storagePaths.length : (a.storagePath ? 1 : 0),
      submissionVersion: Number(a.submissionVersion || 0)
    }));
    return { id: doc.id, uid: d.uid, studentName: profileNames.get(String(d.uid || "")) || "",
      topicNumber: d.topicNumber, topicTitle: d.topicTitle,
      contentType: d.contentType, size: d.size, imageCount: Number(d.imageCount || (Array.isArray(d.storagePaths) ? d.storagePaths.length : 1)),
      status: d.status, submissionVersion: Number(d.submissionVersion || 1),
      submittedAt: d.submittedAt?.toMillis?.() || null,
      teacherComment: d.teacherComment || "", attempts };
  }));
  return { items };
});

// Teacher-only short-lived image access. Do not issue permanent Firebase download-token URLs.
// A teacher can request only the current submission image or a recorded prior attempt.
exports.getYonsei3DictationImage = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const submissionId = String(request.data?.submissionId || "");
  const version = Number(request.data?.submissionVersion);
  const offsetRaw = String(request.data?.pageToken || "0");
  const offset = /^\d+$/.test(offsetRaw) ? Number(offsetRaw) : NaN;
  if (!submissionId || submissionId.length > 180 || submissionId.includes("/")
    || !Number.isInteger(version) || version < 1 || !Number.isSafeInteger(offset) || offset < 0) {
    throw new HttpsError("invalid-argument", "Topshiriq, urinish yoki sahifa belgisi noto'g'ri.");
  }
  const snap = await getFirestore().collection("yonsei3DictationSubmissions").doc(submissionId).get();
  if (!snap.exists || snap.data().course !== "yonsei3") throw new HttpsError("not-found", "Diktant topshirig'i topilmadi.");
  const data = snap.data();
  if (!hasCanonicalSubmissionIdentity(submissionId, data)) throw new HttpsError("failed-precondition", "Topshiriq identifikatori noto'g'ri.");
  let attemptData = data;
  if (Number(data.submissionVersion || 1) !== version) {
    const attemptSnap = await snap.ref.collection("attempts").doc(String(version)).get();
    if (attemptSnap.exists) attemptData = attemptSnap.data();
    else {
      const legacy = (Array.isArray(data.attempts) ? data.attempts : []).find((item) => Number(item.submissionVersion || 0) === version);
      if (!legacy) throw new HttpsError("not-found", "Ushbu urinish topilmadi.");
      attemptData = legacy;
    }
  }
  const paths = Array.isArray(attemptData.storagePaths) && attemptData.storagePaths.length
    ? attemptData.storagePaths : (attemptData.storagePath ? [attemptData.storagePath] : []);
  if (!paths.length || paths.some((path) => !isValidStoredDictationPath(path, data.uid, data.topicNumber))) {
    throw new HttpsError("not-found", "Ushbu urinish uchun rasmlar topilmadi.");
  }
  const pageSize = 5;
  const page = paths.slice(offset, offset + pageSize);
  const images = await Promise.all(page.map(async (storagePath) => {
    const [url] = await getStorage().bucket().file(storagePath).getSignedUrl({
      version: "v4", action: "read", expires: Date.now() + 5 * 60 * 1000
    });
    return { url };
  }));
  const nextOffset = offset + page.length;
  return { images, nextPageToken: nextOffset < paths.length ? String(nextOffset) : null, expiresInSeconds: 300 };
});

exports.reviewYonsei3Submission = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const submissionId = String(request.data?.submissionId || "");
  const decision = String(request.data?.decision || "");
  const expectedVersion = Number(request.data?.submissionVersion);
  const teacherComment = String(request.data?.teacherComment || "").trim().slice(0, 1000);
  if (!submissionId || submissionId.length > 180 || submissionId.includes("/") || !["approved", "rejected"].includes(decision) || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new HttpsError("invalid-argument", "Topshiriq yoki qaror ma'lumoti noto'g'ri.");
  }
  if (decision === "rejected" && teacherComment.length < 3) {
    throw new HttpsError("invalid-argument", "Rad etish uchun kamida 3 belgidan iborat izoh yozing.");
  }
  const db = getFirestore();
  const ref = db.collection("yonsei3DictationSubmissions").doc(submissionId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Topshiriq topilmadi.");
    const data = snap.data();
    if (data.course !== "yonsei3" || !hasCanonicalSubmissionIdentity(submissionId, data)) {
      throw new HttpsError("failed-precondition", "Topshiriq ma'lumotlari noto'g'ri.");
    }
    if (data.status !== "submitted") {
      throw new HttpsError("failed-precondition", "Bu topshiriq allaqachon ko'rib chiqilgan.");
    }
    if (Number(data.submissionVersion || 1) !== expectedVersion) {
      throw new HttpsError("aborted", "Bu topshiriq yangilangan. O'qituvchi ro'yxatini yangilab, yangi rasmni tekshiring.");
    }
    tx.update(ref, { status: decision, reviewedBy: request.auth.uid,
      reviewedAt: FieldValue.serverTimestamp(), teacherComment });
  });
  return { ok: true, submissionId, status: decision };
});


const { readReviewEntries } = require("./review-store");
// Teacher-only paginated student statistics. Admin SDK reads bypass client rules;
// the callable still enforces the active teacher profile and returns only summary fields.
exports.getTeacherStudentStats = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const db = getFirestore();
  const rawSize = Number(request.data?.pageSize || 50);
  const pageSize = Math.max(1, Math.min(50, Number.isInteger(rawSize) ? rawSize : 50));
  const cursor = typeof request.data?.cursor === "string" ? request.data.cursor : "";
  if (cursor.length > 150 || cursor.includes("/")) throw new HttpsError("invalid-argument", "Sahifa belgisi noto'g'ri.");
  let query = db.collection("users").orderBy(FieldPath.documentId()).limit(pageSize);
  if (cursor) {
    const cursorDoc = await db.collection("users").doc(cursor).get();
    if (cursorDoc.exists) query = query.startAfter(cursorDoc);
  }
  const [snap, countSnap] = await Promise.all([query.get(), db.collection("users").count().get()]);
  const now = Date.now();
  const items = await Promise.all(snap.docs.map(async (doc) => {
    const d = doc.data() || {};
    const entries = await readReviewEntries(doc).catch((e) => { console.error("Takrorlash yozuvi o'qilmadi", doc.id, e); return []; });
    const learnedWords = entries.length;
    const dueWords = entries.filter((x) => Number(x.due || 0) > 0 && Number(x.due) <= now).length;
    const stamp = (v) => v && typeof v.toMillis === "function" ? v.toMillis() : (typeof v === "number" ? v : null);
    return { uid: doc.id, email: String(d.accountEmail || "").slice(0, 254),
      displayName: String(d.accountDisplayName || "").slice(0, 100), learnedWords, dueWords,
      lastActiveAt: stamp(d.updatedAt), registeredAt: stamp(d.registeredAt) };
  }));
  return { items, totalCount: Number(countSnap.data().count || 0),
    nextCursor: snap.size === pageSize ? snap.docs[snap.docs.length - 1].id : null };
});


// Student-owned course progress. Students can write only their own bounded summary;
// teacher reads are restricted to students whose kiboCourseAccess flag is true.
const COURSE_PROGRESS_CONFIG = {
  kiboKorean1: { label: "KIBO Korean 1", topicCount: 20 },
  kiboKorean2: { label: "KIBO Korean 2", topicCount: 18 },
  yonsei3: { label: "Yonsei 3", topicCount: 30 },
  yonsei4: { label: "Yonsei 4", topicCount: 30 },
  yonsei5: { label: "Yonsei 5", topicCount: 52 },
  topik34: { label: "TOPIK 3-4급", topicCount: 16, scores: true },
  topikSoz: { label: "TOPIK II so‘zlari", topicCount: 155 }
};
Object.assign(exports, createTeacherComplete({ courses: COURSE_PROGRESS_CONFIG,
  titles: { yonsei3: TOPIC_TITLES, yonsei4: YONSEI4_TOPIC_TITLES, yonsei5: YONSEI5_TOPIC_TITLES }, requireActiveTeacher }));
// Test natijalari: { "1": { first, best, last, tries, done } }, foizlarda.
function cleanScores(value, topicCount) {
  const out = {}, percent = v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  for (let n = 1; n <= topicCount; n++) {
    const s = value && typeof value === "object" ? value[n] : null;
    if (!s || typeof s !== "object") continue;
    out[n] = { first: percent(s.first), best: percent(s.best), last: percent(s.last),
      tries: Math.max(1, Math.min(9999, Math.round(Number(s.tries) || 1))), done: s.done === true };
  }
  return out;
}
function mergeScores(saved, sent) {
  const out = { ...saved };
  for (const [n, s] of Object.entries(sent)) {
    const old = saved[n];
    out[n] = old ? { first: old.first, best: Math.max(old.best, s.best), last: s.last,
      tries: Math.max(old.tries, s.tries), done: old.done || s.done } : s;
  }
  return out;
}
function cleanProgressPayload(value, config) {
  const p = value && typeof value === "object" ? value : {};
  const completedTopics = [...new Set((Array.isArray(p.completedTopics) ? p.completedTopics : [])
    .map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= config.topicCount))].sort((a,b)=>a-b);
  let activeTopic = null;
  if (p.activeTopic && typeof p.activeTopic === "object") {
    const number = Number(p.activeTopic.number);
    if (Number.isInteger(number) && number >= 1 && number <= config.topicCount) {
      const status = ["read", "listen", "memorize", "recall", "test", "finish"].includes(p.activeTopic.status) ? p.activeTopic.status : "in_progress";
      activeTopic = { number, title: String(p.activeTopic.title || "").slice(0,160), status };
    }
  }
  const topicCatalog = (Array.isArray(p.topicCatalog) ? p.topicCatalog : []).slice(0, config.topicCount).map(t => ({
    number: Number(t?.number), title: String(t?.title || "").slice(0,160)
  })).filter(t => Number.isInteger(t.number) && t.number >= 1 && t.number <= config.topicCount && t.title);
  const repeatWords = (Array.isArray(p.repeatWords) ? p.repeatWords : []).slice(0,300).map(w => ({
    ko: String(w?.ko || "").slice(0,120), uz: String(w?.uz || "").slice(0,240),
    topicNumber: Math.max(0, Math.min(config.topicCount, Number(w?.topicNumber) || 0)),
    topicTitle: String(w?.topicTitle || "").slice(0,160)
  })).filter(w => w.ko && w.uz);
  return { completedTopics, topicCatalog, activeTopic, repeatWords, clientUpdatedAt: Number(p.updatedAt) || Date.now() };
}
exports.saveStudentCourseProgress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const courseKey = String(request.data?.courseKey || "");
  const config = COURSE_PROGRESS_CONFIG[courseKey];
  if (!config) throw new HttpsError("invalid-argument", "Kurs turi noto'g'ri.");
  const progress = cleanProgressPayload(request.data?.progress, config);
  const ref = getFirestore().collection("kiboStudentCourseProgress").doc(request.auth.uid);
  await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data()?.courses?.[courseKey] || {}) : {};
    const mergedCompleted = [...new Set([
      ...(Array.isArray(existing.completedTopics) ? existing.completedTopics : []),
      ...progress.completedTopics
    ])].map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= config.topicCount)
      .sort((a, b) => a - b);
    tx.set(ref, {
      uid: request.auth.uid,
      courses: {
        [courseKey]: {
          ...progress,
          completedTopics: mergedCompleted,
          ...(config.scores ? { scores: mergeScores(cleanScores(existing.scores, config.topicCount), cleanScores(request.data?.progress?.scores, config.topicCount)) } : {}),
          updatedAt: FieldValue.serverTimestamp()
        }
      }
    }, { merge: true });
  });
  return { ok: true };
});

// Student reads only their own saved course progress.
exports.getStudentCourseProgress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const courseKey = String(request.data?.courseKey || "");
  if (!COURSE_PROGRESS_CONFIG[courseKey]) {
    throw new HttpsError("invalid-argument", "Kurs turi noto'g'ri.");
  }
  const snap = await getFirestore().collection("kiboStudentCourseProgress").doc(request.auth.uid).get();
  const course = snap.exists ? (snap.data()?.courses?.[courseKey] || {}) : {};
  return {
    ok: true,
    courseKey,
    progress: {
      completedTopics: Array.isArray(course.completedTopics) ? course.completedTopics : [],
      topicCatalog: Array.isArray(course.topicCatalog) ? course.topicCatalog : [],
      activeTopic: course.activeTopic || null,
      repeatWords: Array.isArray(course.repeatWords) ? course.repeatWords : [],
      ...(COURSE_PROGRESS_CONFIG[courseKey].scores ? { scores: cleanScores(course.scores, COURSE_PROGRESS_CONFIG[courseKey].topicCount) } : {}),
      updatedAt: course.updatedAt?.toMillis?.() || Number(course.clientUpdatedAt) || null
    }
  };
});
// O'qituvchiga: kursning bugun va undan oldin takrorlanishi kerak bo'lgan so'zlari. Kelajakdagilar qo'shilmaydi.
// due - o'quvchining o'z vaqtidagi kun boshlanishi, shuning uchun due <= hozir "bugun yoki oldinroq" degani.
const REVIEW_PREFIX = { kiboKorean1: "KIBO Korean 1 ·", kiboKorean2: "KIBO Korean 2 ·", yonsei3: "Foundation · Yonsei 3 ·",
  yonsei4: "Foundation · Yonsei 4 ·", yonsei5: "Foundation · Yonsei 5 ·", topikSoz: "TOPIK II so‘zlari ·" };
async function dueReview(userSnap, courseKey) {
  const prefix = REVIEW_PREFIX[courseKey], now = Date.now();
  if (!prefix || !userSnap.exists) return { dueCount: 0, repeatWords: [] };
  try {
    const due = (await readReviewEntries(userSnap)).filter((w) => w.ko && Number(w.due) > 0 && Number(w.due) <= now && String(w.sectionTitle || "").startsWith(prefix))
      .sort((a, b) => Number(a.due) - Number(b.due));
    return { dueCount: due.length, repeatWords: due.slice(0, 300).map((w) => {
      const title = String(w.sectionTitle);
      return { ko: String(w.ko), uz: String(w.uz || ""), topicNumber: Number(title.match(/(\d+)-(?:mavzu|dars)/)?.[1]) || 0, topicTitle: title };
    }) };
  } catch (e) {
    console.error("Takrorlash yozuvi o'qilmadi", userSnap.id, e);
    return { dueCount: null, repeatWords: [] };
  }
}
exports.getTeacherCourseProgress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const courseKey = String(request.data?.courseKey || "");
  const config = COURSE_PROGRESS_CONFIG[courseKey];
  if (!config) throw new HttpsError("invalid-argument", "Kurs turi noto'g'ri.");
  const db = getFirestore();
  const accessSnap = await db.collection("kiboCourseAccess").get();
  const permitted = accessSnap.docs.filter(doc => doc.data()?.[courseKey] === true);
  // Yonsei kurslarida tugallangan mavzular serverdagi yozuvlardan olinadi.
  const dictationCourse = { yonsei3: { collection: "yonsei3DictationSubmissions", titles: TOPIC_TITLES },
    yonsei4: { collection: "yonsei4DictationSubmissions", titles: YONSEI4_TOPIC_TITLES },
    yonsei5: { collection: "yonsei5DictationSubmissions", titles: YONSEI5_TOPIC_TITLES } }[courseKey];
  const items = await Promise.all(permitted.map(async doc => {
    const uid = doc.id, access = doc.data();
    const [progressSnap, userSnap, yonseiSnap, dictationPractice] = await Promise.all([
      db.collection("kiboStudentCourseProgress").doc(uid).get(),
      db.collection("users").doc(uid).get(),
      dictationCourse ? db.collection(dictationCourse.collection).where("uid", "==", uid).where("course", "==", courseKey).get() : Promise.resolve(null),
      dictationCourse ? readDictationPractice(uid, courseKey) : Promise.resolve({ topics: {}, teacherDone: [] })
    ]);
    const raw = progressSnap.exists ? (progressSnap.data()?.courses?.[courseKey] || {}) : {};
    const profile = userSnap.exists ? userSnap.data() : {};
    if (dictationCourse && yonseiSnap) {
      const statusByTopic = new Map();
      yonseiSnap.docs.forEach(d => { const n = Number(d.data().topicNumber); if (Number.isInteger(n) && n >= 1 && n <= config.topicCount) statusByTopic.set(n, d.data().status); });
      const serverCompleted = [];
      for (let n = 1; n <= config.topicCount; n++) { if (!COMPLETED_STATUSES.includes(statusByTopic.get(n))) break; serverCompleted.push(n); }
      raw.completedTopics = serverCompleted;
      raw.topicCatalog = Object.entries(dictationCourse.titles).map(([number,title]) => ({ number: Number(number), title }));
    }
    let authUser = null;
    try { authUser = await require("firebase-admin/auth").getAuth().getUser(uid); } catch (_) {}
    const completedTopics = Array.isArray(raw.completedTopics) ? raw.completedTopics : [];
    const { dueCount, repeatWords } = await dueReview(userSnap, courseKey);
    const ts = raw.updatedAt?.toMillis ? raw.updatedAt.toMillis() : Number(raw.clientUpdatedAt) || null;
    return {
      uid, email: String(access.email || authUser?.email || profile.accountEmail || ""),
      displayName: String(studentName(profile, authUser) || access.email || authUser?.email || uid).slice(0,120),
      topicCount: config.topicCount,
      progress: { completedTopics, topicCatalog: Array.isArray(raw.topicCatalog) ? raw.topicCatalog : [], activeTopic: raw.activeTopic || null, dueCount, repeatWords, updatedAt: ts, teacherCompleted: Array.isArray(raw.teacherCompleted) ? raw.teacherCompleted : [], ...(config.scores ? { scores: cleanScores(raw.scores, config.topicCount) } : {}) },
      dictationPractice: dictationPractice.topics, dictationTeacherDone: dictationPractice.teacherDone
    };
  }));
  items.sort((a,b) => (a.displayName || "").localeCompare(b.displayName || "", "uz"));
  return { courseKey, courseLabel: config.label, items };
});

// KIBO Korean 1 final exam. Prompts are sent to the client; correct answers stay server-side.
const KIBO1_FINAL_QUESTIONS = [
  // 52 grammar questions (content grounded in KIBO Korean 1 source pages).
  {id:"g01",type:"grammar",q:"받침이 있는 명사 뒤에 알맞은 표현을 고르세요. 책___",o:["이에요","예요","에요","이예요"],a:0},
  {id:"g02",type:"grammar",q:"받침이 없는 명사 뒤에 알맞은 표현을 고르세요. 시계___",o:["이에요","예요","이예요","에요요"],a:1},
  {id:"g03",type:"grammar",q:"빈칸에 알맞은 조사를 고르세요. 저___ 수잔이에요.",o:["은","는","이","을"],a:1},
  {id:"g04",type:"grammar",q:"빈칸에 알맞은 표현을 고르세요. 저는 필리핀 사람___.",o:["이예요","예요","입니다","있어요"],a:2},
  {id:"g05",type:"grammar",q:"질문 표현으로 알맞은 것을 고르세요. 학생___?",o:["입니다","입니까","아닙니다","있습니다"],a:1},
  {id:"g06",type:"grammar",q:"‘Men mo‘g‘ul emasman’ jumlasiga mos ifodani tanlang.",o:["몽골 사람입니다","몽골 사람이 아닙니다","몽골 사람이 있습니다","몽골 사람입니까"],a:1},
  {id:"g07",type:"grammar",q:"‘있다’ fe’lining rasmiy darak shaklini tanlang.",o:["있습니다","있어요요","있으세요","있습니까?"],a:0},
  {id:"g08",type:"grammar",q:"‘없다’ fe’lining rasmiy so‘roq shaklini tanlang.",o:["없습니다","없습니까?","없어요","없으세요"],a:1},
  {id:"g09",type:"grammar",q:"‘먹다’ fe’lining -습니다 shakli qaysi?",o:["먹습니다","먹습니다요","먹으습니다","먹ㅂ니다"],a:0},
  {id:"g10",type:"grammar",q:"‘보다’ fe’lining -ㅂ니다 shaklini tanlang.",o:["보습니다","봅니다","보ㅂ니다","봐습니다"],a:1},
  {id:"g11",type:"grammar",q:"‘사다’ fe’lining -아요/어요 shakli qaysi?",o:["사어요","사요","사아요","삽니다"],a:1},
  {id:"g12",type:"grammar",q:"‘먹다’ fe’lining -아요/어요 shaklini tanlang.",o:["먹아요","먹어요","먹해요","먹여요"],a:1},
  {id:"g13",type:"grammar",q:"‘공부하다’ fe’lining kundalik nutq shaklini tanlang.",o:["공부하요","공부해요","공부어요","공부아요"],a:1},
  {id:"g14",type:"grammar",q:"Harakat bajariladigan joyni ko‘rsatuvchi qo‘shimchani tanlang: 시장___ 과일을 사요.",o:["에","에서","에게","까지"],a:1},
  {id:"g15",type:"grammar",q:"‘-세요’ shaklining mos qo‘llanishini tanlang.",o:["앉다 → 앉으세요","앉다 → 앉세요","앉다 → 앉아요세요","앉다 → 앉습니다세요"],a:0},
  {id:"g16",type:"grammar",q:"‘오다’ fe’liga -세요 qo‘shilganda qaysi shakl hosil bo‘ladi?",o:["오으세요","오세요","와세요","옵세요"],a:1},
  {id:"g17",type:"grammar",q:"‘Va’ ma’nosidagi bog‘lovchini tanlang: 의자___ 책상이 있어요.",o:["하고","에서","에게","부터"],a:0},
  {id:"g18",type:"grammar",q:"‘-지 않아요’ qanday ma’noni bildiradi?",o:["O‘tgan zamon","Inkor","Kelasi zamon","Buyruq"],a:1},
  {id:"g19",type:"grammar",q:"‘읽다’ fe’lining inkor shaklini tanlang.",o:["읽지 않아요","읽어요 않아요","읽고 않아요","읽습니다 않다"],a:0},
  {id:"g20",type:"grammar",q:"‘-부터 -까지’ qanday ma’noni bildiradi?",o:["Kimga?","Qayerda?","-dan -gacha","-bilan"],a:2},
  {id:"g21",type:"grammar",q:"‘월요일부터 수요일까지’ tarjimasini tanlang.",o:["Dushanbadan chorshanbagacha","Dushanba va chorshanba","Chorshanbadan jumagacha","Har dushanba"],a:0},
  {id:"g22",type:"grammar",q:"‘-지만’ qanday ma’noda ishlatiladi?",o:["Chunki","Lekin","Uchun","Oldin"],a:1},
  {id:"g23",type:"grammar",q:"‘비싸지만 좋아요’ jumlasining tarjimasini tanlang.",o:["Qimmat, shuning uchun yaxshi","Qimmat bo‘lsa ham yaxshi","Arzon va yaxshi","Qimmat emas"],a:1},
  {id:"g24",type:"grammar",q:"‘만들다’ fe’lining -아/어서 shaklini tanlang.",o:["만들어서","만들어서요","만들아","만들고서"],a:0},
  {id:"g25",type:"grammar",q:"‘공부하다’ fe’lining majburiyat shaklini tanlang.",o:["공부하고 싶어요","공부해야 해요","공부할 수 있어요","공부하러 가요"],a:1},
  {id:"g26",type:"grammar",q:"‘다섯 개 주세요’ jumlasidagi -주세요 qanday vazifada?",o:["Iltimos qilib so‘rash","O‘tgan zamon","Inkor","Taqqoslash"],a:0},
  {id:"g27",type:"grammar",q:"‘공원에 가서 산책했어요’ jumlasida -아서/어서 qanday vazifada?",o:["Harakatlarni ketma-ket bog‘lash","Kelasi zamon","Inkor","Hurmat shakli"],a:0},
  {id:"g28",type:"grammar",q:"‘에게/한테’ qo‘shimchalari qanday ma’noni bildiradi?",o:["Kimga","Qayerdan","Qachongacha","Nima bilan"],a:0},
  {id:"g29",type:"grammar",q:"‘친구한테 전화를 걸었어요’ jumlasidagi -한테 nimani bildiradi?",o:["Do‘stdan","Do‘stga","Do‘st bilan","Do‘st haqida"],a:1},
  {id:"g30",type:"grammar",q:"‘-지요?’ shakli ko‘pincha qanday ma’noda ishlatiladi?",o:["Tasdiq kutuvchi savol","Buyruq","Inkor","O‘tgan zamon"],a:0},
  {id:"g31",type:"grammar",q:"‘수영을 할 수 있어요’ jumlasining ma’nosini tanlang.",o:["Suzishni xohlayman","Suzishni bilaman/qila olaman","Suzishim kerak","Suzmadim"],a:1},
  {id:"g32",type:"grammar",q:"‘-아/어 주세요’ ifodasini tanlang.",o:["Iltimos, qilib bering","Qila olmayman","Qilmoqchiman","Qildim"],a:0},
  {id:"g33",type:"grammar",q:"‘먹다’ fe’lining -을게요 shaklini tanlang.",o:["먹을게요","먹게요","먹으게요","먹을 거예요요"],a:0},
  {id:"g34",type:"grammar",q:"‘-(으)니까’ qo‘shimchasi ushbu misolda qanday ma’noni beradi? 비가 오니까 우산을 쓰세요.",o:["Sabab","Maqsad","Kelasi zamon","Taqqoslash"],a:0},
  {id:"g35",type:"grammar",q:"‘보다’ fe’lining -아/어서 shaklini tanlang.",o:["봐어서","봐서","보고서","보어서"],a:1},
  {id:"g36",type:"grammar",q:"‘-(으)러 가요’ qanday ma’noni bildiradi?",o:["Biror ish qilish uchun bormoq","Biror ishni tugatmoq","Biror ishni qila olmoq","Biror ishni inkor qilmoq"],a:0},
  {id:"g37",type:"grammar",q:"‘먹으러 가요’ tarjimasini tanlang.",o:["Ovqat yeb bo‘ldim","Ovqat yeyish uchun boraman","Ovqat yey olmayman","Ovqat yegim kelmaydi"],a:1},
  {id:"g38",type:"grammar",q:"‘-고 싶어요’ qanday ma’noni bildiradi?",o:["Xohlamoq","Majbur bo‘lmoq","Qila olmoq","O‘tgan zamon"],a:0},
  {id:"g39",type:"grammar",q:"‘-(으)려고 해요’ ifodasining ma’nosini tanlang.",o:["Reja/niyat qilmoq","Inkor qilmoq","O‘tgan zamon","Taqqoslamoq"],a:0},
  {id:"g40",type:"grammar",q:"‘먹다’ fe’lining -(으)려고 하다 shaklini tanlang.",o:["먹려고 해요","먹으려고 해요","먹어려고 해요","먹고려고 해요"],a:1},
  // 28 vocabulary questions drawn from OCR vocabulary and lesson dialogues.
  {id:"v01",type:"vocab",q:"‘가방’ so‘zining tarjimasini toping.",o:["Kitob","Sumka","Stol","Soat"],a:1},
  {id:"v02",type:"vocab",q:"‘볼펜’ so‘zining ma’nosi nima?",o:["Ruchka","Qalam","Daftar","O‘chirg‘ich"],a:0},
  {id:"v03",type:"vocab",q:"‘시계’ so‘zini tarjima qiling.",o:["Stul","Soat","Eshik","Deraza"],a:1},
  {id:"v04",type:"vocab",q:"‘의자’ so‘zining tarjimasini tanlang.",o:["Stul","Stol","To‘shak","Sumka"],a:0},
  {id:"v05",type:"vocab",q:"‘태국’ qaysi davlat?",o:["Filippin","Tailand","Mongoliya","Koreya"],a:1},
  {id:"v06",type:"vocab",q:"‘몽골’ so‘zining tarjimasi qaysi?",o:["Mongoliya","Tailand","Vetnam","Xitoy"],a:0},
  {id:"v07",type:"vocab",q:"‘필리핀’ qaysi davlat nomi?",o:["Filippin","Hindiston","Yaponiya","Koreya"],a:0},
  {id:"v08",type:"vocab",q:"‘침대’ so‘zining ma’nosi nima?",o:["Divan","To‘shak","Javon","Oshxona"],a:1},
  {id:"v09",type:"vocab",q:"‘주방’ so‘zini tarjima qiling.",o:["Yotoqxona","Oshxona","Mehmonxona","Hojatxona"],a:1},
  {id:"v10",type:"vocab",q:"‘남편’ so‘zining tarjimasi qaysi?",o:["O‘g‘il","Er","Aka","Ota"],a:1},
  {id:"v11",type:"vocab",q:"‘생일’ so‘zining ma’nosi nima?",o:["To‘y","Tug‘ilgan kun","Bayram","Ta’til"],a:1},
  {id:"v12",type:"vocab",q:"‘케이크’ so‘zini tarjima qiling.",o:["Non","Tort","Meva","Shirin choy"],a:1},
  {id:"v13",type:"vocab",q:"‘배추’ nima?",o:["Karam","Kartoshka","Sabzi","Piyoz"],a:0},
  {id:"v14",type:"vocab",q:"‘수박’ so‘zining tarjimasi qaysi?",o:["Qovun","Tarvuz","Olma","Uzum"],a:1},
  {id:"v15",type:"vocab",q:"‘공원’ so‘zini tarjima qiling.",o:["Maktab","Bog‘","Bozor","Kasalxona"],a:1},
  {id:"v16",type:"vocab",q:"‘고속버스’ nimani anglatadi?",o:["Tezyurar avtobus","Poyezd","Metro","Taksi"],a:0},
  {id:"v17",type:"vocab",q:"‘주민 센터’ so‘zining ma’nosi nima?",o:["Savdo markazi","Mahalla/fuqarolar markazi","Temiryo‘l bekati","Kutubxona"],a:1},
  {id:"v18",type:"vocab",q:"‘우체국’ so‘zining tarjimasi qaysi?",o:["Bank","Pochta","Dorixona","Politsiya"],a:1},
  {id:"v19",type:"vocab",q:"‘소포’ so‘zining ma’nosi nima?",o:["Posilka","Xat","Hujjat","Chipta"],a:0},
  {id:"v20",type:"vocab",q:"‘저울’ so‘zining tarjimasini toping.",o:["Quti","Tarozi","Konvert","Manzil"],a:1},
  // Additional source-checked questions from later units (18–20) and unit review pages.
  {id:"g41",type:"grammar",q:"‘먹으면서’ shakli qaysi ma’noni bildiradi?",o:["Yeb bo‘lgandan keyin","Yeyayotib / yeyish bilan bir vaqtda","Yeyish uchun","Yeyishi kerak"],a:1},
  {id:"g42",type:"grammar",q:"‘학생이면서 주부예요’ jumlasida ‘이면서’ qanday vazifada?",o:["Ikki rolni birlashtiradi: ham..., ham...","O‘tgan zamonni bildiradi","Inkor qiladi","Maqsadni bildiradi"],a:0},
  {id:"g43",type:"grammar",q:"‘신문이나 뉴스를 봐요’ jumlasidagi ‘이나’ qanday ma’no beradi?",o:["Faqat","Yoki / masalan ... yoki ...","Chunki","Gacha"],a:1},
  {id:"g44",type:"grammar",q:"‘서울에서 부산까지’ birikmasidagi ‘에서 ~ 까지’ nimani bildiradi?",o:["Boshlanish joyidan manzilgacha","Faqat manzilni","Kimga tegishliligini","Harakat sababini"],a:0},
  {id:"g45",type:"grammar",q:"‘우체국에 가려고 해요’ tarjimasini tanlang.",o:["Pochtaga bordim","Pochtaga bormoqchiman / borishni rejalayapman","Pochtaga bora olmayman","Pochtadan keldim"],a:1},
  {id:"g46",type:"grammar",q:"‘어떤 계절을 좋아해요?’ savolidagi ‘어떤’ so‘zi qanday ma’no beradi?",o:["Qachon?","Qanday / qanaqa?","Qayerda?","Nechta?"],a:1},
  {id:"g47",type:"grammar",q:"‘예쁜 치마를 사고 싶어요’ jumlasida ‘-고 싶어요’ nimani bildiradi?",o:["Sotib olishim shart","Sotib olishni xohlayman","Sotib oldim","Sotib ola olmayman"],a:1},
  {id:"g48",type:"grammar",q:"‘비가 오면서 바람도 불어요’ jumlasidagi ‘-(으)면서’ qaysi ma’noda?",o:["Bir vaqtda sodir bo‘ladigan holat","Kelasi zamon","Sabab","Buyruq"],a:0},
  {id:"g49",type:"grammar",q:"‘먹다’ fe’liga ‘-(으)면서’ qo‘shilganda to‘g‘ri shaklni tanlang.",o:["먹면서","먹으면서","먹면서요","먹어서면서"],a:1},
  {id:"g50",type:"grammar",q:"‘학생’ otiga ‘(이)면서’ qo‘shilganda to‘g‘ri shakl qaysi?",o:["학생면서","학생이면서","학생으면서","학생하면서요"],a:1},
  {id:"g51",type:"grammar",q:"‘사과나 배를 사요’ jumlasining to‘g‘ri tarjimasini toping.",o:["Olma va nok sotib olaman","Olma yoki nok sotib olaman","Olmani nok bilan yeyman","Olma sotib olmasam ham bo‘ladi"],a:1},
  {id:"g52",type:"grammar",q:"‘한국에서 필리핀까지 비행기로 4시간쯤 걸려요’ jumlasida ‘쯤’ nimani anglatadi?",o:["Taxminan","Aniq","Darhol","Hech qachon"],a:0},
  {id:"v21",type:"vocab",q:"‘저고리’ so‘zining ma’nosini toping.",o:["Hanbokning ustki kiyimi","Etik","Sharf","Shim"],a:0},
  {id:"v22",type:"vocab",q:"‘설날’ qaysi bayram?",o:["Koreys yangi yili","Tug‘ilgan kun","Mustaqillik kuni","Hosil bayrami"],a:0},
  {id:"v23",type:"vocab",q:"‘우표’ so‘zining ma’nosi qaysi?",o:["Posilka","Konvert","Pochta indeksi","Pochta markasi"],a:3},
  {id:"v24",type:"vocab",q:"‘주소’ so‘zining tarjimasini tanlang.",o:["Telefon raqami","Manzil","Ism","Sana"],a:1},
  {id:"v25",type:"vocab",q:"‘치마’ nima?",o:["Ko‘ylak yubka","Yubka","Kurtka","Paypoq"],a:1},
  {id:"v26",type:"vocab",q:"‘청바지’ so‘zining ma’nosi nima?",o:["Kal shorti","Jinsi shim","Ko‘ylak","Poyabzal"],a:1},
  {id:"v27",type:"vocab",q:"‘미역국’ qaysi taom?",o:["Dengiz o‘ti sho‘rvasi","Kimchi salati","Guruchli non","Qovurilgan go‘sht"],a:0},
  {id:"v28",type:"vocab",q:"‘딸기’ so‘zining tarjimasi qaysi?",o:["Uzum","Qulupnay","Tarvuz","Olcha"],a:1}
];

function shuffleKiboExam(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function gradeKibo1FinalExamSession(sessionData) {
  const ids = Array.isArray(sessionData.questionIds) ? sessionData.questionIds : [];
  let correct = 0, grammarCorrect = 0, vocabCorrect = 0, grammarTotal = 0, vocabTotal = 0;
  ids.forEach(id => {
    const q = KIBO1_FINAL_QUESTIONS.find(x => x.id === id);
    if (!q) return;
    if (q.type === "grammar") grammarTotal++; else vocabTotal++;
    const answer = Number((sessionData.answers || {})[id]);
    if (Number.isInteger(answer) && answer === q.a) {
      correct++;
      if (q.type === "grammar") grammarCorrect++; else vocabCorrect++;
    }
  });
  const total = ids.length;
  const answered = Object.keys(sessionData.answers || {}).filter(k => ids.includes(k)).length;
  return { total, answered, correct, wrong: total - correct, score: total ? Math.round(correct / total * 100) : 0, passed: total > 0 && Math.round(correct / total * 100) >= 70, grammarCorrect, grammarTotal, vocabCorrect, vocabTotal };
}
async function requireKibo1FinalExamAccess(uid) {
  const snap = await getFirestore().collection("kiboCourseAccess").doc(uid).get();
  if (snap.data()?.kiboKorean1FinalExam !== true) throw new HttpsError("permission-denied", "KIBO Korean 1 yakuniy imtihoniga o'qituvchi ruxsati kerak.");
}
exports.startKiboKorean1FinalExam = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const teacher = await getFirestore().collection("teacherProfiles").doc(uid).get();
  if (teacher.data()?.active !== true) await requireKibo1FinalExamAccess(uid);
  const db = getFirestore();
  const existing = await db.collection("kiboKorean1FinalExamSessions").where("uid", "==", uid).limit(10).get();
  let sessionRef, sessionData;
  const resumable = existing.docs.find(doc => doc.data()?.completed !== true);
  if (resumable) {
    sessionRef = resumable.ref; sessionData = resumable.data();
    if (Number(sessionData.expiresAt) > Date.now()) {
      const ids = sessionData.questionIds || [];
      const qs = ids.map(id => KIBO1_FINAL_QUESTIONS.find(q => q.id === id)).filter(Boolean);
      return { sessionId: sessionRef.id, startedAt: sessionData.startedAt, expiresAt: sessionData.expiresAt, answers: sessionData.answers || {}, questions: qs.map(({id,type,q,o})=>({id,type,q,o})) };
    }
    // If the learner closed the page at the deadline, finalize the expired attempt
    // here as well so the teacher still receives a result record.
    const expiredResult = gradeKibo1FinalExamSession(sessionData);
    await db.runTransaction(async tx => {
      const fresh = await tx.get(sessionRef);
      if (!fresh.exists || fresh.data()?.completed === true) return;
      tx.update(sessionRef, { completed: true, expired: true, finishedAt: FieldValue.serverTimestamp(), result: expiredResult });
      tx.set(db.collection("kiboKorean1FinalExamResults").doc(`${uid}_${sessionRef.id}`), { uid, sessionId: sessionRef.id, ...expiredResult, expired: true, createdAt: FieldValue.serverTimestamp() });
    });
  }
  const questions = shuffleKiboExam(KIBO1_FINAL_QUESTIONS);
  const now = Date.now();
  sessionRef = db.collection("kiboKorean1FinalExamSessions").doc(randomUUID());
  await sessionRef.set({ uid, questionIds: questions.map(q=>q.id), startedAt: now, expiresAt: now + 60*60*1000, completed: false, createdAt: FieldValue.serverTimestamp() });
  return { sessionId: sessionRef.id, startedAt: now, expiresAt: now + 60*60*1000, questions: questions.map(({id,type,q,o})=>({id,type,q,o})) };
});
exports.saveKiboKorean1FinalExamAnswer = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const sessionId = String(request.data?.sessionId || ""), questionId = String(request.data?.questionId || ""), answer = Number(request.data?.answer);
  if (!/^[a-f0-9-]{36}$/i.test(sessionId) || !/^[gv]\d{2}$/.test(questionId) || !Number.isInteger(answer) || answer < 0 || answer > 3) throw new HttpsError("invalid-argument", "Javob formati noto'g'ri.");
  const ref = getFirestore().collection("kiboKorean1FinalExamSessions").doc(sessionId);
  await getFirestore().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Imtihon sessiyasi topilmadi.");
    const d = snap.data();
    if (d.uid !== request.auth.uid) throw new HttpsError("permission-denied", "Bu imtihon sizga tegishli emas.");
    if (d.completed) throw new HttpsError("failed-precondition", "Imtihon yakunlangan.");
    if (Date.now() > Number(d.expiresAt)) throw new HttpsError("deadline-exceeded", "Imtihon vaqti tugadi.");
    if (!Array.isArray(d.questionIds) || !d.questionIds.includes(questionId)) throw new HttpsError("invalid-argument", "Savol ushbu imtihonga tegishli emas.");
    const q = KIBO1_FINAL_QUESTIONS.find(x=>x.id===questionId);
    if (!q || answer >= q.o.length) throw new HttpsError("invalid-argument", "Javob varianti noto'g'ri.");
    tx.set(ref, { answers: { ...(d.answers || {}), [questionId]: answer }, lastAnswerAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { ok: true };
});

exports.finishKiboKorean1FinalExam = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const sessionId = String(request.data?.sessionId || "");
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new HttpsError("invalid-argument", "Imtihon sessiyasi noto'g'ri.");
  const db = getFirestore();
  const ref = db.collection("kiboKorean1FinalExamSessions").doc(sessionId);
  let result;
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Imtihon sessiyasi topilmadi.");
    const d = snap.data();
    if (d.uid !== request.auth.uid) throw new HttpsError("permission-denied", "Bu imtihon sizga tegishli emas.");
    if (d.completed) {
      // Idempotent response: a retry after a network timeout returns the saved result.
      result = d.result || null;
      if (!result) throw new HttpsError("failed-precondition", "Imtihon allaqachon yakunlangan.");
      return;
    }
    // Expired sessions may still be finalized; answer writes are blocked after expiry.
    result = gradeKibo1FinalExamSession(d);
    tx.update(ref, { completed: true, finishedAt: FieldValue.serverTimestamp(), result });
    tx.set(db.collection("kiboKorean1FinalExamResults").doc(`${request.auth.uid}_${sessionId}`), { uid: request.auth.uid, sessionId, ...result, expired: Date.now() > Number(d.expiresAt), createdAt: FieldValue.serverTimestamp() });
  });
  return result;
});
exports.getTeacherKiboKorean1FinalExamResults = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const db = getFirestore();
  const access = await db.collection("kiboCourseAccess").get();
  const permitted = new Map(access.docs.filter(d=>d.data()?.kiboKorean1FinalExam===true).map(d=>[d.id, String(d.data()?.email || "")]));
  const snap = await db.collection("kiboKorean1FinalExamResults").orderBy("createdAt", "desc").limit(200).get();
  const rows = snap.docs.filter(d=>permitted.has(d.data().uid));
  const names = await readStudentNames(db, rows.map(d=>d.data().uid));
  const items = rows.map(d=>({ uid:d.data().uid, displayName:names.get(d.data().uid) || "", email:permitted.get(d.data().uid), sessionId:d.data().sessionId, score:d.data().score, passed:d.data().passed, correct:d.data().correct, total:d.data().total, grammarCorrect:d.data().grammarCorrect, grammarTotal:d.data().grammarTotal, vocabCorrect:d.data().vocabCorrect, vocabTotal:d.data().vocabTotal, createdAt:d.data().createdAt?.toMillis?.() || null }));
  return { items };
});
