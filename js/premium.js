// Titan Premium: спільна логіка внесків і нагород (гра й адмінка).
// Дані: premium/{сезон}/members/{athleteId} = { since: місяць вступу 1–12, paid: [місяці], given: [видане] };
// birthdays/{athleteId} = { d, m }. Бачать лише сам учасник і адміни (firestore.rules).
(function () {
  const FEE = 500;
  const MONTHS = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"];
  const SHORT = ["Січ", "Лют", "Бер", "Кві", "Тра", "Чер", "Лип", "Сер", "Вер", "Жов", "Лис", "Гру"];
  const GIFTS = [
    { key: "bday", name: "Подарунок на день народження", icon: "🎁" },
    { key: "km1000", name: "Шкарпетки за 1000 км", icon: "🧦" },
    { key: "marathon", name: "Шкарпетки за марафон", icon: "🧦" },
    { key: "ultra", name: "Шкарпетки за ультра 50+", icon: "🧦" },
  ];

  const parts = () => Kyiv.today().split("-").map(Number); // [рік, місяць, день]

  // Місяці з боргом: від вступу до поточного включно (для минулого сезону — весь рік)
  function debt(doc, season) {
    if (!doc) return [];
    const [y, m] = parts();
    const last = season < y ? 12 : season > y ? 0 : m;
    const out = [];
    for (let i = doc.since || 1; i <= last; i++) if (!(doc.paid || []).includes(i)) out.push(i);
    return out;
  }

  const birthdayPassed = (b, season) => {
    const [y, m, d] = parts();
    return !!b && (season < y || (season === y && (b.m < m || (b.m === m && b.d <= d))));
  };

  // Що вже зароблено, але ще не видано
  function due(doc, { season, runs, km, birthday }) {
    if (!doc) return [];
    const given = doc.given || [];
    const out = window.REWARDS.filter((r) => runs >= r.runs).map((r) => ({ key: String(r.runs), name: r.name, icon: r.icon }));
    if (km >= 1000) out.push(GIFTS[1]);
    if (birthdayPassed(birthday, season)) out.push(GIFTS[0]);
    return out.filter((r) => !given.includes(r.key));
  }

  const monthList = (list) => list.map((i) => MONTHS[i - 1]).join(", ");

  window.Premium = { FEE, MONTHS, SHORT, GIFTS, debt, due, monthList };
})();
