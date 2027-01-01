# Guruhlar va guruh reytingi

## Saytga chiqarish (avval server, keyin sayt)
1. `kibo-lugat` papkangizdan nusxa oling.
2. Zipdagi hamma narsani shu papka ustiga ko'chiring: `index.html` va `functions` ichidagi 6 ta fayl.
3. `kibo-lugat` papkasida shu buyruqni bering (biror funksiyani o'chirishni so'rasa, `N`):

   `npx firebase-tools deploy --only functions --project kibo-lug-at`

4. `Deploy complete!` chiqqach, papkani odatdagidek Vercel'ga chiqaring.

**Bir marta beriladigan ruxsat.** Server o'quvchini email bo'yicha topishi uchun [Google Cloud Shell](https://shell.cloud.google.com/?project=kibo-lug-at) da shu buyruqni bering. Busiz email bilan qo'shish va guruhni saqlash ishlamaydi:

`gcloud projects add-iam-policy-binding kibo-lug-at --member="serviceAccount:277692504817-compute@developer.gserviceaccount.com" --role="roles/firebaseauth.viewer" --condition=None`

Firestore qoidalarini o'zgartirish shart emas. Mashq testlari ham shu fayllarda saqlangan.

## Guruh tuzish
O'qituvchi, Guruhlar, "Yangi guruh": nom yozing, o'quvchining emailini yozib "Qo'shish"ni bosing. Bir nechta emailni vergul yoki bo'sh joy bilan birdaniga yozsa bo'ladi. Oldin ruxsati bor o'quvchilarni pastdagi ro'yxatdan belgilash ham mumkin.

- O'quvchida oldindan kurs ruxsati bo'lishi shart emas.
- Saytda hali hisobi yo'q email "Saytga hali kirmagan" deb turadi. O'sha o'quvchi shu email bilan Google orqali kirishi bilan guruhga o'zi qo'shiladi va guruhga ochilgan kurslar unga ham ochiladi.
- Guruhdagi o'quvchi reytingda kursi yopilgan bo'lsa ham turadi. Reytingdan chiqarish uchun uni guruhdan chiqaring.

## Butun guruhga kurs yoki jonli darsni ochish va yopish
Guruhni bosing, "Kurslar va jonli darslar"ni oching va kerakli qatorda "Guruhga ochish" yoki "Guruhga yopish"ni bosing. O'quvchi kursni sahifani yangilaganda ko'radi.

| Holat | Nima bo'ladi |
|---|---|
| Guruhga keyin yangi o'quvchi qo'shilsa | Guruhga ochiq kurslar unga ham ochiladi |
| Guruhga yopilsa | Faqat guruh ochib bergan ruxsat yopiladi |
| O'quvchiga shu kursni alohida ham bergan bo'lsangiz | Unda ochiq qoladi. "Ularda ham yopish" tugmasi uni ham yopadi |
| Shu kurs o'quvchining boshqa guruhiga ham ochiq bo'lsa | Oxirgi guruhga yopilguncha ochiq qoladi |
| O'quvchi guruhdan chiqarilsa yoki guruh o'chirilsa | Guruh ochib bergan kurslar yopiladi, natijalari saqlanadi |

O'quvchi reytingni Statistika bo'limidagi "Guruh reytingi" yorlig'ida ko'radi. Guruhga qo'shilmagan o'quvchida bu yorliq yo'q. Bitta o'quvchini bir nechta guruhga qo'shsa ham bo'ladi.

## Yashil, sariq, qizil
O'qituvchi panelida guruhni ochsangiz, har bir o'quvchining yonida rangi va sababi turadi. Tepadagi tugmalar bilan faqat bitta rangdagilarni ko'rasiz. O'quvchilar ranglarni ko'rmaydi.

| Rang | Qachon qo'yiladi (bittasi yetarli) |
|---|---|
| Qizil | Oxirgi 2 ta jonli darsda ketma-ket 30 daqiqadan ko'p qatnashmagan; 7 kundan beri saytda hech narsa qilmagan; oxirgi 3 ta mashq testining o'rtachasi oldingi 3 tanikidan 15% va undan ko'p tushgan |
| Sariq | Oxirgi jonli darsni qoldirgan; 2 va undan ko'p mavzuni takrorlash kuni o'tib ketgan; 7 kundan beri Yonsei 3, 4, 5 da yangi dars tugatmagan; oxirgi 3 ta mashq testining o'rtachasi 70% dan past |
| Yashil | Yuqoridagilarning hech biri yo'q |

- Jonli dars davomati faqat jonli darsga ruxsati bor o'quvchida va guruhga qo'shilganidan keyingi darslar bo'yicha qaraladi. Guruhdan hech kim qatnashmagan dars hisobga kirmaydi.
- Raqamlarni o'zgartirish: `functions/guruh-reyting.js` boshidagi `STATUS`.

## Ballar
| Nima uchun | Ball |
|---|---|
| Yonsei 3 va 4 da to'liq tugatilgan har bir dars | +30 |
| Shu darsni guruhda birinchi tugatgan | yana +30, keyingisi +29, ... 30-o'quvchi +1 |
| Mavzuni takrorlash kunida to'liq takrorlash | +10 |
| Kechikib takrorlash | +5 |
| Kuni o'tib ketgan, hali takrorlanmagan mavzu | -10 |
| Jonli darsda 30 daqiqadan ko'p qatnashish, har bir dars uchun | +10 |

- Takrorlash bali Yonsei 3, 4 va "TOPIK II so'zlari" mavzulari uchun.
- Yonsei 5 uchun hech qanday ball berilmaydi ham, ayrilmaydi ham (dars, takrorlash, mashq testi).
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
