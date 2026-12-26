# KIBO: imtihongacha sanoq

Faqat `index.html` o'zgardi. U hozir www.kibo.uz da turgan qishki versiya ustiga qurilgan. Firebase'ga hech narsa kerak emas.

## Saytga chiqarish
1. `kibo-lugat` papkangizdagi `index.html` dan nusxa olib qo'ying.
2. Zipdagi `index.html` ni o'sha papkaga, eskisining ustiga ko'chiring.
3. Papkani odatdagidek Vercel'ga chiqaring.
4. www.kibo.uz ni ochib, Ctrl+F5 bosing.

## Sana yoki soatni o'zgartirish
`index.html` ichidan `var IMTIHONLAR` ni qidiring.
- Hamma imtihon uchun soat: `var VAQT='09:00'` (Toshkent vaqti).
- Bitta imtihon uchun: qatoriga `vaqt` qo'shing, masalan `{tur:'PBT',raqam:111,kun:'2027-04-11',vaqt:'13:00'}`.
- Yangi imtihon: ro'yxatga xuddi shunday qator qo'shing.
