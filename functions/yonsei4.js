// Yonsei 4: test, diktant va o'qituvchi tekshiruvi. Yonsei 3 funksiyalari bilan bir xil tartibda ishlaydi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { randomUUID } = require("crypto");
const TOPICS = require("./yonsei4-answer-key.json");

const TOPIC_TITLES = Object.fromEntries(Object.entries(TOPICS).map(([number, topic]) => [number, topic.title]));
const YONSEI4_ANSWER_KEY = Object.fromEntries(Object.entries(TOPICS).map(([number, topic]) => [number, topic.words]));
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
  const legacy = new RegExp(`^yonsei4-lesson-${Number(topicNumber)}-[0-9]+\\.(jpg|png|webp)$`);
  const batched = new RegExp(`^yonsei4-lesson-${Number(topicNumber)}-[a-f0-9-]{36}/[a-f0-9-]{36}\\.(jpg|png|webp)$`, "i");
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
    && submissionId === `${uid}_yonsei4_${topicNumber}`;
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
exports.startYonsei4WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > 30) {
    throw new HttpsError("invalid-argument", "Mavzu raqami noto'g'ri.");
  }
  const words = YONSEI4_ANSWER_KEY[String(topicNumber)] || [];
  if (!words.length) throw new HttpsError("failed-precondition", "Bu mavzu uchun test kaliti topilmadi.");
  const resumeSessionId = String(request.data?.resumeSessionId || "");
  const db = getFirestore();
  // Reopen an existing in-progress test from its server-authoritative position.
  // A returning student may renew an expired session without losing answered words.
  if (resumeSessionId) {
    if (!/^[a-f0-9-]{36}$/i.test(resumeSessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
    const resumeRef = db.collection("yonsei4WrittenTestSessions").doc(resumeSessionId);
    let resumed;
    await db.runTransaction(async tx => {
      const snap = await tx.get(resumeRef);
      if (!snap.exists) throw new HttpsError("not-found", "Saqlangan test sessiyasi topilmadi. Testni qayta boshlang.");
      const d = snap.data();
      if (d.uid !== uid || Number(d.topicNumber) !== topicNumber) throw new HttpsError("permission-denied", "Bu test sessiyasini davom ettirishga ruxsat yo'q.");
      if (d.completed === true) throw new HttpsError("failed-precondition", "Bu test allaqachon yakunlangan.");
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
    const previousRef = db.collection("yonsei4WrittenTestSessions").doc(previousSessionId);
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
  await db.collection("yonsei4WrittenTestSessions").doc(sessionId).create({
    uid, topicNumber, indices, position: 0, wrongIndices: [], completed: false,
    createdAt: FieldValue.serverTimestamp(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
  });
  return { sessionId, topicNumber, total: indices.length,
    prompts: indices.map(i => ({ index: i, meaning: words[i].back })) };
});

exports.submitYonsei4WrittenTestAnswer = onCall(async (request) => {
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
  const ref = db.collection("yonsei4WrittenTestSessions").doc(sessionId);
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
    const correct = YONSEI4_ANSWER_KEY[String(d.topicNumber)]?.[originalIndex];
    if (!correct) throw new HttpsError("internal", "Javob kaliti topilmadi.");
    const isCorrect = isWrittenAnswerCorrect(answer, correct, YONSEI4_ANSWER_KEY[String(d.topicNumber)]);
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

exports.finishYonsei4WrittenTest = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const sessionId = String(request.data?.sessionId || "");
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new HttpsError("invalid-argument", "Test sessiyasi noto'g'ri.");
  const ref = getFirestore().collection("yonsei4WrittenTestSessions").doc(sessionId);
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

exports.cleanupYonsei4DictationBatch = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const topicNumber = Number(request.data?.topicNumber);
  const batchId = String(request.data?.batchId || "");
  if (!Number.isInteger(topicNumber) || topicNumber < 1 || topicNumber > 30
    || !TOPIC_TITLES[String(topicNumber)] || !isValidBatchId(batchId)) {
    throw new HttpsError("invalid-argument", "Diktant paketi ma'lumotlari noto'g'ri.");
  }
  const prefix = `dictations/${uid}/yonsei4-lesson-${topicNumber}-${batchId}/`;
  const bucket = getStorage().bucket();
  const [files] = await bucket.getFiles({ prefix, maxResults: 30 });
  let deleted = 0;
  for (const file of files) {
    try {
      const [meta] = await file.getMetadata();
      const custom = meta.metadata || {};
      if (custom.ownerUid !== uid || custom.course !== "yonsei4"
        || custom.topic !== String(topicNumber) || custom.batchId !== batchId) continue;
      await file.delete({ ignoreNotFound: true });
      deleted++;
    } catch (error) {
      console.warn("Yonsei 4 batch cleanup skipped an object", file.name, error);
    }
  }
  return { ok: true, deleted };
});

exports.submitYonsei4Dictation = onCall(async (request) => {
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
    const prefix = `dictations/${uid}/yonsei4-lesson-${topicNumber}-${batchId}/`;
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
    if (custom.ownerUid !== uid || custom.course !== "yonsei4" || custom.topic !== String(topicNumber)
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
  const submissionId = `${uid}_yonsei4_${topicNumber}`;
  const ref = db.collection("yonsei4DictationSubmissions").doc(submissionId);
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
        writtenTestRef = db.collection("yonsei4WrittenTestSessions").doc(writtenTestSessionId);
        const writtenTestSnap = await tx.get(writtenTestRef);
        const testData = writtenTestSnap.exists ? writtenTestSnap.data() : null;
        if (!testData || testData.uid !== uid || Number(testData.topicNumber) !== topicNumber
          || testData.completed !== true || testData.passed !== true || testData.consumed === true) {
          throw new HttpsError("failed-precondition", "Yozma test natijasi server tomonidan tasdiqlanmagan yoki avval ishlatilgan.");
        }
      }
      for (let previousNumber = 1; previousNumber < topicNumber; previousNumber++) {
        const previousRef = db.collection("yonsei4DictationSubmissions").doc(`${uid}_yonsei4_${previousNumber}`);
        const previous = await tx.get(previousRef);
        const previousData = previous.exists ? previous.data() : null;
        if (!previousData || previousData.uid !== uid || previousData.course !== "yonsei4"
          || !["submitted", "approved"].includes(previousData.status)) {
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
        uid, topicNumber, topicTitle: TOPIC_TITLES[String(topicNumber)], course: "yonsei4",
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
    console.error("submitYonsei4Dictation transaction failed", error);
    throw new HttpsError("internal", "Topshiriqni saqlashda server xatoligi yuz berdi.");
  }
  const latest = await ref.get();
  return { ok: true, submissionId, topicNumber, topicTitle: TOPIC_TITLES[String(topicNumber)],
    status: "submitted", submissionVersion: Number(latest.data()?.submissionVersion || 1), imageCount: storagePaths.length };
});

// A successful student submission completes/unlocks the topic immediately.
// A later teacher rejection blocks that topic and every topic after it until resubmission.
exports.getYonsei4Progress = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  const uid = request.auth.uid;
  const snap = await getFirestore().collection("yonsei4DictationSubmissions")
    .where("uid", "==", uid).where("course", "==", "yonsei4").get();
  const byTopic = new Map();
  const rejected = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    const n = Number(data.topicNumber);
    if (!Number.isInteger(n) || n < 1 || n > 30) continue;
    byTopic.set(n, { id: doc.id, status: data.status, topicNumber: n,
      topicTitle: data.topicTitle || TOPIC_TITLES[String(n)],
      teacherComment: data.teacherComment || "", reviewedAt: data.reviewedAt?.toMillis?.() || null });
    if (data.status === "rejected") rejected.push({ topicNumber: n,
      topicTitle: data.topicTitle || TOPIC_TITLES[String(n)],
      teacherComment: data.teacherComment || "O'qituvchi diktantni qayta ishlashni so'radi.",
      reviewedAt: data.reviewedAt?.toMillis?.() || null });
  }
  // Only the continuous, non-rejected sequence counts. This automatically locks later topics.
  const completed = [];
  for (let n = 1; n <= 30; n++) {
    const item = byTopic.get(n);
    if (!item || !["submitted", "approved"].includes(item.status)) break;
    completed.push(n);
  }
  rejected.sort((a, b) => a.topicNumber - b.topicNumber);
  return { completed, dictationSubmitted: completed, rejected };
});

// Teacher-only queue. The server independently checks the teacher profile.
exports.listYonsei4Submissions = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
  await requireActiveTeacher(request.auth.uid);
  const status = ["submitted", "approved", "rejected"].includes(request.data?.status) ? request.data.status : "submitted";
  const snap = await getFirestore().collection("yonsei4DictationSubmissions")
    .where("course", "==", "yonsei4").where("status", "==", status)
    .orderBy("submittedAt", "desc").limit(50).get();
  // Read only the profiles belonging to the latest 50 submissions; never scan the full users collection.
  const profileRefs = snap.docs
    .map((doc) => String(doc.data().uid || ""))
    .filter(Boolean)
    .map((uid) => getFirestore().collection("users").doc(uid));
  const profileSnaps = profileRefs.length ? await getFirestore().getAll(...profileRefs) : [];
  const profileNames = new Map(profileSnaps.map((profile) => [profile.id,
    String(profile.exists ? (profile.data().profileName || "") : "").trim()]));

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
exports.getYonsei4DictationImage = onCall(async (request) => {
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
  const snap = await getFirestore().collection("yonsei4DictationSubmissions").doc(submissionId).get();
  if (!snap.exists || snap.data().course !== "yonsei4") throw new HttpsError("not-found", "Diktant topshirig'i topilmadi.");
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

exports.reviewYonsei4Submission = onCall(async (request) => {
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
  const ref = db.collection("yonsei4DictationSubmissions").doc(submissionId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Topshiriq topilmadi.");
    const data = snap.data();
    if (data.course !== "yonsei4" || !hasCanonicalSubmissionIdentity(submissionId, data)) {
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

// index.js faqat o'qituvchi statistikasi uchun ishlatadi (Cloud Function emas).
module.exports.YONSEI4_TOPIC_TITLES = TOPIC_TITLES;
