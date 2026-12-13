# egari — Real Estate Scraper Platform
### by Akaki Gogokhia

---

## 🚀 სწრაფი დაწყება

### 1. Backend-ის გაშვება

```bash
cd backend
node server.js
```

Backend გაეშვება: **http://localhost:3000**

---

### 2. Frontend-ის გახსნა

გახსენი `frontend/index.html` ბრაუზერში.

> **მნიშვნელოვანი:** backend აუცილებლად უნდა მუშაობდეს real scraping-ისთვის.  
> ოფლაინ რეჟიმში სისტემა localStorage-ს იყენებს.

---

## 🔑 სატესტო ანგარიში

```
Email:   demo@egari.ge
Password: demo1234
```

---

## 📁 პროექტის სტრუქტურა

```
egari-full/
├── backend/
│   ├── server.js         ← Node.js სქრეიფერი (myhome.ge + ss.ge)
│   └── package.json
└── frontend/
    ├── index.html        ← მთავარი გვერდი
    ├── login.html        ← შესვლა
    ← register.html      ← რეგისტრაცია
    ├── dashboard.html    ← მთავარი Dashboard
    ├── egari.css         ← Design System
    └── egari-core.js     ← API Client + Auth + XLSX
```

---

## ✨ ფუნქციონალი

### ✅ რეალური სქრეიფინგი
- Backend ასქრეიფავს **myhome.ge** და **ss.ge**-ს
- ამოიღება: ფასი, მისამართი, ფართი, ოთახები, სართული, ტელეფონი, ფოტო
- CORS-ის პრობლემა არ არის (სერვერ-მხარე)

### ✅ ავტომატური ლოგინი
- `demo@egari.ge / demo1234` — სატესტო ანგარიში
- ოფლაინ fallback — localStorage-ზე

### ✅ Excel ექსპორტი
- egari extension-ის ძირითადი ფუნქცია
- .xlsx ფორმატი, ქართული სვეტები
- ყველა მონაცემი

### ✅ გადახდის სისტემა
- ბარათის ფორმა (VISA / MC)
- სატარიფო პაკეტები: Free / Pro (₾29) / Business (₾89)
- Production-ისთვის შეაერთე: BOG / TBC / Stripe

### ✅ egari Extension
- ბმული Chrome Web Store-ზე
- by Akaki Gogokhia

---

## 🔧 Production Deployment

```bash
# Backend (Node.js hosting — Railway, Render, VPS)
node server.js

# Frontend
# Upload frontend/ folder to any static hosting
# Set EGARI_API in egari-core.js to your backend URL
```

---

## 🔗 Chrome Extension

**egari** Chrome Extension:  
https://chromewebstore.google.com/detail/egari/cdpfhkcieanmdhaphnbakeefajlfpapa

---

*egari — Chrome Extension → Web Platform Evolution*
