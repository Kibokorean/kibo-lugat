KIBO KOREAN 1 — YAKUNIY IMTIHON MODULI

BU PAKET NIMA?
- index.html: KIBO saytidagi Kurslar bo'limiga qo'shilgan imtihon interfeysi.
- index.js: Firebase callable Functions; savol javob kaliti faqat serverda qoladi.
- firestore.rules: imtihon sessiyasi va natijalariga mijoz tomondan bevosita o'qish/yozishni bloklaydi.
- package.json / package-lock.json / firebase.json: mavjud Firebase Functions muhiti uchun loyiha fayllari.
- yonsei3-answer-key.json: mavjud Yonsei 3 funksiyalari uchun loyiha fayli; o'chirmang.
- QUESTION_SOURCE_AUDIT.txt: savollar uchun PDF'dan tekshirilgan manba sahifalari.

IMTIHON TALABLARI
- 80 savol: 40 grammatika + 20 lug'at.
- 60 daqiqa; muddat tugaganda avtomatik yakunlanadi.
- 100 ball; o'tish bali 70.
- Savollar aralashtiriladi.
- Har bir javob serverga saqlanadi; qayta kirganda tugallanmagan sessiya davom ettiriladi.
- To'g'ri javoblar brauzerga yuborilmaydi; baholash serverda bajariladi.
- O'quvchiga kiboCourseAccess/{uid} hujjatida kiboKorean1FinalExam: true ruxsati beriladi.
- O'qituvchi teacherProfiles/{uid}.active === true bo'lishi kerak; natijalar callable funksiya orqali olinadi.

DEPLOY QILISHDAN OLDIN
1. Amaldagi saytingiz va Firebase fayllarining zaxira nusxasini oling.
2. Paketdagi index.html, index.js, firestore.rules fayllarini KIBO loyihangizdagi mos fayllar bilan solishtiring. Bu paket butun fayllarni o'z ichiga oladi; keyinroq o'zgartirilgan production kodlaringiz bo'lsa, ko'r-ko'rona ustidan yozmang — o'zgarishlarni birlashtiring.
3. Functions papkasida (yoki package.json joylashgan katalogda) npm install bajaring.
4. node --check index.js bilan sintaksisni tekshiring.
5. To'g'ri loyiha ekanini tekshirib, quyidagilarni alohida deploy qiling:
   firebase deploy --project kibo-lug-at --only functions
   firebase deploy --project kibo-lug-at --only firestore:rules
   firebase deploy --project kibo-lug-at --only hosting
6. Deploydan keyin avval o'qituvchi va test o'quvchi akkauntida tekshiring: ruxsat berish/olib tashlash, imtihonni boshlash, sahifani yangilab javoblarning tiklanishi, muddat tugashi va natijani o'qituvchi ko'rishi.

MUHIM
- Paket `kibo-lug-at` Firebase loyihasiga deploy qilinmagan. Deployni foydalanuvchi o'zi bajaradi.
- Savollar bankida 80 savol bor. QUESTION_SOURCE_AUDIT.txt faqat manbada bevosita tekshirilgan sahifa va mavzularni ko'rsatadi; barcha 20 dars bo'yicha to'liq pedagogik audit deb qabul qilmang.
- OCR matnida xatolar bo'lishi mumkin. Yakuniy deploydan oldin savollarni kitob PDF'i bilan ko'zdan kechirish tavsiya qilinadi.
