# Yonsei 3 tuzatishi va Yonsei 4: saytga chiqarish

Avval `OQING-DIKTANT.md` ni o'qing: oxirgi yangilanish o'sha yerda. Bu fayl faqat Yonsei 4 ning birinchi yangilanishini (qoidalar va indekslar) hali chiqarmagan bo'lsangiz kerak.

## Fayllar
Bu yerda faqat o'zgargan yoki yangi fayllar bor. Avval kompyuteringizdagi `kibo-lugat` papkasidan zaxira nusxa oling. Keyin zip ichidagi hamma narsani `kibo-lugat` papkasiga ko'chiring va "almashtirish" ga rozi bo'ling. `functions` papkasi ustiga qo'shiladi, undagi boshqa fayllarni o'chirmang.

| Fayl | Nima o'zgardi |
|---|---|
| `index.html` | Yonsei 4 bo'limi, Yonsei 3 ning 13 ta yangi so'zi, o'qituvchi kabinetida Yonsei 4 ruxsati, statistikasi, eshitib yozish mashqi va uning natijalari |
| `functions/index.js` | Test javobida bo'sh joy farqi xato hisoblanmaydi, bir mavzuda tarjimasi bir xil so'zlarning har biri qabul qilinadi, Yonsei 4 statistikasi |
| `functions/yonsei3-answer-key.json` | Yonsei 3 ga 13 ta so'z qo'shildi, qo'shilib ketgan 6 ta tarjima to'g'rilandi |
| `functions/diktant.js` | Yangi: mavzuni rasmsiz yakunlash va mashq natijalarini saqlash |
| `functions/yonsei4.js`, `functions/yonsei4-answer-key.json` | Yangi: Yonsei 4 ning server qismi va javoblari |
| `firestore.rules`, `firestore.indexes.json` | Yonsei 4 ruxsati va indekslari qo'shildi |
| `storage.rules` | Yonsei 3 va 4 diktant rasmlarini yuklash qoidasi |

## Tartib (index.html eng oxirida)
1. **Tekshirish.** Firebase Console'da Firestore > Rules va Storage > Rules matnini oching. U yerda bu fayllarda yo'q qoida bo'lsa, almashtirmang, avval solishtiring. Eski matnni saqlab qo'ying.
2. **Server.** `kibo-lugat` papkasida: `cd functions`, `npm install`, `cd ..`, so'ng `firebase deploy --only functions,firestore --project kibo-lug-at`.
   Agar buyruq biror funksiyani yoki indeksni o'chirishni so'rasa, "No" deb javob bering.
3. **Storage.** `storage.rules` matnini Firebase Console > Storage > Rules ga qo'yib, Publish bosing.
4. **Indekslar.** Firestore > Indexes da yangi indekslar "Enabled" bo'lishini kuting.
5. **Sayt.** Yangi `index.html` ni odatdagidek Vercel'ga chiqaring.
6. **Ruxsat.** O'qituvchi kabinetida o'quvchining emailini yozing, "Yonsei 4" ni belgilang va ruxsat bering.
7. **Sinov.** Bitta o'quvchi hisobi bilan 1-mavzuni oxirigacha o'ting va keyingi mavzu ochilishini tekshiring.
