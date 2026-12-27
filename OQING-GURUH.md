# Guruhlar va guruh reytingi

## Saytga chiqarish (avval server, keyin sayt)
1. `kibo-lugat` papkangizdan nusxa oling.
2. Zipdagi hamma narsani shu papka ustiga ko'chiring: `index.html`, `functions/index.js` va yangi `functions/guruh-reyting.js`.
3. `kibo-lugat` papkasida shu buyruqni bering (biror funksiyani o'chirishni so'rasa, `N`):

   `npx firebase-tools deploy --only functions --project kibo-lug-at`

4. `Deploy complete!` chiqqach, papkani odatdagidek Vercel'ga chiqaring.

Firestore qoidalarini o'zgartirish shart emas.

## Guruh tuzish
O'qituvchi, Guruhlar, "Yangi guruh": nom yozing, o'quvchilarni belgilang, "Guruhni yaratish"ni bosing. Ro'yxatda faqat kamida bitta ruxsati bor o'quvchilar chiqadi. Guruhni keyin tahrirlash yoki o'chirish mumkin, o'quvchilarning darslari va ruxsatlari o'zgarmaydi.

O'quvchi reytingni Statistika bo'limidagi "Guruh bo'yicha" yorlig'ida ko'radi. Guruhga qo'shilmagan o'quvchida bu yorliq yo'q. Bitta o'quvchini bir nechta guruhga qo'shsa ham bo'ladi.

## Ballar
| Nima uchun | Ball |
|---|---|
| Yonsei 3, 4, 5 da to'liq tugatilgan har bir dars | +30 |
| Shu darsni guruhda birinchi tugatgan | yana +30, keyingisi +29, ... 30-o'quvchi +1 |
| Mavzuni takrorlash kunida to'liq takrorlash | +10 |
| Kechikib takrorlash | +5 |
| Kuni o'tib ketgan, hali takrorlanmagan mavzu | -10 |
| Jonli darsda 30 daqiqadan ko'p qatnashish, har bir dars uchun | +10 |

- Takrorlash bali Yonsei 3, 4, 5 va "TOPIK II so'zlari" mavzulari uchun.
- -10 har kuni emas, mavzu uchun bir marta. O'quvchi mavzuni takrorlasa, -10 yo'qoladi va o'rniga +5 bo'ladi.
- Mavzuning hamma so'zi takrorlanganda ball beriladi. Bitta so'zi kechiksa ham, mavzu kechikkan hisoblanadi.
- Guruhga qo'shilgan o'quvchida eskidan qolib ketgan mavzular bo'lsa, minus bir kundan keyin qo'yiladi.
- Oldin tugatilgan darslar ham hisobga kiradi. Hamma noldan boshlasin desangiz, guruhda "Ball qaysi kundan hisoblansin?" sanasini tanlang.
- Takrorlashlar yangi sayt chiqqandan keyin yig'iladi: oldingi takrorlashlar vaqtida bo'lganmi yoki kechmi, saqlanmagan.
- Jonli dars vaqti saytdan kirgan o'quvchida hisoblanadi, Zoom ilovasidan to'g'ridan-to'g'ri kirganda emas. Chiqib qayta kirsa, vaqtlari qo'shiladi.
- Zoom uzilib, 15 daqiqa ichida qayta ochilgan dars bitta dars hisoblanadi. Oldin o'tilgan jonli darslar ham hisobga kiradi.
- Siz "Bajarilgan qilish" bilan ochib bergan darslarga ball berilmaydi, lekin ularning so'zlari takrorlashga tushadi.
- Internetsiz takrorlaganning bali internetga ulangach qo'shiladi.

Ballarni o'zgartirish: `functions/guruh-reyting.js` boshidagi `POINTS`.
