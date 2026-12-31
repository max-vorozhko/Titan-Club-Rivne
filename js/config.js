// Налаштування сайту.
// firebase — конфіг веб-застосунку з Firebase Console (Project settings → Your apps → Web app).
// Ці ключі публічні за задумом Firebase; доступ до даних обмежують правила firestore.rules.
// Якщо прибрати firebase (null), вкладка «Рейтинг» покаже «В розробці».
window.TITAN_CONFIG = Object.assign(
  {
    // Одноклубники, які біжать у групі в «Недільній пробіжці» (до 14 імен)
    clubRunners: [
      "Коля кум", "Вадік кум", "Макс", "Паша", "Іра", "Настя", "Таня", "Люда",
      "Саша йог", "Марина", "Ілона", "Віталік", "Микола",
    ],
    // Код сайту в GoatCounter (статистика відвідувань без cookie): https://КОД.goatcounter.com
    // Порожній рядок — статистика вимкнена.
    goatcounter: "titan-run",
    // Донат за «Супер-кросівки»: посилання на банку Monobank і де отримати промокод.
    // Вставте посилання на банку між лапками, наприклад: donateUrl: "https://send.monobank.ua/jar/XXXXXXXX",
    donateUrl: "https://send.monobank.ua/jar/A25V4sTs2g",
    boostPrice: 30, // грн за одні «Супер-кросівки»
    promoContact: "@max_vorozhko",
    // Client ID веб-клієнта Google для входу в адмінку (Google Cloud → Google Auth Platform → Clients →
    // «Web client (auto created by Google Service)»). Публічний за задумом. Порожній — запасний вхід через Firebase.
    googleClientId: "400161018413-kq8h22j330i1hgfcus4oj67i1detu2sq.apps.googleusercontent.com",
    // Google-таблиця відвідуваності для адмінки (admin.html → «Таблиця»): лише копія, головні дані — в адмінці.
    // id — частина посилання між /d/ і /edit; таблиця лишається приватною, доступ — через Google-вхід адміна.
    attendanceSheet: { id: "1_GkYJtKmIGXlxWziViNhWwbQTiB34pIkdRG8UyP3FnM", tab: "Аркуш1", kmTab: "Кілометри" },
    // Новорічний забіг 1 січня (вкладка «Забіг 1 січня», js/newyear.js). Час збору й старту — між лапками, напр. "09:00"
    // gather/start — 27 км, gather10/start10 — 10 км. Програма дня з тими самими годинами — в index.html (ny-plan).
    // (порожньо — у застосунку буде «час старту уточнимо»). payUrl — банка Monobank для внесків (500 / 250 грн).
    newYear: { gather: "08:45", start: "09:01", gather10: "10:30", start10: "10:45", payUrl: "https://send.monobank.ua/jar/9WqFi1U3Zd" },
    // Публічна адреса гри, якою діляться гравці
    shareUrl: "https://max-vorozhko.github.io/Titan-Club-Rivne/",
    firebase: {
      apiKey: "AIzaSyC3ATlAmf9Fcb92A2k1xam9qfjgN7ipHcw",
      authDomain: "titan-run.firebaseapp.com",
      projectId: "titan-run",
      storageBucket: "titan-run.firebasestorage.app",
      messagingSenderId: "400161018413",
      appId: "1:400161018413:web:475d88e99f14877e761ea4",
    },
  },
  window.TITAN_CONFIG
);
