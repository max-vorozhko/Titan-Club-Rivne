// Новорічний забіг 1 січня (традиція клубу: стільки км, який рік) — реєстрація в застосунку.
// Учасник реєструється без входу (анонімний профіль пристрою), з одного пристрою — до MAX_PER_DEVICE людей.
// Дані: nyRun/{рік}/regs/{id}. Бачить свої заявки лише пристрій, що їх створив; усі — адміни (admin.html → «Забіг 1.01»).
// Оплату, стартовий номер, видачу пакета й нотатку ставлять лише адміни. Терміни дублюються в firestore.rules —
// міняти разом.
(function () {
  const $ = (id) => document.getElementById(id);
  const cfg = window.TITAN_CONFIG || {};
  const NY = Object.assign(
    {
      year: 2027,
      date: "1 січня 2027",
      gather: "", // час збору, напр. "08:30" (порожньо — «уточнимо»)
      start: "", // час старту, напр. "09:00"
      place: "Rankova Studio, вул. Петра Могили, 28, Рівне",
      payUrl: "", // банка Monobank для внесків на забіг
      contact: "@max_vorozhko (+38 066 394 1133)",
    },
    cfg.newYear || {}
  );
  // Терміни (UTC): кінець 22 і 31 грудня за київським часом (UTC+2 узимку); картку ховаємо після 1 січня
  const MEDAL_UNTIL = Date.UTC(2026, 11, 22, 22);
  const REG_UNTIL = Date.UTC(2026, 11, 31, 22);
  const SHOW_UNTIL = Date.UTC(2027, 0, 1, 22);
  const MAX_PER_DEVICE = 5;
  const PRICE = { medal: 500, base: 250 };
  const PKG = { medal: "з медаллю", base: "без медалі" };

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const medalOpen = () => Date.now() < MEDAL_UNTIL;
  const regOpen = () => Date.now() < REG_UNTIL;
  const bibText = (n) => (n < 100 ? String(n).padStart(3, "0") : String(n));
  const payComment = (r) => `${r.name}, ${r.dist} км, ${PKG[r.pkg]}`;

  let mine = []; // мої заявки з цього пристрою
  let loaded = false;

  async function col() {
    const { db, uid } = await Leaderboard.connect();
    return { regs: db.collection("nyRun").doc(String(NY.year)).collection("regs"), uid };
  }

  async function loadMine() {
    const { regs, uid } = await col();
    const snap = await regs.where("uid", "==", uid).get();
    mine = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.createdAt && b.createdAt ? a.createdAt.toMillis() - b.createdAt.toMillis() : 0));
    loaded = true;
    return mine;
  }

  // ---------- Головна: картка забігу ----------

  function renderHome() {
    const card = $("ny-home");
    if (!card) return;
    card.hidden = Date.now() >= SHOW_UNTIL;
    let sub;
    if (mine.length) {
      const paid = mine.filter((r) => r.paid).length;
      sub = paid === mine.length ? "Ти зареєстрований(а) ✓ Побачимось на старті" : "Заявку прийнято · очікує оплату";
    } else if (!regOpen()) sub = "Реєстрацію закрито · побачимось на старті";
    else if (medalOpen()) sub = "27 або 10 км · медаль — при реєстрації до 22 грудня";
    else sub = "27 або 10 км · реєстрація без медалі до 31 грудня";
    $("ny-home-sub").textContent = sub;
  }

  // ---------- Екран забігу ----------

  function renderFacts() {
    const time = NY.start ? `старт о ${NY.start}` : "час старту уточнимо";
    const gather = NY.gather ? ` · збір о ${NY.gather}` : "";
    $("ny-when").textContent = `${NY.date}, ${time}${gather}`;
    $("ny-where").textContent = NY.place;
    $("ny-medal-until").hidden = !medalOpen();
    $("ny-medal-closed").hidden = medalOpen();
  }

  function payBlock(r) {
    const sum = PRICE[r.pkg];
    const link = NY.payUrl
      ? `<a class="btn btn--primary ny-pay__btn" href="${escapeHtml(NY.payUrl)}" target="_blank" rel="noopener">Оплатити ${sum} грн</a>`
      : `<p class="muted">Посилання на банку з'явиться тут найближчим часом.</p>`;
    return `<div class="ny-pay">${link}
      <p class="ny-pay__hint">У коментарі до платежу вкажи: <b>${escapeHtml(payComment(r))}</b></p>
      <button class="link" data-ny-copy="${escapeHtml(r.id)}" type="button">Скопіювати коментар</button></div>`;
  }

  function regCard(r) {
    const state = r.paid
      ? `<span class="ny-state ny-state--ok">✅ Оплачено</span>`
      : `<span class="ny-state">⏳ Очікує оплату · ${PRICE[r.pkg]} грн</span>`;
    const bib = r.bib ? `<span class="ny-bib">№ ${bibText(r.bib)}</span>` : "";
    const kit = r.kit ? `<p class="ny-mine__kit">🎒 Стартовий пакет видано</p>` : "";
    return `<li class="ny-mine__item ny-mine__item--${r.dist}">
      <div class="ny-mine__top"><b>${escapeHtml(r.name)}</b>${bib}</div>
      <div class="ny-mine__meta">${r.dist} км · ${PKG[r.pkg]} · ${state}</div>
      ${kit}${r.paid ? "" : payBlock(r)}
      ${r.paid ? "" : `<button class="link ny-mine__cancel" data-ny-cancel="${escapeHtml(r.id)}" type="button">Скасувати заявку</button>`}
    </li>`;
  }

  function renderMine() {
    const box = $("ny-mine");
    box.hidden = !mine.length;
    $("ny-mine-list").innerHTML = mine.map(regCard).join("");
    const canAdd = regOpen() && mine.length < MAX_PER_DEVICE;
    $("ny-form").hidden = !canAdd || (mine.length > 0 && !formOpen);
    $("ny-add").hidden = !canAdd || !mine.length || formOpen;
    $("ny-closed").hidden = regOpen();
    $("ny-form-title").textContent = mine.length ? "Зареєструвати ще одного учасника" : "Реєстрація";
  }

  let formOpen = false;

  function syncPkg() {
    const medal = $("ny-pkg-medal");
    medal.disabled = !medalOpen();
    if (!medalOpen() && medal.checked) $("ny-pkg-base").checked = true;
    const pkg = document.querySelector('input[name="ny-pkg"]:checked');
    const dist = document.querySelector('input[name="ny-dist"]:checked');
    $("ny-total").textContent = pkg ? `${PRICE[pkg.value]} грн` : "—";
    $("ny-form").classList.toggle("is-10", !!dist && dist.value === "10");
  }

  const sayIn = (id) => (text, bad) => {
    $(id).textContent = text || "";
    $(id).classList.toggle("is-bad", !!bad);
  };
  const say = sayIn("ny-status");
  const sayMine = sayIn("ny-mine-status");

  function readForm() {
    const v = (id) => $(id).value.trim().replace(/\s+/g, " ");
    const dist = document.querySelector('input[name="ny-dist"]:checked');
    const pkg = document.querySelector('input[name="ny-pkg"]:checked');
    const r = { name: v("ny-name"), phone: v("ny-phone"), birth: $("ny-birth").value, sos: v("ny-sos"), social: v("ny-social") };
    if (r.name.length < 2) return { error: "Вкажи прізвище та ім'я", field: "ny-name" };
    if (!/^\+?[0-9 ()-]{9,20}$/.test(r.phone)) return { error: "Перевір номер телефону", field: "ny-phone" };
    if (!/^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(r.birth)) return { error: "Вкажи дату народження", field: "ny-birth" };
    if (!dist) return { error: "Обери дистанцію" };
    if (!pkg) return { error: "Обери пакет" };
    if (r.sos.length < 3) return { error: "Вкажи контакт на випадок екстреної ситуації", field: "ny-sos" };
    if (!$("ny-agree").checked) return { error: "Потрібна згода з правилами забігу", field: "ny-agree" };
    if (pkg.value === "medal" && !medalOpen()) return { error: "Реєстрація з медаллю вже закрита" };
    return { reg: { ...r, dist: dist.value, pkg: pkg.value } };
  }

  async function submit(e) {
    e.preventDefault();
    const { reg, error, field } = readForm();
    if (error) {
      say(error, true);
      if (field) $(field).focus();
      return;
    }
    const btn = $("ny-submit");
    btn.disabled = true;
    say("Надсилаю…");
    try {
      const { regs, uid } = await col();
      const doc = { uid, name: reg.name, phone: reg.phone, birth: reg.birth, sos: reg.sos, dist: reg.dist, pkg: reg.pkg, agree: true, createdAt: firebase.firestore.FieldValue.serverTimestamp() };
      if (reg.social) doc.social = reg.social;
      const ref = await regs.add(doc);
      mine.push({ ...doc, id: ref.id, createdAt: null });
      $("ny-form").reset();
      formOpen = false;
      say("");
      renderMine();
      renderHome();
      syncPkg();
      if (window.Analytics && Analytics.event) Analytics.event(`ny-reg-${reg.dist}-${reg.pkg}`);
      const item = $("ny-mine-list").lastElementChild;
      if (item) item.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      say("Не вдалося надіслати 😕 Перевір інтернет і спробуй ще раз.", true);
    } finally {
      btn.disabled = false;
    }
  }

  async function cancel(id) {
    const r = mine.find((x) => x.id === id);
    if (!r || !window.confirm(`Скасувати заявку «${r.name}, ${r.dist} км»?`)) return;
    try {
      const { regs } = await col();
      await regs.doc(id).delete();
      mine = mine.filter((x) => x.id !== id);
      renderMine();
      renderHome();
    } catch (err) {
      sayMine(`Не вдалося скасувати. Якщо заявку вже оплачено, напиши організатору ${NY.contact}.`, true);
    }
  }

  async function copyComment(id) {
    const r = mine.find((x) => x.id === id);
    if (!r) return;
    try {
      await navigator.clipboard.writeText(payComment(r));
      sayMine("Коментар скопійовано ✓");
    } catch (err) {
      sayMine(payComment(r));
    }
  }

  async function open() {
    renderFacts();
    syncPkg();
    renderMine();
    if (!cfg.firebase) {
      $("ny-form").hidden = true;
      $("ny-offline").hidden = false;
      return;
    }
    try {
      await loadMine();
      renderMine();
      renderHome();
    } catch (err) {
      if (!loaded) sayMine("Не вдалося завантажити твої заявки. Перевір інтернет.", true);
    }
  }

  // ---------- Події ----------

  document.addEventListener("titan:tab", (e) => {
    if (e.detail === "newyear") open();
  });
  $("ny-form").addEventListener("submit", submit);
  $("ny-form").addEventListener("change", (e) => {
    if (e.target.name === "ny-pkg" || e.target.name === "ny-dist") syncPkg();
  });
  $("ny-add").addEventListener("click", () => {
    formOpen = true;
    renderMine();
    $("ny-name").focus();
  });
  $("ny-mine-list").addEventListener("click", (e) => {
    const c = e.target.closest("[data-ny-cancel]");
    if (c) return cancel(c.dataset.nyCancel);
    const cp = e.target.closest("[data-ny-copy]");
    if (cp) copyComment(cp.dataset.nyCopy);
  });

  renderHome();
  // Статус на картці головної: тихо підвантажуємо заявки, якщо Firebase увімкнено і картку видно
  if (cfg.firebase && Date.now() < SHOW_UNTIL) loadMine().then(renderHome, () => {});

  window.NewYear = { open, config: NY };
})();
