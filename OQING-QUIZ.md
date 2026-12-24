# TOPIK 읽기 so‘zlari kursi: saytga chiqarish

`kibo-quiz.zip` oldingi `kibo-topik.zip` ning o‘rniga. Oldingi hamma kurslar shu yerda ham bor.

## Bu safar o‘zgargan fayllar
| Fayl | Nima uchun |
|---|---|
| `index.html` | Yangi kurs, ruxsat katagi, o‘qituvchi kabineti |
| `firestore.rules` | O‘quvchiga shu kursga ruxsat berish. Busiz "Saqlanmadi" degan xato chiqadi |
| `functions/index.js` | Natijani serverda saqlash va o‘qituvchiga ko‘rsatish |

## Tartib (sayt eng oxirida)
1. `kibo-lugat` papkasidan va [Firestore qoidalari](https://console.firebase.google.com/project/kibo-lug-at/firestore/rules) sahifasidagi matndan nusxa oling. U yerda yangi `firestore.rules` da yo‘q qoida bo‘lsa, to‘xtab, menga yozing.
2. Zip ichidagi hamma narsani `kibo-lugat` papkasiga ko‘chiring, almashtirishga rozi bo‘ling.
3. `kibo-lugat` papkasida shu buyruqni bering, biror narsani o‘chirishni so‘rasa `N` deng:
   `npx firebase-tools deploy --only functions,firestore --project kibo-lug-at`
4. Buyruq xatosiz tugagach, papkani `topik34` va `audio` bilan birga Vercel’ga chiqaring.
5. O‘qituvchi kabineti > Ruxsatlar: o‘quvchi emailini yozing, "TOPIK 읽기 so‘zlari" ni belgilang, "Ruxsat berish" ni bosing.
6. O‘sha o‘quvchi hisobi bilan kursni ochib ko‘ring.

Diktant yangilanishini server bilan hali chiqarmagan bo‘lsangiz, avval `OQING-DIKTANT.md` ni o‘qing.
