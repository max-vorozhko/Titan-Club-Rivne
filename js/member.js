// Кабінет учасника Titan Premium: картка на головній і блок «Внески й нагороди» в профілі.
// Показується лише прив'язаному учаснику; свої внески й день народження бачить тільки він (і адміни).
(function () {
  const $ = (id) => document.getElementById(id);
  let cache = null; // { id, at, data }

  const linkedId = () => (window.Account && Account.enabled() && Account.state.signedIn ? Account.state.athleteId : "");

  async function load(id) {
    if (cache && cache.id === id && Date.now() - cache.at < 60000) return cache.data;
    const { db } = await Leaderboard.connect();
    const season = Number(Kyiv.today().slice(0, 4));
    // Внески, км і день народження необов'язкові: без них картка з неділями все одно працює
    const optional = async (ref) => {
      try {
        const snap = await ref.get();
        return snap.exists ? snap.data() : null;
      } catch (e) {
        return undefined;
      }
    };
    const [pub, fee, km, birthday] = await Promise.all([
      db.collection("club").doc("public").get(),
      optional(db.collection("premium").doc(String(season)).collection("members").doc(id)),
      optional(db.collection("yearKm").doc(String(season)).collection("members").doc(id)),
      optional(db.collection("birthdays").doc(id)),
    ]);
    const runs = Club.stats(pub.exists ? pub.data() : null).runs.filter((r) => Club.seasonOf(r) === season && r.present.includes(id)).length;
    const data = { season, runs, fee, km: km ? km.total : 0, birthday };
    cache = { id, at: Date.now(), data };
    return data;
  }

  function renderCard({ season, runs, fee, km, birthday }) {
    const next = window.nextReward(runs);
    const left = next ? next.runs - runs : 0;
    $("member-year").textContent = season;
    $("member-count").textContent = runs;
    $("member-next").textContent = next
      ? `До нагороди «${next.name}» ${next.icon} ще ${left} ${Club.plural(left, "пробіжка", "пробіжки", "пробіжок")}`
      : "Усі нагороди сезону отримано 🏁";
    $("member-bar").style.width = `${next ? Math.round((runs / next.runs) * 100) : 100}%`;
    const due = Premium.due(fee, { season, runs, km, birthday });
    $("member-due").hidden = !due.length;
    $("member-due").textContent = due.length ? `Чекає видачі: ${due.map((r) => r.icon + " " + r.name).join(", ")}` : "";
    const debt = Premium.debt(fee, season);
    $("member-debt").hidden = !debt.length;
    $("member-debt").textContent = debt.length ? `⚠ Внесок не сплачено: ${Premium.monthList(debt)}` : "";
    $("member-card").hidden = false;
  }

  function feesHtml({ season, runs, fee, km, birthday }) {
    if (!fee) {
      return `<h3 class="yearkm__title">🧡 Titan Premium ${season}</h3>
        <p class="muted">${fee === undefined ? "Не вдалося завантажити внески. Спробуй пізніше." : "Тебе ще не додано в Premium цього сезону. Напиши адміну клубу."}</p>`;
    }
    const debt = Premium.debt(fee, season);
    const months = Premium.SHORT.map((m, i) => `<span class="${fee.paid.includes(i + 1) ? "is-paid" : debt.includes(i + 1) ? "is-debt" : ""}">${m}</span>`).join("");
    const due = Premium.due(fee, { season, runs, km, birthday }).map((r) => r.key);
    const rewards = window.REWARDS.map((r) => ({ key: String(r.runs), name: r.name, icon: r.icon, goal: `${r.runs} неділь` }))
      .concat(Premium.GIFTS.map((g) => ({ ...g, goal: "" })))
      .map((r) => {
        const given = fee.given.includes(r.key);
        const state = given ? "✓ отримано" : due.includes(r.key) ? "чекає видачі" : r.goal;
        return `<li class="${given ? "is-given" : due.includes(r.key) ? "is-due" : ""}"><span>${r.icon} ${r.name}</span><em>${state}</em></li>`;
      })
      .join("");
    return `<h3 class="yearkm__title">🧡 Внески ${season} · ${Premium.FEE} грн/міс</h3>
      ${debt.length ? `<p class="fees__debt">⚠ Борг: ${Premium.monthList(debt)} (${debt.length * Premium.FEE} грн)</p>` : '<p class="fees__ok">✓ Боргу немає</p>'}
      <div class="fees__months">${months}</div>
      <p class="muted small-left">Оплату відмічає адмін. Це бачиш лише ти й адміни клубу.</p>
      <h3 class="yearkm__title">🎁 Мої нагороди</h3>
      <ul class="fees__list">${rewards}</ul>`;
  }

  function birthdayHtml(b) {
    const option = (v, label, cur) => `<option value="${v}"${cur === v ? " selected" : ""}>${label}</option>`;
    const days = Array.from({ length: 31 }, (_, i) => option(i + 1, i + 1, b && b.d)).join("");
    const months = Premium.MONTHS.map((m, i) => option(i + 1, m, b && b.m)).join("");
    // Уже вказаний день народження згортаємо, щоб не займав місце
    const two = (n) => String(n).padStart(2, "0");
    return `<details class="fees__bdaybox"${b ? "" : " open"}>
      <summary class="yearkm__title">🎂 ${b ? `День народження: ${two(b.d)}.${two(b.m)}` : "Мій день народження"}</summary>
      <form class="fees__bday" id="bday-form">
        <select id="bday-d" aria-label="День" required><option value="">День</option>${days}</select>
        <select id="bday-m" aria-label="Місяць" required><option value="">Місяць</option>${months}</select>
        <button class="btn btn--small" type="submit">Зберегти</button>
      </form>
      <p class="muted small-left" id="bday-status">Лише день і місяць, щоб клуб не забув про подарунок.</p>
    </details>`;
  }

  async function update() {
    const id = linkedId();
    if (!id) {
      cache = null;
      $("member-card").hidden = true;
      $("fees").hidden = true;
      return;
    }
    try {
      const data = await load(id);
      if (linkedId() !== id) return;
      renderCard(data);
      $("fees").innerHTML = feesHtml(data) + (data.birthday === undefined ? "" : birthdayHtml(data.birthday));
      $("fees").hidden = false;
    } catch (e) {}
  }

  $("fees").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Number($("bday-d").value);
    const m = Number($("bday-m").value);
    if (!d || !m) return;
    try {
      const { db } = await Leaderboard.connect();
      await db.collection("birthdays").doc(linkedId()).set({ d, m, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      cache = null;
      await update();
      $("bday-status").textContent = "✓ Збережено";
    } catch (err) {
      $("bday-status").textContent = "Не вдалося зберегти 😕";
    }
  });

  if (window.Account) Account.onChange(update);
  document.addEventListener("titan:tab", (e) => {
    if (e.detail === "home" || e.detail === "profile") update();
  });
  // Хто увійшов, треба дізнатись одразу: інакше картка з'явиться лише після «Клубу» чи «Профілю»
  if (window.Account && Account.enabled()) Account.refresh().catch(() => {});
  update();
})();
