// O'qituvchi o'quvchining mavzularini yoki diktantlarini tanlangan mavzugacha bajarilgan qiladi.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { COMPLETED_STATUSES, hasDictation, practiceRef } = require("./diktant");

const toTopics = (value, count) => [...new Set((Array.isArray(value) ? value : []).map(Number))]
  .filter((n) => Number.isInteger(n) && n >= 1 && n <= count).sort((a, b) => a - b);

function createTeacherComplete({ courses, titles, requireActiveTeacher }) {
  async function readRequest(request) {
    if (!request.auth) throw new HttpsError("unauthenticated", "Avval hisobingizga kiring.");
    const teacher = request.auth.uid;
    await requireActiveTeacher(teacher);
    const studentUid = String(request.data?.studentUid || "");
    const courseKey = String(request.data?.courseKey || "");
    const through = Number(request.data?.throughTopic);
    const config = Object.hasOwn(courses, courseKey) ? courses[courseKey] : null;
    // Natijasi foizda saqlanadigan testlar (scores) qulflanmaydi va ularga soxta natija yozilmaydi.
    if (!config || config.scores) throw new HttpsError("invalid-argument", "Bu kursda mavzularni ochib bo'lmaydi.");
    if (!studentUid || studentUid.length > 128 || studentUid.includes("/")) throw new HttpsError("invalid-argument", "O'quvchi noto'g'ri.");
    if (!Number.isInteger(through) || through < 1 || through > config.topicCount) throw new HttpsError("invalid-argument", "Mavzu raqami noto'g'ri.");
    return { teacher, studentUid, courseKey, through, config, wanted: Array.from({ length: through }, (_, i) => i + 1) };
  }
  const requireAccess = (access, courseKey) => {
    if (access.data()?.[courseKey] !== true) throw new HttpsError("failed-precondition", "O'quvchiga bu kursga ruxsat berilmagan.");
  };
  return {
    // Mavzular: keyingi mavzu ochiladi.
    completeStudentTopics: onCall(async (request) => {
      const { teacher, studentUid, courseKey, config, wanted } = await readRequest(request);
      const db = getFirestore();
      const accessRef = db.collection("kiboCourseAccess").doc(studentUid);
      const progressRef = db.collection("kiboStudentCourseProgress").doc(studentUid);
      // Yonsei kurslarida tugagan mavzular alohida yozuvlarda turadi, qolganlarida progress ichida.
      const yonseiRefs = titles[courseKey]
        ? wanted.map((n) => db.collection(`${courseKey}DictationSubmissions`).doc(`${studentUid}_${courseKey}_${n}`)) : null;

      return db.runTransaction(async (tx) => {
        const [access, progress] = await tx.getAll(accessRef, progressRef);
        requireAccess(access, courseKey);
        const saved = progress.data()?.courses?.[courseKey] || {};
        let already = toTopics(saved.completedTopics, config.topicCount);
        if (yonseiRefs) {
          const topics = await tx.getAll(...yonseiRefs);
          already = wanted.filter((n) => COMPLETED_STATUSES.includes(topics[n - 1].data()?.status));
        }
        const added = wanted.filter((n) => !already.includes(n));
        if (!added.length) return { ok: true, added, teacherCompleted: toTopics(saved.teacherCompleted, config.topicCount) };

        if (yonseiRefs) {
          added.forEach((n) => tx.set(yonseiRefs[n - 1], {
            uid: studentUid, topicNumber: n, topicTitle: titles[courseKey][String(n)] || "", course: courseKey,
            status: "completed", completedAt: FieldValue.serverTimestamp(), completedByTeacher: teacher
          }, { merge: true }));
        }
        const teacherCompleted = toTopics([...(saved.teacherCompleted || []), ...added], config.topicCount);
        // updatedAt o'zgarmaydi: u o'quvchining o'z faolligini bildiradi.
        tx.set(progressRef, { uid: studentUid, courses: { [courseKey]: {
          completedTopics: toTopics([...(saved.completedTopics || []), ...already, ...added], config.topicCount),
          teacherCompleted, teacherCompletedAt: FieldValue.serverTimestamp(), teacherCompletedBy: teacher
        } } }, { merge: true });
        return { ok: true, added, teacherCompleted };
      });
    }),

    // Diktantlar ("Eshitib yozish mashqi"): faqat belgi qo'yiladi, o'quvchi nomidan soxta foiz yozilmaydi.
    completeStudentDictations: onCall(async (request) => {
      const { teacher, studentUid, courseKey, config, wanted } = await readRequest(request);
      if (!titles[courseKey]) throw new HttpsError("invalid-argument", "Bu kursda diktant yo'q.");
      const db = getFirestore();
      const accessRef = db.collection("kiboCourseAccess").doc(studentUid);
      const ref = practiceRef(studentUid, courseKey);
      return db.runTransaction(async (tx) => {
        const [access, practice] = await tx.getAll(accessRef, ref);
        requireAccess(access, courseKey);
        const saved = practice.data() || {};
        const marked = toTopics(saved.teacherDone, config.topicCount);
        const added = wanted.filter((n) => hasDictation(courseKey, n) && !marked.includes(n) && saved.topics?.[n]?.done !== true);
        const teacherDone = toTopics([...marked, ...added], config.topicCount);
        if (added.length) {
          tx.set(ref, { uid: studentUid, course: courseKey, teacherDone,
            teacherDoneAt: FieldValue.serverTimestamp(), teacherDoneBy: teacher }, { merge: true });
        }
        return { ok: true, added, teacherDone };
      });
    })
  };
}

module.exports = { createTeacherComplete };
