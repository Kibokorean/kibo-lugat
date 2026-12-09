KIBO KOREAN 1 — YAKUNIY IMTIHON MODULI

Paket ichida:
- index.html: Kurslar bo'limidagi imtihon interfeysi, 60 savolni ko'rsatish, vaqt va javoblarni saqlash.
- index.js: Firebase callable Functions. Savol javob kaliti faqat serverda.
- firestore.rules: sessiya va natija hujjatlarini mijozdan to'g'ridan-to'g'ri o'qish/yozishni bloklaydi.
- package.json, package-lock.json, firebase.json va mavjud Yonsei 3 answer key: Functions deploy uchun kerakli loyiha fayllari.

IMTIHON TARTIBI
- 60 savol: 40 grammatika + 20 lug'at.
- 60 daqiqa; vaqt tugaganda imtihon avtomatik yakunlanadi.
- 100 ball; o'tish bali 70.
- Savollar aralashtiriladi.
- Javoblar har tanlanganda serverga saqlanadi; sessiya davom ettirilsa, oldingi javoblar qayta yuklanadi.
- To'g'ri javoblar brauzerga yuborilmaydi; server tekshiradi.
- Faqat o'qituvchi kiboCourseAccess/{uid} hujjatida kiboKorean1FinalExam: true qilib ruxsat bergan o'quvchi boshlay oladi.
- O'qituvchi teacherProfiles/{uid}.active === true bo'lishi kerak; natijalar callable orqali ko'rsatiladi.

DEPLOY QILISHDAN OLDIN
1. Ushbu fayllarni loyihaning mos ildiziga joylashtiring (mavjud index.html, index.js, firestore.rules fayllarining zaxira nusxasini oling).
2. npm install.
3. node --check index.js bilan sintaksisni tekshiring.
4. Firebase loyihasida: firebase deploy --only functions,firestore:rules
5. index.html ni hostingga deploy qiling.
6. Avval test o'quvchi hisobida ruxsat berib, imtihonni boshlash, javobni yangilab ko'rish, vaqt tugashi va natija saqlanishini sinang.

ESLATMA
Bu paket kod o'zgarishlarini o'z ichiga oladi; Firebase loyihasiga deploy qilinmagan. Deploydan oldin staging/test hisobida tekshiring. Savollar KIBO Korean 1 PDF OCR matnida ko'rilgan grammatika va lug'at shakllariga tayangan; OCR xatolari bo'lishi mumkin, shuning uchun o'qituvchi yakuniy tahrir qilishi tavsiya etiladi.
