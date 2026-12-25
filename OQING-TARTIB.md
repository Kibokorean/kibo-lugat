# Yonsei 3 va 4: qat'iy tartib

`kibo-tartib.zip` oldingi `kibo-mavzu.zip` va `kibo-belgi.zip` ning o'rniga. Ulardagi hamma narsa shu yerda ham bor.

## Chiqarish (avval server, keyin darhol sayt)
1. `kibo-lugat` papkasidan nusxa oling, zipdagi hamma narsani ustiga ko'chiring.
2. `npx firebase-tools deploy --only functions --project kibo-lug-at` (o'chirishni so'rasa `N`).
3. Buyruq xatosiz tugagach, papkani darhol Vercel'ga chiqaring. Server yangilanib, sayt eski turgan paytda diktantsiz test topshirgan o'quvchida mavzu yakunlanmaydi.

O'zgargan fayllar (`kibo-belgi.zip` ga nisbatan): `index.html`, `functions/index.js`, `functions/yonsei4.js`, `functions/diktant.js`. Qoidalar va indekslar o'zgarmagan.

`kibo-quiz.zip` yoki undan keyingi ziplarni hali chiqarmagan bo'lsangiz, shu zip bilan `OQING-QUIZ.md` dagi tartibni bajaring: u yerdagi buyruq qoidalar va indekslarni ham chiqaradi.

## Yangi tartib
1. Matnni o'qish
2. Diktant: hamma qismi yozilmaguncha so'z yodlash ochilmaydi
3. So'z yodlash
4. Yozma test
5. Keyingi mavzu ochiladi

- Mavzular ro'yxati tepasida "Keyingi qadam" tugmasi bor, u o'quvchini to'xtagan joyiga olib boradi. Dars ichida "Hozir" va "Keyin" yoziladi.
- Oldin tugatilgan mavzular tugagan va ochiq qoladi.
- O'qituvchi bajarilgan deb belgilagan diktant qayta so'ralmaydi.
- Diktantsiz yodlash yoki testga yetgan o'quvchi avval diktantni yozadi, keyin to'xtagan joyidan davom etadi.
- Chala diktant hisobda saqlanadi va boshqa qurilmada davom etadi.
- O'qituvchi panelida "To'xtagan joyi: diktant" ham ko'rinadi.

Tartibni qaytarish kerak bo'lsa, `functions/diktant.js` dagi `DICTATION_PRACTICE_REQUIRED` ning o'zi yetarli emas, sayt ham o'zgaradi.

## Tekshiruvda topilib, tuzatilgan boshqa xatolar
- 2A lug'ati: bo'lim ochilganda so'z kartochkasi chiqmasdi.
- Takrorlash: Yonsei va KIBO Korean so'zlari to'g'ri javobdan keyin ham ro'yxatda qolardi, ba'zilari ikki marta chiqardi.
- Takrorlash taqvimi: "2026 M12" o'rniga "dekabr 2026".
- KIBO Korean yakuniy imtihoni: ikki to'g'ri javobli 2 ta savol va bir marta takrorlangan savol tuzatildi.
- KIBO Korean 1 va 2: bir xil tarjimali so'zlarning har biri to'g'ri javob. Bir mavzuning xato so'zlari boshqasiga aralashmaydi.
- Testdan o'tib, natijasi saqlanmay qolgan mavzu o'zi yakunlanadi.
