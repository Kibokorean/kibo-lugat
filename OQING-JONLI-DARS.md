# Jonli dars (Zoom): ulash tartibi

Zoom kalitlarini hech kimga yubormang va chatga ham yozmang. Ular faqat saytdagi o'qituvchi bo'limiga kiritiladi.

## 1. Saytni yangilash (avval server, keyin sayt)
1. `kibo-lugat` papkangizdan nusxa oling.
2. Zipdagi hamma narsani shu papka ustiga ko'chiring. Yangi fayllar: `dars.html` va `functions/jonli-dars.js`.
3. Papkada shu buyruqni bering (biror funksiyani o'chirishni so'rasa, `N`):

   `npx firebase-tools deploy --only functions,firestore --project kibo-lug-at`

4. `Deploy complete!` chiqqach, papkani odatdagidek Vercel'ga chiqaring.

## 2. Zoom'da doimiy dars yaratish
1. zoom.us saytida Meetings, Schedule a Meeting ni oching.
2. "Recurring meeting" ni belgilab, "No Fixed Time" ni tanlang. Shunda dars raqami har safar bir xil bo'ladi.
3. Passcode yoqilgan bo'lsin. "Waiting Room" va "Require authentication to join" ni o'chiring, aks holda o'quvchi darrov kira olmaydi.
4. Meeting ID va Passcode ni yozib oling.

## 3. Zoom'da ilova yaratish (bir marta)
Darsni o'tadigan Zoom hisobingiz bilan kiring. Ilova ham, dars ham bitta hisobda bo'lishi shart.
1. marketplace.zoom.us da Develop, Build App, General App ni tanlang.
2. Basic Information sahifasidan Client ID va Client Secret ni oling. OAuth Redirect URL so'ralsa, `https://www.kibo.uz/` deb yozing.
3. Features, Embed bo'limida "Meeting SDK" ni yoqing.
4. Saytda O'qituvchi, Jonli dars, Zoom sozlamalari ga dars raqami, parol, Client ID, Client Secret va ilovaning Secret Token ini kiriting. Saqlang.
5. Zoom ilovasining Features, Access bo'limida Event Subscription qo'shing. Manzilga saytdagi Zoom sozlamalarida ko'rinib turgan URL ni yozing. "Validate" ni bosing, birinchi marta o'tmasa, yana bir marta bosing.
6. Hodisalardan "Start Meeting" va "End Meeting" ni tanlab, saqlang.
7. Local Test sahifasida "Add App Now", keyin "Allow" ni bosing.

5 va 6-qadamlar dars tugmasi o'zi paydo bo'lishi uchun kerak. Ularsiz ham ishlaydi: "Zoom'ni ochib, darsni boshlash" tugmasini bosasiz.

Zoom menyulari nomi vaqt o'tishi bilan o'zgarishi mumkin. Adashsangiz, oynaning rasmini yuboring, lekin Client Secret va Secret Token ko'rinmasin.

## 4. O'quvchiga ruxsat
O'qituvchi, Ruxsatlar: emailni yozing, "Jonli dars (Zoom)" ni belgilang, "Ruxsat berish".

## 5. Birinchi sinov
1. Zoom'da darsni boshlang.
2. Telefondan bitta o'quvchi hisobi bilan kiring va "Keldim, darsga kirish" ni bosing. Mikrofonga ruxsat bering.
3. Gaplashib ko'ring, navbat bering, keyin telefonda sahifani yoping. Ro'yxatda "Yo'q" bo'lishi kerak.

## Chat va "Savolim bor"
- O'quvchi dars oynasining tepasidagi "Chat" orqali yozadi. Siz "Jonli dars" bo'limida o'qiysiz, javob yozasiz va kerak bo'lsa xabarni o'chirasiz.
- O'quvchi "Savolim bor" ni bossa, sizda ismi sariq qatorda chiqadi, birinchi bosgan birinchi turadi. "So'z berish" unga navbat beradi, "Javob berildi" savolni olib tashlaydi.
- Chat dars bilan birga saqlanadi: "Oldingi darslar" da ko'rinadi.
- Zoom'ning o'z chati saytdan kirgan o'quvchilarda o'chirilgan. Zoom ilovasidagi chatga yozsangiz, ular ko'rmaydi, saytdagi chatga yozing.

## Bilib qo'ying
- Sahifa yopilsa, o'quvchi bir necha soniyada "Yo'q" bo'ladi. Internet yoki telefon o'chib qolsa, bu taxminan 75 soniya oladi.
- Telefonda boshqa ilovaga uzoq o'tib ketgan o'quvchi ham "Yo'q" bo'lishi mumkin. Saytga qaytsa, yana "Darsda" bo'ladi.
- Zoom ilovasidan to'g'ridan-to'g'ri kirgan o'quvchi ro'yxatda "Darsda" bo'lmaydi. Hamma saytdan kirsin.
- Bepul Zoom'da bitta dars 40 daqiqada tugaydi, 100 kishigacha sig'adi. Qayta boshlansa, yangi ro'yxat ochiladi.
- Ro'yxatda jonli darsga ruxsati bor hamma o'quvchi chiqadi, guruhlarga hali bo'linmagan.
- Telegram ichida ochilgan sahifada mikrofon ishlamasligi mumkin. O'quvchi saytni Chrome yoki Safari'da ochsin.
