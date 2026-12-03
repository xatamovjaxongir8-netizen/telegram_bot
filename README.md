# SHEYH MARKET — Telegram Mini App Qo'llanmasi

Ushbu papkada **SHEYH MARKET** ilovasining Telegram Mini App (`WebApp`) versiyasi tayyor holda joylashgan:
- `index.html` — Telegram Mini App interfeysi (`telegram-web-app.js` SDK ulangan)
- `app.js` — Kalkulyator, PNG chek generatori, Oylik/Yillik tahlil, Xodimlar boshqaruvi (PBKDF2), Bulut Sinxronizatsiya va JSON Zaxira
- `archive-data.js` — **Aprel 2025 – Noyabr 2026** (to‘liq 30 kun) bo‘yicha **590 kun / 1 179 smena** tarixiy arxiv

---

## 1-Qadam: HTTPS manzilga joylash (Bepul va 2 daqiqada)

Telegram Mini App faqat `https://` manzilda ishlaydi. Hech qanday `npm` yoki build kerak emas — `telegram-mini-app` papkasidagi 3 ta faylni to‘g‘ridan-to‘g‘ri quyidagilardan biriga joylang:

1. **GitHub Pages (eng oson)**:
   - GitHub’da yangi repository oching (masalan `sheyh-market-tma`)
   - `index.html`, `app.js`, `archive-data.js` fayllarini yuklang
   - `Settings → Pages → Source: Deploy from a branch (main / root)` ni yoqing
   - Tayyor URL olasiz: `https://<username>.github.io/sheyh-market-tma/`

2. **Cloudflare Pages / Netlify / Vercel**:
   - `telegram-mini-app` papkasini drag-and-drop qilib yuklang va darhol `https://...` havolani oling.

---

## 2-Qadam: Telegram `@BotFather` orqali Mini App ulash

1. Telegram’da **@BotFather** ga kiring.
2. Yangi bot yarating (`/newbot`) yoki mavjud botni tanlang.
3. Mini App menyu tugmasini ulash:
   - `/setmenubutton` buyrug‘ini bering
   - Botingizni tanlang
   - HTTPS havolani yuboring (masalan: `https://<username>.github.io/sheyh-market-tma/`)
   - Tugma nomini yozing: `SHEYH MARKET`
4. (Ixtiyoriy) `/newapp` orqali to‘g‘ridan-to‘g‘ri `t.me/botingiz/app` havolasini ham ro‘yxatdan o‘tkazing.

---

## 3-Qadam: Android ilova bilan bitta bazada ishlash

### Usul A — Real-vaqt Online Sinxronizatsiya (Tavsiya etiladi)
1. Bepul **Firebase Realtime Database** yarating (yoki o‘z REST API manzilingizni oling), masalan:
   `https://sizning-loyihangiz-default-rtdb.firebaseio.com`
2. **Android ilovada**: `Sozlamalar → Markaziy Bulut Server → Bulut Serverni Sozlash` ga shu URL ni kiriting.
3. **Telegram Mini App’da**: `Sozlama → Markaziy Bulut Sinxronizatsiya` ga xuddi shu URL ni kiriting.
4. Endi Android’da ham, Telegram Mini App’da ham kiritilgan xodimlar va hisobotlar **bitta bazada** (`markets/sheyh_market_main.json`) avtomatik sinxronlashadi!

### Usul B — JSON Zaxira orqali ko‘chirish
1. Android ilovada `Sozlamalar → Eksport JSON` tugmasini bosing.
2. Telegram Mini App’da `Sozlama → JSON dan Tiklash` (yoki kirish ekranidagi `JSON Yuklash`) orqali faylni tanlang — barcha xodimlar (login/parollari bilan) va hisobotlar darhol o‘tadi.
