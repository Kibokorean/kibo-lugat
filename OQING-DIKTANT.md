# Yonsei 3 va 4: rasmsiz tartib va eshitib yozish natijalari

Bu zip oldingi `kibo-diktant.zip` va `yonsei-3-4.zip` ning o'rniga. Oldingi hamma o'zgarish shu yerda ham bor.

## Oxirgi yangilanish: 90% sharti
- "Javobni ko'rish" tugmasi yo'q. Tekshirishdan oldin javobni ko'rib bo'lmaydi, bo'sh yoki juda qisqa javob ham uni ochmaydi.
- Tekshirgandan keyin xatolar, to'g'ri matn va tarjima birga chiqadi.
- Qism 90% dan past bo'lsa, keyingisi ochilmaydi. "Qayta yozish" bosilganda matn yashirinadi va o'quvchi uni yana eshitib yozadi.
- Foizga faqat birinchi urinish kiradi. O'qituvchi har bir qiyin qismda necha marta urinilganini va o'quvchi qaysi qismda to'xtab qolganini ko'radi.

Serverni 25-dekabrda chiqargan bo'lsangiz ham, 2, 3 va 5-qadamlarni yana bir marta bajaring: `index.html` va `functions/diktant.js` o'zgargan. Boshqa fayllar o'sha-o'sha.

Serverni 90% sharti qo'shilgan zip bilan ham chiqarib bo'lgan bo'lsangiz, faqat `index.html` ni almashtirib, Vercel'ga chiqaring.

## Oldingi yangilanishda nima o'zgardi
- Diktant rasmini yuborish bosqichi yo'q. Tartib: Matn, Yodlash, Test, Yakun. Test xatosiz topshirilsa, mavzu tugaydi va keyingisi ochiladi.
- "Eshitib yozish mashqi" natijasi serverga saqlanadi. O'qituvchi bo'limida "Eshitib yozish mashqi natijalari" kartasi bor: o'quvchi, mavzu, foiz, sana va xato qilgan qismlari ko'rinadi.
- Rasm bosqichida to'xtab qolgan o'quvchi qotib qolmaydi: testdan o'tgan bo'lsa mavzusi o'zi tugaydi, o'tmagan bo'lsa yodlashdan davom etadi.
- Rasmi tekshirilmagan yoki rad etilgan mavzular ham tugagan hisoblanadi.
- Eski rasmlar o'chirilmagan. Ular "Eski diktant rasmlari" da, faqat ko'rish uchun.

## Chiqarish tartibi (avval server, keyin sayt)
1. Kompyuteringizdagi `kibo-lugat` papkasidan zaxira nusxa oling.
2. Zip ichidagi hamma narsani `kibo-lugat` papkasiga ko'chiring, almashtirishga rozi bo'ling. `functions` ichida yangi `diktant.js` fayli paydo bo'lishi kerak.
3. Serverni chiqaring (o'chirishni so'rasa `N`):
   `npx firebase-tools deploy --only functions --project kibo-lug-at`
4. Buyruq xatosiz tugaganini va ro'yxatda `completeYonseiTopic` bilan `saveDictationPractice` borligini ko'ring ("create" yoki "update" deb yozilishi mumkin). Xato chiqsa, 5-qadamga o'tmang.
5. Papkani `audio` bilan birga odatdagidek Vercel'ga chiqaring.
6. O'quvchi hisobi bilan bitta mavzuda 2-3 qismni yozib, mashqni yoping. Keyin o'qituvchi bo'limida natija chiqqanini ko'ring.

Teskari tartibda chiqarsangiz, o'quvchilar testdan keyin mavzuni yakunlay olmaydi.

`firestore.rules`, `firestore.indexes.json` va `storage.rules` bu safar o'zgarmagan. Ularni oldin chiqarmagan bo'lsangiz, `OQING-UZ.md` dagi tartib bo'yicha 5-qadamdan oldin chiqaring.

## Mashqni majburiy qilish
Hozir mashq ixtiyoriy. Majburiy qilish uchun `functions/diktant.js` da `DICTATION_PRACTICE_REQUIRED = false` ni `true` qiling va 3-qadamni qayta bajaring. Shunda mavzu faqat mashq oxirigacha qilingandan keyin tugaydi. Oldin tugagan mavzular tugaganicha qoladi.

## Eslatma
- Mashqni bu yangilanishdan oldin qilgan o'quvchining natijasi o'sha qurilmada saytga qayta kirganda yuboriladi. "Birinchi yozishda" foizi ularda bo'lmaydi.
- Dars matnlarida tuzatilgan 48 ta joy `MATN-TUZATISHLAR.md` da.
- Audio faylni keyin almashtirsangiz, gaplarning vaqtlari ham o'zgaradi. Yangi faylni menga bering, vaqtlarini qayta belgilayman.
