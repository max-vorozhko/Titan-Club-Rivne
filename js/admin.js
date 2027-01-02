// Адмінка клубу (admin.html): вхід через Google, відвідуваність недільних пробіжок, атлети,
// промокоди (лише власник) і вивантаження в Google-таблицю.
// Права перевіряє не ця сторінка, а правила Firestore (колекція admins/{email}).
(function () {
  const $ = (id) => document.getElementById(id);
  const cfg = window.TITAN_CONFIG || {};
  const SDK_VERSION = "11.10.0";
  const SDK = ["app", "auth", "firestore"].map((m) => `https://cdn.jsdelivr.net/npm/firebase@${SDK_VERSION}/firebase-${m}-compat.js`);
  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  // Кнопка «Увійти з Google» від самого Google (Google Identity Services). Працює напряму з github.io,
  // без проміжної сторінки firebaseapp.com, яку Safari на iPhone блокує (вхід «губився»).
  const CLIENT_ID = cfg.googleClientId || "";
  const GIS_SRC = "https://accounts.google.com/gsi/client";
  // Вбудовані браузери Telegram / Instagram / Facebook: Google-вхід у них часто не працює
  // Адмінку відкрито як встановлений додаток (іконка на екрані). На iPhone там вікна входу Google
  // часто не повертають результат, тож входимо через повну сторінку Google з поверненням сюди.
  const STANDALONE = window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  const NONCE_KEY = "titan.admin.nonce";
  const IN_APP = typeof window.TelegramWebviewProxy !== "undefined" || /Telegram|Instagram|FBAN|FBAV/i.test(navigator.userAgent);

  let auth, db, FV;
  let user = null;
  let role = "";
  let athletes = []; // [{id, name, persona, emoji, active}]
  let runs = new Map(); // id → {date, km, present, updatedBy, updatedAt}
  const FIRST_SEASON = 2026; // з нього почався облік; його аркуш у Google-таблиці лишається як був
  const lastDate = () => Club.sundayOf(Club.lastSunday().year, Club.lastSunday().week);
  const idOfDate = (date) => Club.lastSunday(new Date(date + "T12:00:00Z")); // тиждень цієї неділі
  let sunday = lastDate();
  let { year, week } = idOfDate(sunday);
  let checked = new Set();

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let toastTimer;
  function toast(text) {
    const el = $("global-toast");
    el.textContent = text;
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 2200);
  }

  const status = (id, text, bad) => {
    $(id).textContent = text || "";
    $(id).classList.toggle("is-bad", !!bad);
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("sdk_load"));
      document.head.appendChild(s);
    });
  }

  // Окремий екземпляр Firebase: вхід в адмінку не зачіпає анонімного гравця гри в цьому ж браузері
  async function initFirebase() {
    for (const src of SDK) await loadScript(src);
    const app = firebase.initializeApp(cfg.firebase, "club-admin");
    auth = app.auth();
    db = app.firestore();
    FV = firebase.firestore.FieldValue;
    if (cfg.emulator) {
      auth.useEmulator("http://127.0.0.1:9099");
      db.useEmulator("127.0.0.1", 8080);
    }
  }

  // ---------- Вхід ----------

  function showScreen(name) {
    $("adm-login").hidden = name !== "login";
    $("adm-denied").hidden = name !== "denied";
    $("adm-app").hidden = name !== "app";
    $("adm-user").hidden = name === "login";
  }

  // Google повернув ID-токен — входимо з ним у Firebase (запит напряму до Firebase, без перенаправлень)
  async function onGisCredential(resp) {
    status("adm-login-status", "Входжу…");
    try {
      await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(resp.credential));
      status("adm-login-status", "");
    } catch (e) {
      status("adm-login-status", "Не вдалося увійти 😕 " + (e.code || ""), true);
    }
  }

  async function setupGis() {
    await loadScript(GIS_SRC);
    google.accounts.id.initialize({ client_id: CLIENT_ID, callback: onGisCredential, ux_mode: "popup", auto_select: false, use_fedcm_for_button: true });
    google.accounts.id.renderButton($("adm-gis"), { theme: "filled_blue", size: "large", shape: "pill", text: "signin_with", locale: "uk", width: 280 });
    $("adm-signin").hidden = true;
    $("adm-gis").hidden = false;
  }

  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const returnUrl = () => location.origin + location.pathname;

  // Вхід переходом на сторінку Google (без вікон): Google повертає ID-токен у #id_token=… цієї ж адреси
  function redirectSignIn() {
    const nonce = randomId();
    try {
      localStorage.setItem(NONCE_KEY, nonce);
    } catch (e) {}
    const q = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: returnUrl(),
      response_type: "id_token",
      scope: "openid email profile",
      nonce,
      prompt: "select_account",
    });
    location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + q;
  }

  // Повернулись від Google: забираємо токен з адреси і входимо у Firebase
  async function finishRedirectSignIn() {
    if (!/[#&](id_token|error)=/.test(location.hash)) return;
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + location.search);
    if (h.get("error")) return status("adm-login-status", "Google не дав увійти: " + h.get("error"), true);
    const token = h.get("id_token");
    let expected = null;
    try {
      expected = localStorage.getItem(NONCE_KEY);
      localStorage.removeItem(NONCE_KEY);
    } catch (e) {}
    try {
      const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (expected && payload.nonce !== expected) throw new Error("nonce");
    } catch (e) {
      return status("adm-login-status", "Не вдалося перевірити вхід — спробуйте ще раз.", true);
    }
    await onGisCredential({ credential: token });
  }

  // Запасний варіант (якщо googleClientId не задано): вхід через вікно Firebase
  async function signIn() {
    status("adm-login-status", "");
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      await auth.signInWithPopup(provider);
    } catch (e) {
      if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
        return auth.signInWithRedirect(provider);
      }
      if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
        status("adm-login-status", "Не вдалося увійти 😕 " + (e.code || ""), true);
      }
    }
  }

  async function onUser(u) {
    user = u;
    if (!u) return showScreen("login");
    $("adm-email").textContent = u.email;
    let snap = null;
    try {
      snap = await db.collection("admins").doc(u.email).get();
    } catch (e) {}
    role = snap && snap.exists ? snap.data().role : "";
    if (role !== "owner" && role !== "admin") {
      $("adm-denied-email").textContent = u.email;
      return showScreen("denied");
    }
    $("adm-tab-codes").hidden = role !== "owner";
    showScreen("app");
    await loadAll();
  }

  // ---------- Дані ----------

  async function loadAll() {
    const [a, r] = await Promise.all([db.collection("athletes").get(), db.collection("runs").get()]);
    athletes = a.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => x.name.localeCompare(y.name, "uk"));
    runs = new Map(r.docs.map((d) => [d.id, d.data()]));
    renderWeekSelect();
    openRun();
    renderSummary();
    renderPeople();
    loadPeople();
  }

  // Публічна версія пробіжки: лише ідентифікатори атлетів, без імен і без того, хто вносив
  const publicRun = (r) => ({ date: r.date, km: r.km, present: r.present });
  const publicAthlete = (a) => ({ p: a.persona, e: a.emoji, a: a.active });
  const publicDoc = () => db.collection("club").doc("public");

  // ---------- Відвідуваність ----------

  function renderSummary() {
    const pub = { athletes: {}, runs: {} };
    athletes.forEach((a) => (pub.athletes[a.id] = publicAthlete(a)));
    runs.forEach((r, id) => (pub.runs[id] = publicRun(r)));
    const season = Number(sunday.slice(0, 4));
    const s = Club.stats(Club.season(pub, season));
    const tiles = [
      [`Пробіжок ${season}`, s.held],
      ["Км клубу", s.clubKm.toLocaleString("uk-UA")],
      ["Середньо на пробіжці", s.avg],
      ["Атлетів", athletes.filter((a) => a.active).length],
    ];
    $("adm-summary").innerHTML =
      tiles.map(([l, v]) => `<div class="stat"><span class="stat__val">${v}</span><span class="stat__lbl">${l}</span></div>`).join("") +
      (s.kmMissing ? `<p class="adm-note">Без кілометрів: ${s.kmMissing} ${Club.plural(s.kmMissing, "пробіжка", "пробіжки", "пробіжок")} — допишіть км, щоб «Км клубу» був точним.</p>` : "");
  }

  // Усі минулі неділі, від найновішої; попередні сезони лишаються доступними
  function passedSundays() {
    const end = lastDate();
    const out = [];
    for (let y = Number(end.slice(0, 4)); y >= FIRST_SEASON; y--) out.push(...Club.sundaysOfYear(y).filter((d) => d <= end).reverse());
    return out;
  }

  function renderWeekSelect() {
    const list = passedSundays();
    const now = Number(Kyiv.today().slice(0, 4));
    const groups = [...new Set(list.map((d) => Number(d.slice(0, 4))))];
    $("run-week").innerHTML = groups
      .map((y) => {
        const all = Club.sundaysOfYear(y);
        const opts = list
          .filter((d) => d.startsWith(y + "-"))
          .map((d) => {
            const id = idOfDate(d);
            const mark = runs.has(Club.runId(id.year, id.week)) ? "✓ " : "";
            return `<option value="${d}"${d === sunday ? " selected" : ""}>${mark}№${all.indexOf(d) + 1} · ${Club.formatDate(d)} ${y}</option>`;
          });
        return `<optgroup label="Сезон ${y}${y < now ? " (архів)" : ""}">${opts.join("")}</optgroup>`;
      })
      .join("");
    const at = list.indexOf(sunday);
    $("run-prev").disabled = at >= list.length - 1;
    $("run-next").disabled = at <= 0;
  }

  function pickSunday(date) {
    sunday = date;
    ({ year, week } = idOfDate(date));
    renderWeekSelect();
    openRun();
    renderSummary();
  }

  function openRun() {
    const id = Club.runId(year, week);
    const r = runs.get(id);
    checked = new Set(r ? r.present : []);
    $("run-km").value = r && typeof r.km === "number" ? r.km : "";
    $("run-delete").hidden = !r;
    renderChecklist();
    if (r && r.updatedAt) {
      const at = r.updatedAt.toDate ? r.updatedAt.toDate().toLocaleString("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
      status("run-status", `Збережено: ${r.updatedBy || ""}${at ? ", " + at : ""}`);
    } else status("run-status", r ? "Імпортовано з таблиці" : "Ще не внесено");
  }

  function renderChecklist() {
    // Вибулих показуємо, лише якщо вони були саме на цій пробіжці
    const list = athletes.filter((a) => a.active || checked.has(a.id));
    $("run-list").innerHTML = list.length
      ? list
          .map(
            (a) => `<li><label class="adm-check${a.active ? "" : " is-inactive"}">
              <input type="checkbox" data-id="${a.id}"${checked.has(a.id) ? " checked" : ""}>
              <span class="adm-check__name">${escapeHtml(a.name)}</span>
              <span class="adm-check__persona">${escapeHtml(a.emoji)} ${escapeHtml(a.persona)}</span>
            </label></li>`
          )
          .join("")
      : '<li class="muted">Ще немає атлетів. Додайте їх у вкладці «Учасники».</li>';
    $("run-count").textContent = `${checked.size} з ${list.length}`;
  }

  async function saveRun() {
    const id = Club.runId(year, week);
    const kmText = $("run-km").value.trim().replace(",", ".");
    const km = kmText === "" ? null : Math.round(Number(kmText) * 10) / 10;
    if (km !== null && !(km >= 0 && km <= 100)) return status("run-status", "Кілометри мають бути від 0 до 100", true);
    const run = { date: Club.sundayOf(year, week), km, present: [...checked], updatedBy: user.email, updatedAt: FV.serverTimestamp() };
    status("run-status", "Зберігаю…");
    const batch = db.batch();
    batch.set(db.collection("runs").doc(id), run);
    batch.set(publicDoc(), { runs: { [id]: publicRun(run) }, updatedAt: FV.serverTimestamp() }, { merge: true });
    try {
      await batch.commit();
      runs.set(id, { ...run, updatedAt: { toDate: () => new Date() } });
      renderWeekSelect();
      openRun();
      renderSummary();
      toast(`✓ ${Club.formatDate(sunday)}: ${checked.size} ${Club.plural(checked.size, "учасник", "учасники", "учасників")}`);
    } catch (e) {
      status("run-status", "Не вдалося зберегти 😕 Перевірте, чи є у вас права адміна.", true);
    }
  }

  async function deleteRun() {
    const id = Club.runId(year, week);
    if (!confirm(`Видалити пробіжку ${Club.formatDate(sunday)}? Відмітки цієї неділі зникнуть.`)) return;
    const batch = db.batch();
    batch.delete(db.collection("runs").doc(id));
    batch.update(publicDoc(), new firebase.firestore.FieldPath("runs", id), FV.delete(), "updatedAt", FV.serverTimestamp());
    try {
      await batch.commit();
      runs.delete(id);
      renderWeekSelect();
      openRun();
      renderSummary();
      toast("Пробіжку видалено");
    } catch (e) {
      status("run-status", "Не вдалося видалити 😕", true);
    }
  }

  // ---------- Учасники: внески, нагороди, пробіг, вхід через Google ----------

  const season = () => Number(Kyiv.today().slice(0, 4));
  const premiumCol = () => db.collection("premium").doc(String(season())).collection("members");
  const ykCol = () => db.collection("yearKm").doc(String(season())).collection("members");
  const kmFmt = (n) => (Math.round(n * 10) / 10).toLocaleString("uk-UA", { maximumFractionDigits: 1 });
  let logins = []; // [{uid, email, displayName, nick, lastSeen, athleteId}]
  let ykDocs = new Map();
  let fees = new Map(); // athleteId → документ Premium поточного сезону
  let birthdays = new Map();
  let invites = new Map(); // пошта → {athleteId}: прив'язка наперед
  let openId = "";
  let filter = "all";

  async function loadPeople() {
    const map = (snap) => new Map(snap.docs.map((d) => [d.id, d.data()]));
    const failed = [];
    const read = async (label, query, apply) => {
      try {
        apply(await query.get());
      } catch (e) {
        failed.push(label);
      }
    };
    await Promise.all([
      read("входи", db.collection("logins"), (snap) => {
        logins = snap.docs
          .map((d) => ({ uid: d.id, ...d.data() }))
          .sort((a, b) => (b.lastSeen && a.lastSeen ? b.lastSeen.toMillis() - a.lastSeen.toMillis() : 0));
      }),
      read("пробіг", ykCol(), (s) => (ykDocs = map(s))),
      read("внески", premiumCol(), (s) => (fees = map(s))),
      read("дні народження", db.collection("birthdays"), (s) => (birthdays = map(s))),
      read("пошти", db.collection("invites"), (s) => (invites = map(s))),
    ]);
    status("ppl-status", failed.length ? `Не вдалося завантажити: ${failed.join(", ")} 😕 Перевірте, чи опубліковані нові правила Firestore.` : "", !!failed.length);
    renderPeople();
  }

  // Усе про одну людину для списку й картки
  function personInfo(a, counts) {
    const fee = fees.get(a.id);
    const km = ykDocs.get(a.id);
    const birthday = birthdays.get(a.id);
    const runsCount = counts.get(a.id) || 0;
    return {
      a,
      fee,
      km,
      birthday,
      runsCount,
      debt: Premium.debt(fee, season()),
      due: Premium.due(fee, { season: season(), runs: runsCount, km: km ? km.total : 0, birthday }),
      unchecked: !!km && km.total > 0 && !(km.verifiedKm !== undefined && Math.abs(km.verifiedKm - km.total) < 0.05),
      logins: logins.filter((l) => l.athleteId === a.id),
      // Пошти, вписані наперед, чиї власники ще не входили
      waiting: [...invites].filter(([email, v]) => v.athleteId === a.id && !logins.some((l) => l.athleteId && l.email.toLowerCase() === email)).map(([email]) => email),
    };
  }

  function renderPeople() {
    const counts = new Map();
    runs.forEach((r) => Club.seasonOf(r) === season() && r.present.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
    const all = athletes.map((a) => personInfo(a, counts));
    const debtors = all.filter((p) => p.debt.length);
    const dueCount = all.reduce((n, p) => n + p.due.length, 0);
    const unchecked = all.filter((p) => p.unchecked);
    const unlinked = logins.filter((l) => !l.athleteId);

    $("ppl-tiles").innerHTML = [["борг за внески", debtors.length], ["видати нагород", dueCount], ["км чекають ✓", unchecked.length], [`у Premium ${season()}`, all.filter((p) => p.fee).length]]
      .map(([l, v]) => `<div class="stat"><span class="stat__val">${v}</span><span class="stat__lbl">${l}</span></div>`)
      .join("");
    $("ppl-tab").textContent = unlinked.length ? `Учасники (${unlinked.length})` : "Учасники";
    $("ppl-filters").innerHTML = [["all", "Усі"], ["premium", "Premium"], ["debt", "Боржники"], ["due", "Видати"], ["km", "Км"]]
      .map(([k, l]) => `<button class="seg__btn${filter === k ? " is-active" : ""}" data-filter="${k}" type="button">${l}</button>`)
      .join("");

    renderNewLogins(unlinked);

    const q = $("ppl-search").value.trim().toLowerCase();
    const match = { all: () => true, premium: (p) => p.fee, debt: (p) => p.debt.length, due: (p) => p.due.length, km: (p) => p.unchecked }[filter];
    const list = all
      .filter((p) => match(p) && (!q || [p.a.name, ...p.logins.map((l) => l.email), ...p.waiting].some((t) => String(t).toLowerCase().includes(q))))
      .sort((x, y) => Number(y.a.active) - Number(x.a.active) || x.a.name.localeCompare(y.a.name, "uk"));
    $("ppl-list").innerHTML = list.length ? list.map(personRow).join("") : `<li class="muted">${athletes.length ? "Нікого не знайдено." : "Поки порожньо."}</li>`;
  }

  function personRow(p) {
    const { a } = p;
    const pill = p.debt.length
      ? `<span class="pill pill--bad">борг ${p.debt.length} міс.</span>`
      : p.due.length
        ? `<span class="pill pill--warn">${p.due[0].icon} видати</span>`
        : p.fee
          ? '<span class="pill pill--ok">сплачено</span>'
          : "";
    const meta = [`неділь ${p.runsCount}`, p.km ? `${kmFmt(p.km.total)} км${p.unchecked ? " (чекає ✓)" : ""}` : "", a.active ? "" : "вибув"].filter(Boolean).join(" · ");
    const open = openId === a.id;
    return `<li class="person${a.active ? "" : " is-inactive"}${open ? " is-open" : ""}">
      <button class="person__head" data-open="${a.id}" type="button" aria-expanded="${open}">
        <span><b>${escapeHtml(a.name)}</b><small>${meta}</small></span>${pill}
      </button>
      ${open ? personCard(p) : ""}
    </li>`;
  }

  function personCard(p) {
    const { a, fee } = p;
    const btn = (act, label, cls = "link", value = "") => `<button class="${cls}" type="button" data-act="${act}" data-id="${a.id}" data-value="${value}">${label}</button>`;

    let premium;
    if (!fee) {
      premium = `<p class="muted">Не в Premium ${season()}: внески й нагороди не рахуються.</p>${btn("join", "Додати в Premium", "btn btn--small")}`;
    } else {
      const months = Premium.SHORT.map((m, i) => {
        const n = i + 1;
        const cls = fee.paid.includes(n) ? " is-paid" : p.debt.includes(n) ? " is-debt" : n < fee.since ? " is-off" : "";
        return btn("pay", m, "month" + cls, n);
      }).join("");
      const since = Premium.MONTHS.map((m, i) => `<option value="${i + 1}"${fee.since === i + 1 ? " selected" : ""}>${m}</option>`).join("");
      const debt = p.debt.length ? `<p class="person__debt">⚠ Борг: ${Premium.monthList(p.debt)} (${p.debt.length * Premium.FEE} грн)</p>` : '<p class="person__ok">✓ Боргу немає</p>';
      const dueKeys = p.due.map((r) => r.key);
      const rewards = [...window.REWARDS.map((r) => ({ key: String(r.runs), name: `${r.name} (${r.runs})`, icon: r.icon })), ...Premium.GIFTS]
        .map((r) => {
          const given = fee.given.includes(r.key);
          const state = given ? "✓ видано" : dueKeys.includes(r.key) ? "чекає видачі" : "";
          return `<li class="${given ? "is-given" : dueKeys.includes(r.key) ? "is-due" : ""}"><span>${r.icon} ${escapeHtml(r.name)}<small>${state}</small></span>${btn("give", given ? "скасувати" : "видати", "link", r.key)}</li>`;
        })
        .join("");
      premium = `${debt}<p class="muted">Натисніть місяць, щоб відмітити оплату ${Premium.FEE} грн.</p><div class="months">${months}</div>
        <label class="person__since">Платить з <select data-since="${a.id}">${since}</select></label>
        <h3>Нагороди</h3>${p.debt.length && p.due.length ? '<p class="person__debt">Спершу внесок, потім нагорода.</p>' : ""}
        <ul class="person__rewards">${rewards}</ul>
        ${btn("leave", "прибрати з Premium", "link adm-danger")}`;
    }

    const km = p.km;
    const kmText = km
      ? `${kmFmt(km.total)} км (база ${kmFmt(km.base)} + додано ${kmFmt(km.added)}) · ${p.unchecked ? "не перевірено" : km.total ? "✅ підтверджено" : ""}`
      : "ще не вносив(ла)";

    const emails = p.logins.map((l) => `<p>✓ ${escapeHtml(l.email)} ${btn("unlink", "відв'язати", "link adm-danger", l.uid)}</p>`).join("");
    const waiting = p.waiting.map((e) => `<p>⏳ ${escapeHtml(e)} <small class="muted">чекає першого входу</small> ${btn("uninvite", "прибрати", "link adm-danger", escapeHtml(e))}</p>`).join("");
    const free = logins.filter((l) => !l.athleteId);
    const linker = p.logins.length || p.waiting.length
      ? ""
      : `<form class="person__mail" data-mail="${a.id}">
          <input type="email" name="email" list="mails-${a.id}" placeholder="пошта@gmail.com" aria-label="Пошта Google" autocomplete="off" autocapitalize="none" required>
          <datalist id="mails-${a.id}">${free.map((l) => `<option value="${escapeHtml(l.email)}"></option>`).join("")}</datalist>
          <button class="btn btn--small" type="submit">Прив'язати</button>
        </form>
        <p class="muted">Кабінет відкриється, коли людина увійде через Google з цієї пошти.</p>`;

    const bd = p.birthday ? `${String(p.birthday.d).padStart(2, "0")}.${String(p.birthday.m).padStart(2, "0")}` : "не вказано";

    return `<div class="person__body">
      <h3>Внески ${season()}</h3>${premium}
      <h3>Пробіг ${season()}</h3><p>${kmText}</p>
      <p class="person__acts">${p.unchecked ? btn("kmok", "✓ підтвердити") : ""}${btn("kmset", km ? "виправити" : "ввести")}</p>
      <h3>День народження</h3><p>${bd} ${btn("bday", "змінити")}</p>
      <h3>Вхід через Google</h3>${emails}${waiting}${linker}
      <p class="person__acts">${btn("rename", "змінити ім'я")}${btn("toggle", a.active ? "вибув із клубу" : "повернути в клуб")}</p>
    </div>`;
  }

  // Нові входи через Google, які ще ні до кого не прив'язані
  function renderNewLogins(unlinked) {
    $("ppl-new").hidden = !unlinked.length;
    $("ppl-new-count").textContent = unlinked.length;
    $("usr-list").innerHTML = unlinked
      .map((l) => {
        const when = l.lastSeen && l.lastSeen.toDate ? l.lastSeen.toDate().toLocaleDateString("uk-UA", { day: "numeric", month: "short" }) : "";
        const meta = [l.displayName, l.nick ? "нік у грі: " + l.nick : "", when ? "востаннє " + when : ""].filter(Boolean).map(escapeHtml).join(" · ");
        const guess = guessAthlete(l);
        const options = ['<option value="">Обрати учасника…</option>']
          .concat(athletes.map((a) => `<option value="${a.id}"${guess && guess.id === a.id ? " selected" : ""}>${escapeHtml(a.name)}${a.active ? "" : " (вибув)"}</option>`))
          .join("");
        return `<li class="adm-user">
          <div class="adm-user__who"><b>${escapeHtml(l.email)}</b><small>${meta}</small></div>
          <div class="adm-user__act"><select class="adm-user__select" data-pick="${l.uid}" aria-label="Учасник клубу">${options}</select><button class="btn btn--small" data-link="${l.uid}" type="button">Прив'язати</button></div>
        </li>`;
      })
      .join("");
  }

  async function writeAthlete(a) {
    const ref = db.collection("athletes").doc(a.id);
    const batch = db.batch();
    batch.set(ref, { name: a.name, persona: a.persona, emoji: a.emoji, active: a.active, updatedAt: FV.serverTimestamp() });
    batch.set(publicDoc(), { athletes: { [a.id]: publicAthlete(a) }, updatedAt: FV.serverTimestamp() }, { merge: true });
    await batch.commit();
    const i = athletes.findIndex((x) => x.id === a.id);
    if (i < 0) athletes.push(a);
    else athletes[i] = a;
    athletes.sort((x, y) => x.name.localeCompare(y.name, "uk"));
    renderPeople();
    renderChecklist();
    renderSummary();
  }

  async function addAthlete(name) {
    const clean = name.trim().replace(/\s+/g, " ");
    if (clean.length < 2) return;
    if (athletes.some((a) => a.name.toLowerCase() === clean.toLowerCase())) return status("ath-status", "Такий атлет уже є", true);
    const p = Club.pickPersona(athletes.map((a) => a.persona));
    const a = { id: db.collection("athletes").doc().id, name: clean, persona: p.persona, emoji: p.emoji, active: true };
    try {
      await writeAthlete(a);
      status("ath-status", `✓ Додано: ${clean} (${p.emoji} ${p.persona})`);
      $("ath-name").value = "";
    } catch (e) {
      status("ath-status", "Не вдалося додати 😕", true);
    }
  }

  const words = (s) => String(s || "").toLowerCase().split(/[^a-zа-яіїєґ']+/i).filter((w) => w.length > 1);

  // Підказка: атлет, чиє ім'я найбільше збігається з іменем у Google чи з ніком у грі
  function guessAthlete(l) {
    const mine = new Set([...words(l.displayName), ...words(l.nick)]);
    let best = null, bestScore = 0;
    athletes.forEach((a) => {
      const score = words(a.name).filter((w) => mine.has(w)).length;
      if (score > bestScore) { best = a; bestScore = score; }
    });
    return best;
  }

  async function linkUser(uid, athleteId) {
    const ref = db.collection("logins").doc(uid);
    const stamp = FV.serverTimestamp();
    await ref.update(athleteId ? { athleteId, linkedAt: stamp, linkedBy: user.email } : { athleteId: FV.delete(), linkedAt: FV.delete(), linkedBy: FV.delete() });
    const l = logins.find((x) => x.uid === uid);
    if (l) l.athleteId = athleteId || "";
    toast(athleteId ? "✓ Пошту прив'язано" : "Прив'язку знято");
  }

  // Пошта з картки атлета: якщо людина вже входила — прив'язуємо одразу, інакше лишаємо запрошення
  async function addMail(athleteId, raw) {
    const email = raw.trim().toLowerCase();
    if (!/^[^\s@\/]+@[^\s@\/]+\.[^\s@\/]+$/.test(email)) return toast("Перевірте пошту");
    const nameOf = (id) => (athletes.find((a) => a.id === id) || {}).name || "іншого учасника";
    const login = logins.find((l) => l.email.toLowerCase() === email);
    const other = (login && login.athleteId) || (invites.get(email) || {}).athleteId;
    if (other && other !== athleteId && !confirm(`Ця пошта вже записана за: ${nameOf(other)}. Переписати?`)) return;
    if (login) {
      if (invites.has(email)) await removeInvite(email);
      return linkUser(login.uid, athleteId);
    }
    const next = { athleteId, by: user.email, at: FV.serverTimestamp() };
    await db.collection("invites").doc(email).set(next);
    invites.set(email, next);
    toast("✓ Пошту записано");
  }

  async function removeInvite(email) {
    await db.collection("invites").doc(email).delete();
    invites.delete(email);
  }

  // Відв'язати: прибираємо й запрошення, інакше кабінет прив'яжеться знову сам
  async function unlinkUser(uid) {
    const email = ((logins.find((x) => x.uid === uid) || {}).email || "").toLowerCase();
    if (invites.has(email)) await removeInvite(email);
    await linkUser(uid, null);
  }

  async function saveFee(id, change) {
    const cur = fees.get(id);
    const next = { since: 1, paid: [], given: [], ...cur, ...change, updatedBy: user.email, updatedAt: FV.serverTimestamp() };
    await premiumCol().doc(id).set(next);
    fees.set(id, next);
  }

  const toggled = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // Дії в картці учасника
  const ACTIONS = {
    join: (id) => saveFee(id, { since: Number(Kyiv.today().slice(5, 7)) }),
    async leave(id) {
      if (!confirm("Прибрати з Premium? Відмітки про внески й видані нагороди за цей сезон зітруться.")) return;
      await premiumCol().doc(id).delete();
      fees.delete(id);
    },
    pay: (id, v) => saveFee(id, { paid: toggled(fees.get(id).paid, Number(v)).sort((a, b) => a - b) }),
    give: (id, v) => saveFee(id, { given: toggled(fees.get(id).given, v) }),
    async kmok(id) {
      const total = ykDocs.get(id).total;
      await ykCol().doc(id).update({ verifiedKm: total, verifiedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
      ykDocs.set(id, { ...ykDocs.get(id), verifiedKm: total });
    },
    async kmset(id) {
      const d = ykDocs.get(id);
      const raw = window.prompt("Пробіг з початку року, км (замінить усі додавання й зніме підтвердження):", d ? String(d.total) : "");
      if (raw === null) return;
      const v = Math.round(Number(raw.replace(",", ".")) * 10) / 10;
      if (!(v >= 0) || v > 30000) return toast("Введіть цифру в кілометрах");
      const next = { base: v, added: 0, total: v, log: [], updatedAt: FV.serverTimestamp() };
      await ykCol().doc(id).set(next);
      ykDocs.set(id, next);
    },
    async bday(id) {
      const b = birthdays.get(id);
      const raw = window.prompt("День народження, день і місяць (напр. 05.03):", b ? `${b.d}.${b.m}` : "");
      if (raw === null) return;
      const [d, m] = raw.split(/[.\/ ]+/).map(Number);
      if (!(Number.isInteger(d) && d >= 1 && d <= 31 && Number.isInteger(m) && m >= 1 && m <= 12)) return toast("Формат: 05.03");
      const next = { d, m, updatedAt: FV.serverTimestamp() };
      await db.collection("birthdays").doc(id).set(next);
      birthdays.set(id, next);
    },
    unlink: (id, uid) => unlinkUser(uid),
    uninvite: (id, email) => removeInvite(email),
    async rename(id) {
      const a = athletes.find((x) => x.id === id);
      const name = prompt("Прізвище та ім'я:", a.name);
      if (!name || name.trim().length < 2) return;
      await writeAthlete({ ...a, name: name.trim().replace(/\s+/g, " ") });
    },
    async toggle(id) {
      const a = athletes.find((x) => x.id === id);
      await writeAthlete({ ...a, active: !a.active });
    },
  };

  async function act(fn) {
    try {
      await fn();
    } catch (e) {
      toast("Не вдалося зберегти 😕");
    }
    renderPeople();
  }

  // ---------- Новорічний забіг 1 січня: заявки з застосунку (js/newyear.js) ----------
  // nyRun/{рік}/regs/{id}: дані учасника (лише читання) + поля адміна paid, paidAt, bib, kit, note.
  // Стартовий номер видається при першій позначці «Оплачено» з лічильника nyRun/{рік} (n27 → 1, 2…; n10 → 101, 102…).

  const NY_YEAR = 2027;
  const NY_PRICE = { medal: 500, base: 250 };
  const NY_PKG = { medal: "з медаллю", base: "без медалі" };
  const nyMeta = () => db.collection("nyRun").doc(String(NY_YEAR));
  const nyCol = () => nyMeta().collection("regs");
  // Публічна картка учасника для списку «Хто біжить» у застосунку: лише ім'я, дистанція, пакет, онлайн, оплата
  const nyRunners = () => nyMeta().collection("runners");
  const nyPublic = (r) => ({ name: r.name, dist: r.dist, pkg: r.pkg, online: !!r.online, paid: !!r.paid, ...(r.createdAt ? { createdAt: r.createdAt } : {}) });
  const nyBib = (n) => (n < 100 ? String(n).padStart(3, "0") : String(n));
  const nyStamp = () => ({ updatedBy: user.email, updatedAt: FV.serverTimestamp() });
  let nyRegs = [];

  // Вік на день забігу (1 січня)
  function nyAge(birth) {
    const p = String(birth || "").split("-").map(Number);
    if (p.length !== 3 || !p[0]) return "";
    return NY_YEAR - p[0] - (p[1] > 1 || p[2] > 1 ? 1 : 0);
  }

  async function loadNy() {
    status("ny-adm-status", "Завантажую…");
    try {
      const snap = await nyCol().get();
      const ms = (r) => (r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0);
      nyRegs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a) - ms(b));
      status("ny-adm-status", "");
      renderNy();
      nySyncRunners();
    } catch (e) {
      status("ny-adm-status", "Не вдалося завантажити заявки 😕", true);
    }
  }

  // Публічний список вирівнюємо із заявками: дописуємо картки заявкам без картки (зокрема зі старих версій
  // застосунку), оновлюємо розбіжності, прибираємо картки видалених заявок. Пишемо лише те, що відрізняється.
  async function nySyncRunners() {
    try {
      const snap = await nyRunners().get();
      const have = new Map(snap.docs.map((d) => [d.id, d.data()]));
      const batch = db.batch();
      let n = 0;
      nyRegs.forEach((r) => {
        const want = nyPublic(r);
        const cur = have.get(r.id);
        const same = cur && ["name", "dist", "pkg", "online", "paid"].every((k) => (k === "online" || k === "paid" ? !!cur[k] === want[k] : cur[k] === want[k]));
        if (!same) {
          batch.set(nyRunners().doc(r.id), want);
          n++;
        }
        have.delete(r.id);
      });
      have.forEach((_, id) => {
        batch.delete(nyRunners().doc(id));
        n++;
      });
      if (n) await batch.commit();
    } catch (e) {
      status("ny-adm-status", "Список «Хто біжить» у застосунку не оновився 😕 Перевірте права адміна (правила Firestore).", true);
    }
  }

  function renderNySummary() {
    const paid = nyRegs.filter((r) => r.paid);
    const sum = paid.reduce((s, r) => s + (NY_PRICE[r.pkg] || 0), 0);
    const tiles = [
      ["Заявок", nyRegs.length],
      ["27 км", nyRegs.filter((r) => r.dist === "27").length],
      ["10 км", nyRegs.filter((r) => r.dist === "10").length],
      ["З медаллю", nyRegs.filter((r) => r.pkg === "medal").length],
      ["Онлайн", nyRegs.filter((r) => r.online).length],
      ["Оплачено", paid.length],
      ["Очікують оплату", nyRegs.length - paid.length],
      ["Сума оплат", `${sum.toLocaleString("uk-UA")} грн`],
      ["Пакетів видано", nyRegs.filter((r) => r.kit).length],
    ];
    $("ny-adm-summary").innerHTML = tiles
      .map(([l, v]) => `<div class="stat"><span class="stat__val">${v}</span><span class="stat__lbl">${l}</span></div>`)
      .join("");
  }

  function nyRow(r) {
    const when = r.createdAt && r.createdAt.toDate ? r.createdAt.toDate().toLocaleDateString("uk-UA", { day: "numeric", month: "short" }) : "";
    const age = nyAge(r.birth);
    const tel = String(r.phone).replace(/[^0-9+]/g, "");
    return `<li class="ny-reg ny-reg--${r.dist}${r.paid ? " is-paid" : ""}">
      <div class="ny-reg__top">
        <b>${escapeHtml(r.name)}</b>
        ${r.bib ? `<span class="ny-reg__bib">№ ${nyBib(r.bib)}</span>` : ""}
      </div>
      <div class="ny-reg__tags">
        <span class="ny-reg__dist">${r.dist} км</span>
        ${r.online ? `<span class="ny-reg__online">🌐 онлайн</span>` : ""}
        <span>${NY_PKG[r.pkg] || r.pkg} · ${NY_PRICE[r.pkg] || "?"} грн</span>
        <span class="${r.paid ? "ny-reg__ok" : "ny-reg__wait"}">${r.paid ? "✅ оплачено" : "⏳ очікує оплату"}</span>
        ${r.kit ? `<span class="ny-reg__ok">🎒 пакет видано</span>` : ""}
      </div>
      <div class="ny-reg__meta">
        <a href="tel:${escapeHtml(tel)}">${escapeHtml(r.phone)}</a>
        <span>🎂 ${escapeHtml(r.birth || "")}${age !== "" ? ` (${age})` : ""}</span>
        <span>🆘 ${escapeHtml(r.sos || "")}</span>
        ${r.social ? `<span>${escapeHtml(r.social)}</span>` : ""}
        ${when ? `<span>заявка ${when}</span>` : ""}
      </div>
      ${r.online ? `<p class="ny-reg__note">📦 Медаль Новою поштою: ${escapeHtml(r.post || "адресу не вказано")}</p>` : ""}
      <p class="ny-reg__comment">Коментар до оплати: ${escapeHtml(`${r.name}, ${r.dist} км, ${NY_PKG[r.pkg] || ""}${r.online ? ", онлайн" : ""}`)}</p>
      ${r.note ? `<p class="ny-reg__note">📝 ${escapeHtml(r.note)}</p>` : ""}
      <div class="ny-reg__acts">
        <label class="ny-reg__check"><input type="checkbox" data-ny-paid="${r.id}"${r.paid ? " checked" : ""}> Оплачено</label>
        <label class="ny-reg__check"><input type="checkbox" data-ny-kit="${r.id}"${r.kit ? " checked" : ""}> Пакет видано</label>
        <button class="link" data-ny-bib="${r.id}" type="button">${r.bib ? "змінити №" : "задати №"}</button>
        <button class="link" data-ny-note="${r.id}" type="button">нотатка</button>
        <button class="link adm-danger" data-ny-del="${r.id}" type="button">видалити</button>
      </div>
    </li>`;
  }

  function renderNy() {
    renderNySummary();
    const q = $("ny-adm-search").value.trim().toLowerCase();
    const dist = $("ny-adm-dist").value;
    const pay = $("ny-adm-pay").value;
    const rows = nyRegs.filter(
      (r) =>
        (!dist || r.dist === dist) &&
        (!pay || (pay === "yes") === !!r.paid) &&
        (!q || [r.name, r.phone, r.social, r.note, r.sos, r.post, r.online ? "онлайн" : ""].join(" ").toLowerCase().includes(q))
    );
    $("ny-adm-list").innerHTML = rows.length
      ? rows.map(nyRow).join("")
      : `<li class="adm-athlete is-inactive"><div><b>${nyRegs.length ? "Нікого за цим фільтром" : "Заявок ще немає"}</b></div></li>`;
  }

  // «Оплачено»: якщо номера ще немає, беремо наступний з лічильника тієї самої дистанції (у транзакції,
  // щоб два адміни одночасно не видали однаковий номер). Зняти позначку — номер лишається за учасником.
  async function nySetPaid(id, paid) {
    const ref = nyCol().doc(id);
    const pub = nyRunners().doc(id);
    if (!paid) {
      const r = nyRegs.find((x) => x.id === id) || {};
      const b = db.batch();
      b.update(ref, { paid: false, paidAt: null, ...nyStamp() });
      b.set(pub, nyPublic({ ...r, paid: false }));
      await b.commit();
      return null;
    }
    let bib = null;
    await db.runTransaction(async (tx) => {
      const meta = await tx.get(nyMeta());
      const cur = await tx.get(ref);
      const r = cur.data();
      const m = meta.exists ? meta.data() : {};
      const upd = { paid: true, paidAt: FV.serverTimestamp(), ...nyStamp() };
      bib = r.bib || null;
      if (!bib) {
        const key = r.dist === "27" ? "n27" : "n10";
        const next = (m[key] || 0) + 1;
        bib = r.dist === "27" ? next : 100 + next;
        tx.set(nyMeta(), { n27: m.n27 || 0, n10: m.n10 || 0, [key]: next, updatedAt: FV.serverTimestamp() });
        upd.bib = bib;
      }
      tx.update(ref, upd);
      tx.set(pub, nyPublic({ ...r, paid: true }));
    });
    return bib;
  }

  $("ny-adm-list").addEventListener("change", async (e) => {
    const paid = e.target.closest("[data-ny-paid]");
    const kit = e.target.closest("[data-ny-kit]");
    if (!paid && !kit) return;
    e.target.disabled = true;
    try {
      if (paid) {
        const bib = await nySetPaid(paid.dataset.nyPaid, paid.checked);
        toast(paid.checked ? `✓ Оплачено${bib ? ` · № ${nyBib(bib)}` : ""}` : "Позначку оплати знято");
      } else {
        await nyCol().doc(kit.dataset.nyKit).update({ kit: kit.checked, ...nyStamp() });
        toast(kit.checked ? "✓ Пакет видано" : "Позначку пакета знято");
      }
      await loadNy();
    } catch (err) {
      e.target.checked = !e.target.checked;
      e.target.disabled = false;
      status("ny-adm-status", "Не вдалося зберегти 😕 Перевірте інтернет і права адміна.", true);
    }
  });

  $("ny-adm-list").addEventListener("click", async (e) => {
    const bibBtn = e.target.closest("[data-ny-bib]");
    const noteBtn = e.target.closest("[data-ny-note]");
    const delBtn = e.target.closest("[data-ny-del]");
    const id = (bibBtn || noteBtn || delBtn || {}).dataset;
    if (!id) return;
    const r = nyRegs.find((x) => x.id === (id.nyBib || id.nyNote || id.nyDel));
    if (!r) return;
    try {
      if (bibBtn) {
        const raw = window.prompt(`Стартовий номер для «${r.name}» (порожньо — без номера):`, r.bib ? String(r.bib) : "");
        if (raw === null) return;
        const n = raw.trim() === "" ? null : Number(raw.trim());
        if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= 999)) return status("ny-adm-status", "Номер — ціле число від 1 до 999", true);
        const dup = n !== null && nyRegs.find((x) => x.id !== r.id && x.bib === n);
        if (dup && !window.confirm(`№ ${nyBib(n)} вже має «${dup.name}». Все одно призначити?`)) return;
        await nyCol().doc(r.id).update({ bib: n, ...nyStamp() });
        toast(n === null ? "Номер знято" : `✓ № ${nyBib(n)}`);
      } else if (noteBtn) {
        const raw = window.prompt(`Нотатка про «${r.name}» (до 200 символів, бачать лише адміни):`, r.note || "");
        if (raw === null) return;
        await nyCol().doc(r.id).update({ note: raw.trim().slice(0, 200), ...nyStamp() });
        toast("✓ Нотатку збережено");
      } else {
        if (!window.confirm(`Видалити заявку «${r.name}, ${r.dist} км»? Цю дію не можна скасувати.`)) return;
        const b = db.batch();
        b.delete(nyRunners().doc(r.id));
        b.delete(nyCol().doc(r.id));
        await b.commit();
        toast("Заявку видалено");
      }
      await loadNy();
    } catch (err) {
      status("ny-adm-status", "Не вдалося зберегти 😕", true);
    }
  });

  ["ny-adm-search", "ny-adm-dist", "ny-adm-pay"].forEach((idName) => $(idName).addEventListener("input", renderNy));

  // ---------- Промокоди (лише власник) ----------

  function newCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const part = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    return `TR-${part.slice(0, 4)}-${part.slice(4)}`;
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      prompt("Скопіюйте вручну:", text);
      return false;
    }
  }

  async function loadCodes() {
    try {
      const snap = await db.collection("codes").get();
      const unused = snap.docs.filter((d) => !d.data().used).map((d) => d.id).sort();
      $("code-summary").textContent = `Усього: ${snap.size}, використано: ${snap.size - unused.length}, вільних: ${unused.length}`;
      $("code-list").innerHTML = unused.map((c) => `<li><span>${c}</span><button class="btn btn--small" data-code="${c}" type="button">Копіювати</button></li>`).join("");
    } catch (e) {
      $("code-summary").textContent = "Немає доступу до промокодів.";
    }
  }

  async function generateCodes() {
    const n = Math.max(1, Math.min(50, Number($("code-count").value) || 10));
    const batch = db.batch();
    for (let i = 0; i < n; i++) batch.set(db.collection("codes").doc(newCode()), { used: false, createdAt: FV.serverTimestamp() });
    try {
      await batch.commit();
      status("code-status", `✓ Створено кодів: ${n}`);
      loadCodes();
    } catch (e) {
      status("code-status", "Немає прав на промокоди.", true);
    }
  }

  // ---------- Файл відвідуваності (CSV) ----------

  // Клітинка CSV; текст, схожий на формулу, Excel не має виконувати
  function csvCell(v) {
    let t = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }

  // Сезон вибраної неділі: атлети × відмічені неділі (1 — був), унизу кілометри й кількість людей
  function seasonCsv(season) {
    const pub = { athletes: {}, runs: {} };
    athletes.forEach((a) => (pub.athletes[a.id] = publicAthlete(a)));
    runs.forEach((r, id) => (pub.runs[id] = publicRun(r)));
    const list = Club.stats(Club.season(pub, season)).runs;
    const present = list.map((r) => new Set(r.present));
    const rows = [["№", "ПІБ атлета", "Пробіжок клубу", "Був", "%", ...list.map((r) => `${r.date.slice(8)}.${r.date.slice(5, 7)}.${r.date.slice(0, 4)}`)]];
    athletes
      .filter((a) => a.active || present.some((p) => p.has(a.id)))
      .forEach((a, i) => {
        const marks = present.map((p) => (p.has(a.id) ? 1 : 0));
        const fact = marks.filter(Boolean).length;
        rows.push([i + 1, a.name, list.length, fact, list.length ? Math.round((fact / list.length) * 100) : 0, ...marks]);
      });
    rows.push(["", "Кілометри пробіжки", "", "", "", ...list.map((r) => (r.km === null ? "" : String(r.km).replace(".", ",")))]);
    rows.push(["", "Учасників", "", "", "", ...list.map((r) => r.count)]);
    // BOM і «;» — щоб український Excel одразу показав колонки й кирилицю
    return { count: list.length, text: "\ufeff" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") };
  }

  async function downloadCsv() {
    const season = Number(sunday.slice(0, 4));
    const { count, text } = seasonCsv(season);
    if (!count) return status("csv-status", `У сезоні ${season} ще немає відмічених неділь.`, true);
    const name = `titan-nedili-${season}.csv`;
    const file = new File([text], name, { type: "text/csv" });
    // На телефоні зручніше «Поділитися» (зберегти у Файли, надіслати); на комп'ютері — звичайне завантаження
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return status("csv-status", "");
      } catch (e) {
        if (e.name === "AbortError") return;
      }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    status("csv-status", `✓ ${name}: неділь ${count}`);
  }


  // ---------- Події ----------

  $("adm-signin").addEventListener("click", () => (STANDALONE && CLIENT_ID ? redirectSignIn() : signIn()));
  $("adm-inapp-copy").addEventListener("click", async () => {
    if (await copy(location.href.split("#")[0])) toast("Посилання скопійовано — встав у Safari або Chrome");
  });
  $("adm-logout").addEventListener("click", () => {
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    auth.signOut();
  });

  $("adm-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pane]");
    if (!btn) return;
    $("adm-tabs").querySelectorAll(".seg__btn").forEach((b) => b.classList.toggle("is-active", b === btn));
    ["runs", "people", "newyear", "codes"].forEach((p) => ($("pane-" + p).hidden = p !== btn.dataset.pane));
    if (btn.dataset.pane === "people") loadPeople();
    if (btn.dataset.pane === "newyear") loadNy();
    if (btn.dataset.pane === "codes") loadCodes();
  });

  $("run-week").addEventListener("change", () => pickSunday($("run-week").value));
  const step = (n) => {
    const list = passedSundays(); // від найновішої
    const next = list[list.indexOf(sunday) + n];
    if (next) pickSunday(next);
  };
  $("run-prev").addEventListener("click", () => step(1));
  $("run-next").addEventListener("click", () => step(-1));
  $("run-list").addEventListener("change", (e) => {
    const box = e.target.closest("[data-id]");
    if (!box) return;
    box.checked ? checked.add(box.dataset.id) : checked.delete(box.dataset.id);
    $("run-count").textContent = `${checked.size} з ${$("run-list").querySelectorAll("[data-id]").length}`;
  });
  $("run-all").addEventListener("click", () => {
    athletes.filter((a) => a.active).forEach((a) => checked.add(a.id));
    renderChecklist();
  });
  $("run-none").addEventListener("click", () => {
    checked.clear();
    renderChecklist();
  });
  $("run-save").addEventListener("click", saveRun);
  $("run-delete").addEventListener("click", deleteRun);

  $("ath-form").addEventListener("submit", (e) => {
    e.preventDefault();
    addAthlete($("ath-name").value);
  });
  $("ppl-search").addEventListener("input", renderPeople);
  $("ppl-filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    filter = b.dataset.filter;
    renderPeople();
  });
  $("ppl-list").addEventListener("click", (e) => {
    const head = e.target.closest("[data-open]");
    if (head) {
      openId = openId === head.dataset.open ? "" : head.dataset.open;
      return renderPeople();
    }
    const b = e.target.closest("[data-act]");
    if (b) act(() => ACTIONS[b.dataset.act](b.dataset.id, b.dataset.value));
  });
  $("ppl-list").addEventListener("change", (e) => {
    const sel = e.target.closest("[data-since]");
    if (sel) act(() => saveFee(sel.dataset.since, { since: Number(sel.value) }));
  });
  $("ppl-list").addEventListener("submit", (e) => {
    const form = e.target.closest("[data-mail]");
    if (!form) return;
    e.preventDefault();
    act(() => addMail(form.dataset.mail, form.elements.email.value));
  });
  $("usr-list").addEventListener("click", (e) => {
    const link = e.target.closest("[data-link]");
    if (!link) return;
    const pick = $("usr-list").querySelector(`[data-pick="${link.dataset.link}"]`);
    if (!pick.value) return toast("Спершу оберіть учасника клубу");
    act(() => linkUser(link.dataset.link, pick.value));
  });

  $("code-generate").addEventListener("click", generateCodes);
  $("code-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-code]");
    if (b && (await copy(b.dataset.code))) b.textContent = "✓";
  });

  $("csv-download").addEventListener("click", downloadCsv);

  (async function start() {
    if (!cfg.firebase) return status("adm-login-status", "Firebase не налаштовано", true);
    try {
      await initFirebase();
    } catch (e) {
      return status("adm-login-status", "Не вдалося завантажити Firebase 😕", true);
    }
    auth.getRedirectResult().catch(() => {});
    await finishRedirectSignIn();
    auth.onAuthStateChanged(onUser);
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    $("adm-install").hidden = STANDALONE || !isIOS || IN_APP;
    $("adm-inapp").hidden = !IN_APP;
    $("adm-inapp-url").textContent = location.href.split("#")[0];
    if (CLIENT_ID && STANDALONE) {
      $("adm-signin").textContent = "Увійти з Google";
    } else if (CLIENT_ID) {
      try {
        await setupGis();
      } catch (e) {
        status("adm-login-status", "Не вдалося завантажити кнопку Google — спробую звичайний вхід.");
      }
    }
  })();
})();
