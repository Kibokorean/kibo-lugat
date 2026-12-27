# Mashq testlari: saytga qo'yish

Avval server, keyin sahifa.

1. Zipni oching. `functions` ichidagi 4 ta faylni (`index.js`, `guruh-reyting.js`, `mashq-test.js`, `mashq-testlari.json`) loyihangizdagi `functions` papkasiga ko'chiring, eskilarini almashtiring. Papkadagi boshqa fayllarga tegmang.
2. Loyiha papkasida terminalda yozing:

   ```
   npx firebase-tools deploy --only functions --project kibo-lug-at
   ```

   Biror funksiyani o'chirishni so'rasa, `N` deb javob bering.
3. `index.html` ni loyihadagi eskisining o'rniga qo'ying va saytni odatdagidek Vercel'ga chiqaring.

`firestore.rules` o'zgarmagan, uni chiqarish shart emas.

## Tekshirish

Yonsei 3 dagi 1-mavzuni oching. Matn tagida "Mashq testi (ixtiyoriy)" chiqadi. Testni topshirsangiz, foiz, ball va har bir javobning izohi ko'rinadi.

## Qoidalar

- Har bir mavzuda 10 savol: 5 tasi matndan, 5 tasi matndagi grammatikadan. Har bir to'g'ri javob 1 ball, 100% = 10 ball.
- Ball birinchi urinishdan olinadi, chunki topshirgach to'g'ri javoblar ko'rinadi. Qayta ishlash faqat mashq.
- Test ixtiyoriy: ishlanmasa ham keyingi mavzu ochiladi va minus ball yo'q.
- Ball guruh reytingiga qo'shiladi. Guruhda hisob boshlanish sanasi bo'lsa, undan oldin ishlangan testlar kirmaydi.

## O'zgartirish

- Savollar: `functions/mashq-testlari.json`. `q` savol, `o` javoblar, `a` to'g'ri javobning tartib raqami (0 dan boshlanadi), `e` izoh.
- Eng katta ball: `functions/mashq-test.js` dagi `MAX_POINTS`. Sahifadagi "10 ball" yozuvlarini ham o'zgartirish kerak bo'ladi.
- Har qanday o'zgarishdan keyin 2-qadamni qaytaring.
