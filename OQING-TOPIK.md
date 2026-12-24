# TOPIK 3-4급 kursi: saytga chiqarish

`kibo-topik.zip` oldingi `kibo-panel.zip` ning o'rniga. Yonsei kurslari, diktant va yangi o'qituvchi kabineti ham shu yerda.

## Bu safar o'zgargan fayllar
| Fayl | Nima uchun |
|---|---|
| `topik34/` (yangi papka) | 16 ta test va logotip |
| `index.html` | Kurs kartasi, testlar sahifasi, ruxsat katagi, o'qituvchi kabinetida natijalar |
| `firestore.rules` | O'quvchiga TOPIK ruxsatini berish. Busiz "Saqlanmadi" degan xato chiqadi |
| `functions/index.js` | Natijalarni serverda saqlash va o'qituvchiga ko'rsatish |

## Tartib (sayt eng oxirida)
1. `kibo-lugat` papkasidan va [Firestore qoidalari](https://console.firebase.google.com/project/kibo-lug-at/firestore/rules) sahifasidagi matndan nusxa oling. U yerda yangi `firestore.rules` da yo'q qoida bo'lsa, to'xtab, menga yozing.
2. Zip ichidagi hamma narsani `kibo-lugat` papkasiga ko'chiring, almashtirishga rozi bo'ling.
3. `kibo-lugat` papkasida shu buyruqni bering, biror narsani o'chirishni so'rasa `N` deng:
   `npx firebase-tools deploy --only functions,firestore --project kibo-lug-at`
4. Buyruq xatosiz tugagach, papkani `topik34` va `audio` bilan birga Vercel'ga chiqaring.
5. O'qituvchi kabineti > Ruxsatlar: o'quvchi emailini yozing, "TOPIK 3-4급" ni belgilang, "Ruxsat berish" ni bosing.
6. O'sha o'quvchi hisobi bilan bitta testni ishlang, keyin kabinetda natijasi chiqqanini ko'ring.

Oldingi zipni server bilan chiqarmagan bo'lsangiz, avval `OQING-DIKTANT.md` ni o'qing.

## Kurs qanday ishlaydi
- Hamma test ochiq, istalganidan boshlash mumkin.
- Hamma savolga javob berib "Natijani tekshirish" bosilsa, test ishlangan hisoblanadi. O'tish foizi yo'q.
- Test yarmida yopilsa, belgilangan javoblar o'sha qurilmada saqlanadi.
- O'quvchi eng yaxshi natijasini, o'qituvchi eng yaxshi va birinchi natijani hamda necha marta ishlanganini ko'radi.
- To'g'ri javoblar test fayllarining ichida turadi (siz yuborgan fayllardagidek), shuning uchun texnikani biladigan odam ularni topa oladi.
