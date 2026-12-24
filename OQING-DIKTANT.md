# Eshitib yozish mashqi: saytga chiqarish

Bu zip oldingi `yonsei-3-4.zip` ning o'rniga. Unda oldingi hamma o'zgarish ham bor. Eski zipdagi `index.html` ni keyin yuklamang. `kibo-diktant.zip` ni 24-dekabrda oldinroq yuklab olgan bo'lsangiz, uni ham shu yangisi bilan almashtiring.

Yonsei 3 va 4 dars matnlarida PDF dan buzilib o'tgan 48 ta joy ham tuzatildi. Hammasi eski va yangi ko'rinishi bilan `MATN-TUZATISHLAR.md` da. Siz tekshirib bergan joylar ham o'sha yerda.

1. Kompyuteringizdagi `kibo-lugat` papkasidan zaxira nusxa oling.
2. Zip ichidagi hamma narsani `kibo-lugat` papkasiga ko'chiring, almashtirishga rozi bo'ling. Yangi `audio` papkasi `index.html` bilan yonma-yon tursin.
3. Oldingi yangilanishni serverga hali chiqarmagan bo'lsangiz, avval shuni bajaring (o'chirishni so'rasa `N`):
   `npx firebase-tools deploy --only functions --project kibo-lug-at`
   `firestore.rules` va `storage.rules` ni ham chiqarmagan bo'lsangiz, `OQING-UZ.md` dagi tartib bo'yicha chiqaring. Diktant mashqining o'zi uchun server kerak emas.
4. Papkani odatdagidek Vercel'ga chiqaring. `audio` papkasi ham birga chiqishi shart.
5. Saytda Yonsei 3 ni ochib, "Eshitib yozish mashqi" ni bosing va bir-ikki qismni eshitib ko'ring.

Audio faylni keyin almashtirsangiz, gaplarning vaqtlari ham o'zgaradi. Yangi faylni menga bering, vaqtlarini qayta belgilayman.
