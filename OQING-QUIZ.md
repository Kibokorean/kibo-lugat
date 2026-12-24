# TOPIK II so‘zlari kursi: saytga chiqarish

`kibo-quiz.zip` oldingi `kibo-topik.zip` ning o‘rniga. Oldingi hamma kurslar shu yerda ham bor.

## Bu safar o‘zgargan fayllar
| Fayl | Nima uchun |
|---|---|
| `index.html` | Yangi kurs, ruxsat katagi, o‘qituvchi kabineti, takrorlash natijasini bulutda ixcham saqlash, to‘liq yodlangan so‘z takrorlashga qaytib kelmasligi |
| `firestore.rules` | O‘quvchiga shu kursga ruxsat berish. Busiz "Saqlanmadi" degan xato chiqadi. Juda ko‘p so‘z yodlagan o‘quvchining natijasi ham shu qoida bilan saqlanadi |
| `functions/index.js` | Natijani serverda saqlash va o‘qituvchiga ko‘rsatish |
| `functions/review-store.js` (yangi fayl) | O‘qituvchi kabinetidagi "yodlangan so‘zlar" sonini yangi saqlash usulidan o‘qish |
| `firestore.indexes.json` | So‘zlar ko‘payganda o‘quvchi progressi bulutga saqlanishda to‘xtab qolmasligi uchun |

## Tartib (sayt eng oxirida)
1. `kibo-lugat` papkasidan va [Firestore qoidalari](https://console.firebase.google.com/project/kibo-lug-at/firestore/rules) sahifasidagi matndan nusxa oling. U yerda yangi `firestore.rules` da yo‘q qoida bo‘lsa, to‘xtab, menga yozing.
2. Zip ichidagi hamma narsani `kibo-lugat` papkasiga ko‘chiring, almashtirishga rozi bo‘ling.
3. `kibo-lugat` papkasida shu buyruqni bering, biror narsani o‘chirishni so‘rasa `N` deng:
   `npx firebase-tools deploy --only functions,firestore --project kibo-lug-at`
4. Buyruq xatosiz tugagach (oldin emas, aks holda o‘qituvchi kabinetida so‘zlar soni 0 ko‘rinadi), papkani `topik34` va `audio` bilan birga Vercel’ga chiqaring.
5. O‘qituvchi kabineti > Ruxsatlar: o‘quvchi emailini yozing, "TOPIK II so‘zlari" ni belgilang, "Ruxsat berish" ni bosing.
6. O‘sha o‘quvchi hisobi bilan kursni ochib ko‘ring.

Diktant yangilanishini server bilan hali chiqarmagan bo‘lsangiz, avval `OQING-DIKTANT.md` ni o‘qing.

## O‘quvchilarning eski natijalari
O‘quvchi yangi saytni birinchi marta ochganda eski natijasi o‘zi yangi usulga o‘tadi, hech narsa qilish shart emas. Shundan keyin eski `index.html` ga qaytarmang: u yangi usuldagi yozuvni o‘qiy olmaydi. Xato chiqsa, menga yozing.
