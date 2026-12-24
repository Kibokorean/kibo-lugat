"use strict";

// O'qituvchiga ko'rinadigan ism-familiya. Tartib:
// 1) profil nomida kamida ikki so'z bo'lsa, o'sha; 2) Google hisobidagi ism; 3) bir so'zli profil nomi.
// Ism o'rniga yozilgan email hisobga olinmaydi.
const clean = (v) => { const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120); return s.includes("@") ? "" : s; };
function studentName(profile, authUser) {
  const own = clean(profile?.profileName);
  const google = clean(authUser?.displayName) || clean(profile?.accountDisplayName);
  return own.includes(" ") ? own : google || own;
}

// Bir nechta o'quvchining ismi: Map(uid -> ism). Ismi yo'q o'quvchi Map ga kirmaydi.
async function readStudentNames(db, uids) {
  const ids = [...new Set(uids.map((v) => String(v || "")).filter(Boolean))], names = new Map();
  if (!ids.length) return names;
  const profiles = new Map(), accounts = new Map();
  const snaps = await db.getAll(...ids.map((id) => db.collection("users").doc(id)), { fieldMask: ["profileName", "accountDisplayName"] });
  snaps.forEach((s) => { if (s.exists) profiles.set(s.id, s.data()); });
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const res = await require("firebase-admin/auth").getAuth().getUsers(ids.slice(i, i + 100).map((uid) => ({ uid })));
      res.users.forEach((u) => accounts.set(u.uid, u));
    } catch (e) { console.warn("Google ismlari o'qilmadi", e?.code || e?.message); }
  }
  ids.forEach((id) => { const n = studentName(profiles.get(id), accounts.get(id)); if (n) names.set(id, n); });
  return names;
}
module.exports = { studentName, readStudentNames };
