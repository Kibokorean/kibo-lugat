# Mavzu va diktantlarni bajarilgan qilish

`kibo-belgi.zip` oldingi `kibo-ochish.zip` va `kibo-ismlar.zip` ning o'rniga. Ulardagi hamma narsa shu yerda ham bor.

## O'zgargan fayllar (`kibo-ismlar.zip` ga nisbatan)
`index.html`, `functions/index.js`, `functions/yonsei4.js`, `functions/diktant.js` va yangi `functions/teacher-complete.js`. Qoidalar va indekslar o'zgarmagan.

## Chiqarish
`kibo-quiz.zip` yoki undan keyingi zipni chiqarib bo'lgan bo'lsangiz:
1. `kibo-lugat` papkasidan nusxa oling, zipdagi hamma narsani ustiga ko'chiring.
2. `npx firebase-tools deploy --only functions --project kibo-lug-at` (o'chirishni so'rasa `N`). Ro'yxatda `completeStudentTopics` va `completeStudentDictations` chiqishi kerak.
3. Buyruq xatosiz tugagach, papkani Vercel'ga chiqaring.

Ularni hali chiqarmagan bo'lsangiz, shu zip bilan `OQING-QUIZ.md` dagi tartibni bajaring: u yerdagi buyruq qoidalar va indekslarni ham chiqaradi.

## Ishlatish
1. O'qituvchi kabineti > O'quvchilar: kursni tanlang, qidiruvga o'quvchining emailini yozing va o'quvchini bosing.
2. "Bajarilgan qilish" ni bosing. Yonsei 3 va 4 da "Mavzular", "Diktantlar" yoki "Ikkalasi" ni tanlang.
3. Qaysi mavzugacha ekanini yoki "Butun kurs" ni tanlab, "Bajarilgan qilish" ni bosing.

Diktant bo'limida ham o'quvchini bosib, "Diktantlarini bajarilgan qilish" orqali shu joyga o'tish mumkin.

## Bilib qo'ying
- Ortga qaytarib bo'lmaydi.
- O'quvchi ro'yxatda chiqishi uchun unga o'sha kursga ruxsat berilgan bo'lishi kerak.
- Diktantni belgilash mavzuni ochmaydi. Mavzu ham ochilsin desangiz, "Ikkalasi" ni tanlang.
- Belgilangan diktantga foiz yozilmaydi va u o'rtacha foizga qo'shilmaydi. O'quvchi uni keyin o'zi yozsa, haqiqiy natijasi chiqadi.
- Yonsei 3, 4 va TOPIK II so'zlarida bajarilgan mavzularning so'zlari o'quvchining Takrorlash bo'limiga tushadi va reytingdagi so'zlar soniga qo'shiladi, xuddi o'zi tugatgandek.
- KIBO Korean 1 va 2 da so'zlar Takrorlashga tushmaydi, bajarilgan mavzuni qayta yodlab ham bo'lmaydi.
- TOPIK 3-4급 testlari hammaga ochiq, shuning uchun u yerda bu tugma yo'q. Yakuniy imtihonga ham ta'sir qilmaydi.
