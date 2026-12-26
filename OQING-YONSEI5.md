# Yonsei 5: saytga chiqarish

Tartib muhim: avval server, keyin sayt. Server chiqmasa, o'quvchi darsni ocholmaydi va ruxsat ham saqlanmaydi.

1. `kibo-lugat` papkangizdan nusxa olib qo'ying.
2. Zipdagi hamma narsani shu papka ustiga ko'chiring. `audio/yonsei5` papkasi yangi, ichida 31 ta mp3 bor.
3. Papkada shu buyruqni bering (eski funksiyani o'chirishni so'rasa, `N` deb javob bering):

   `npx firebase-tools deploy --only functions,firestore --project kibo-lug-at`

4. Buyruq xatosiz tugagach, papkani odatdagidek Vercel'ga chiqaring.
5. O'qituvchi bo'limi, Ruxsatlar: o'quvchi emailini yozing, "Yonsei 5" ni belgilang va saqlang.
6. Shu o'quvchi hisobi bilan 1-darsni ochib, diktantning birinchi qismini eshitib ko'ring.

Agar "Mavzuni/Darsni hozir ochib bo'lmadi" yoki ruxsat xatosi chiqsa, 3-qadam tugamagan bo'ladi.

## Nima o'zgargan
- `index.html`: Yonsei 5 kursi, o'qituvchi panelida Yonsei 5.
- `functions/`: yangi `yonsei5.js` va `yonsei5-answer-key.json`; `index.js`, `diktant.js`, `teacher-complete.js` Yonsei 5 ni taniydi.
- `firestore.rules`, `firestore.indexes.json`: Yonsei 5 ruxsati va yozuvlari.

Yonsei 3 va 4 darslari, natijalari va ruxsatlari o'zgarmagan.

## Yonsei 5: darslar ro‘yxati

| Dars | Mavzu | Matn | So‘z | Diktant |
|---|---|---|---|---|
| 1 | 1 | 사전을 찾아가며 읽는 즐거움 (1/2) | 50 | 100 |
| 2 | 1 | 사전을 찾아가며 읽는 즐거움 (2/2) | 50 | 22 |
| 3 | 1 | 정독의 시간 | 46 | – |
| 4 | 2 | 머피의 법칙 (1/2) | 50 | 100 |
| 5 | 2 | 머피의 법칙 (2/2) | 50 | 94 |
| 6 | 2 | 누구든 천재처럼 될 수 있다 (1/3) | 50 | – |
| 7 | 2 | 누구든 천재처럼 될 수 있다 (2/3) | 50 | – |
| 8 | 2 | 누구든 천재처럼 될 수 있다 (3/3) | 18 | – |
| 9 | 3 | 지름신의 시대 (1/2) | 50 | 100 |
| 10 | 3 | 지름신의 시대 (2/2) | 50 | 73 |
| 11 | 3 | 돈보다 더 중요한 것이 있다 (1/3) | 50 | – |
| 12 | 3 | 돈보다 더 중요한 것이 있다 (2/3) | 50 | – |
| 13 | 3 | 돈보다 더 중요한 것이 있다 (3/3) | 45 | – |
| 14 | 4 | 카이로 (1/2) | 50 | 100 |
| 15 | 4 | 카이로 (2/2) | 50 | 29 |
| 16 | 4 | 어리석은 자의 우직함이 세상을 조금씩 바꿔 갑니다 (1/4) | 50 | – |
| 17 | 4 | 어리석은 자의 우직함이 세상을 조금씩 바꿔 갑니다 (2/4) | 50 | – |
| 18 | 4 | 어리석은 자의 우직함이 세상을 조금씩 바꿔 갑니다 (3/4) | 50 | – |
| 19 | 4 | 어리석은 자의 우직함이 세상을 조금씩 바꿔 갑니다 (4/4) | 40 | – |
| 20 | 5 | 시선의 차이 (1/2) | 52 | 100 |
| 21 | 5 | 시선의 차이 (2/2) | 51 | 35 |
| 22 | 5 | 한국인의 관계 맺기 | 51 | – |
| 23 | 6 | 남자의 말, 여자의 말 (1/2) | 51 | 102 |
| 24 | 6 | 남자의 말, 여자의 말 (2/2) | 50 | 101 |
| 25 | 6 | 관심과 애정이 담긴 질문이 소통을 살린다 | 50 | – |
| 26 | 7 | 이기적 유전자를 넘어 (1/2) | 50 | 100 |
| 27 | 7 | 이기적 유전자를 넘어 (2/2) | 50 | 88 |
| 28 | 7 | 기쁨은 내 안에 있는 것 (1/2) | 50 | – |
| 29 | 7 | 기쁨은 내 안에 있는 것 (2/2) | 22 | – |
| 30 | 8 | 동주 형의 추억 (1/2) | 50 | 100 |
| 31 | 8 | 동주 형의 추억 (2/2) | 50 | 82 |
| 32 | 8 | 가슴은 한국에, 시야는 세계에 (1/4) | 50 | – |
| 33 | 8 | 가슴은 한국에, 시야는 세계에 (2/4) | 50 | – |
| 34 | 8 | 가슴은 한국에, 시야는 세계에 (3/4) | 50 | – |
| 35 | 8 | 가슴은 한국에, 시야는 세계에 (4/4) | 42 | – |
| 36 | 9 | 국화 옆에서 · 귀천 · 즐거운 편지 · 광화문 연가 · 거위의 꿈 | 50 | 79 |
| 37 | 9 | 시 해설 (1/2) | 50 | – |
| 38 | 9 | 시 해설 (2/2) | 38 | – |
| 39 | 10 | 풍선을 샀어, 1부 (1/4) | 50 | 100 |
| 40 | 10 | 풍선을 샀어, 1부 (2/4) | 50 | 100 |
| 41 | 10 | 풍선을 샀어, 1부 (3/4) | 50 | 100 |
| 42 | 10 | 풍선을 샀어, 1부 (4/4) | 46 | 35 |
| 43 | 10 | 풍선을 샀어, 2부 (1/4) | 39 | 100 |
| 44 | 10 | 풍선을 샀어, 2부 (2/4) | 39 | 100 |
| 45 | 10 | 풍선을 샀어, 2부 (3/4) | 39 | 100 |
| 46 | 10 | 풍선을 샀어, 2부 (4/4) | 39 | 39 |
| 47 | 10 | 풍선을 샀어, 3부 (1/3) | 50 | 100 |
| 48 | 10 | 풍선을 샀어, 3부 (2/3) | 50 | 100 |
| 49 | 10 | 풍선을 샀어, 3부 (3/3) | 21 | 81 |
| 50 | 10 | 풍선을 샀어, 4부 (1/3) | 50 | 100 |
| 51 | 10 | 풍선을 샀어, 4부 (2/3) | 50 | 100 |
| 52 | 10 | 풍선을 샀어, 4부 (3/3) | 34 | 99 |