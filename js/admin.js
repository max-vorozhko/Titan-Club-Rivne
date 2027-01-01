// Адмінка клубу (admin.html): вхід через Google, відвідуваність недільних пробіжок, атлети,
// промокоди (лише власник) і вивантаження в Google-таблицю.
// Права перевіряє не ця сторінка, а правила Firestore (колекція admins/{email}).
(function () {
  const $ = (id) => document.getElementById(id);
  const cfg = window.TITAN_CONFIG || {};
  const SDK_VERSION = "11.10.0";
  const SDK = ["app", "auth", "firestore"].map((m) => `https://cdn.jsdelivr.net/npm/firebase@${SDK_VERSION}/firebase-${m}-compat.js`);
  const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
  const SHEET = Object.assign({ id: "", tab: "Аркуш1", kmTab: "Кілометри" }, cfg.attendanceSheet);
  const FIRST_WEEK_COL = 5; // колонка F: тиждень 1 (A №, B ПІБ, C теоретично, D фактично, E %)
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
    sheetsToken = null;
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
    renderAthletes();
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
      : '<li class="muted">Ще немає атлетів. Додайте їх у вкладці «Атлети» або імпортуйте з таблиці.</li>';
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

  // ---------- Атлети ----------

  function renderAthletes() {
    const counts = new Map();
    const season = Number(Kyiv.today().slice(0, 4));
    runs.forEach((r) => Club.seasonOf(r) === season && r.present.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
    $("ath-list").innerHTML = athletes.length
      ? athletes
          .map(
            (a) => `<li class="adm-athlete${a.active ? "" : " is-inactive"}">
              <div>
                <b>${escapeHtml(a.name)}</b>
                <small>${escapeHtml(a.emoji)} ${escapeHtml(a.persona)} · пробіжок ${season}: ${counts.get(a.id) || 0}${a.active ? "" : " · вибув"}</small>
              </div>
              <span class="adm-athlete__acts">
                <button class="link" data-rename="${a.id}" type="button">змінити</button>
                <button class="link" data-toggle="${a.id}" type="button">${a.active ? "вибув" : "повернути"}</button>
              </span>
            </li>`
          )
          .join("")
      : '<li class="muted">Поки порожньо.</li>';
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
    renderAthletes();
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

  // ---------- Входи через Google: прив'язка пошти до атлета ----------

  let logins = []; // [{uid, email, displayName, nick, lastSeen, athleteId}]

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

  async function loadUsers() {
    try {
      const snap = await db.collection("logins").get();
      logins = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .sort((a, b) => (b.lastSeen && a.lastSeen ? b.lastSeen.toMillis() - a.lastSeen.toMillis() : 0));
      renderUsers();
    } catch (e) {
      status("usr-status", "Не вдалося завантажити список 😕", true);
    }
  }

  function renderUsers() {
    const q = $("usr-search").value.trim().toLowerCase();
    const unlinked = logins.filter((l) => !l.athleteId).length;
    $("usr-tab").textContent = unlinked ? `Входи (${unlinked})` : "Входи";
    const byId = new Map(athletes.map((a) => [a.id, a]));
    const list = logins.filter((l) => !q || [l.email, l.displayName, l.nick].some((t) => String(t || "").toLowerCase().includes(q)));
    $("usr-list").innerHTML = list.length
      ? list
          .map((l) => {
            const when = l.lastSeen && l.lastSeen.toDate ? l.lastSeen.toDate().toLocaleDateString("uk-UA", { day: "numeric", month: "short" }) : "";
            const meta = [l.displayName, l.nick ? "нік у грі: " + l.nick : "", when ? "востаннє " + when : ""].filter(Boolean).map(escapeHtml).join(" · ");
            const linked = l.athleteId ? byId.get(l.athleteId) : null;
            let action;
            if (l.athleteId) {
              action = `<span class="adm-user__linked">✓ ${escapeHtml(linked ? linked.name : "атлет видалений")}</span><button class="link adm-danger" data-unlink="${l.uid}" type="button">відв'язати</button>`;
            } else {
              const guess = guessAthlete(l);
              const options = ['<option value="">Обрати учасника…</option>']
                .concat(athletes.map((a) => `<option value="${a.id}"${guess && guess.id === a.id ? " selected" : ""}>${escapeHtml(a.name)}${a.active ? "" : " (вибув)"}</option>`))
                .join("");
              action = `<select class="adm-user__select" data-pick="${l.uid}" aria-label="Учасник клубу">${options}</select><button class="btn btn--small" data-link="${l.uid}" type="button">Прив'язати</button>`;
            }
            return `<li class="adm-user${l.athleteId ? " is-linked" : ""}">
              <div class="adm-user__who"><b>${escapeHtml(l.email)}</b><small>${meta}</small></div>
              <div class="adm-user__act">${action}</div>
            </li>`;
          })
          .join("")
      : '<li class="muted">Поки ніхто не входив через Google.</li>';
  }

  async function linkUser(uid, athleteId) {
    const ref = db.collection("logins").doc(uid);
    const stamp = FV.serverTimestamp();
    try {
      await ref.update(athleteId ? { athleteId, linkedAt: stamp, linkedBy: user.email } : { athleteId: FV.delete(), linkedAt: FV.delete(), linkedBy: FV.delete() });
      const l = logins.find((x) => x.uid === uid);
      if (l) l.athleteId = athleteId || "";
      status("usr-status", athleteId ? "✓ Прив'язано. Учасник побачить справжні імена, коли відкриє «Клуб»." : "Прив'язку знято");
      renderUsers();
    } catch (e) {
      status("usr-status", "Не вдалося зберегти 😕", true);
    }
  }

  // ---------- Пробіг за рік (Titan Premium) ----------

  const ykYear = () => Number(Kyiv.today().slice(0, 4));
  const ykCol = () => db.collection("yearKm").doc(String(ykYear())).collection("members");
  let ykDocs = new Map();
  const kmFmt = (n) => (Math.round(n * 10) / 10).toLocaleString("uk-UA", { maximumFractionDigits: 1 });

  async function loadYearKm() {
    $("yk-adm-year").textContent = ykYear();
    try {
      const snap = await ykCol().get();
      ykDocs = new Map(snap.docs.map((d) => [d.id, d.data()]));
      renderYearKm();
    } catch (e) {
      status("yk-adm-status", "Не вдалося завантажити 😕", true);
    }
  }

  function renderYearKm() {
    const rows = athletes
      .filter((a) => a.active || ykDocs.has(a.id))
      .map((a) => ({ a, d: ykDocs.get(a.id) }))
      .sort((x, y) => (y.d ? y.d.total : -1) - (x.d ? x.d.total : -1));
    $("yk-adm-list").innerHTML = rows
      .map(({ a, d }) => {
        if (!d) return `<li class="adm-athlete is-inactive"><div><b>${escapeHtml(a.name)}</b><small>не вносив(ла)</small></div><div class="adm-athlete__acts"><button class="link" data-yk-set="${a.id}" type="button">ввести</button></div></li>`;
        const ok = d.verifiedKm !== undefined && Math.abs(d.verifiedKm - d.total) < 0.05;
        const when = d.updatedAt && d.updatedAt.toDate ? d.updatedAt.toDate().toLocaleDateString("uk-UA", { day: "numeric", month: "short" }) : "";
        const state = ok ? "✅ підтверджено" : d.verifiedKm !== undefined ? `⏳ підтверджено ${kmFmt(d.verifiedKm)} км, змінено` : "не перевірено";
        return `<li class="adm-athlete">
          <div><b>${escapeHtml(a.name)}</b><small>${kmFmt(d.total)} км (база ${kmFmt(d.base)} + додано ${kmFmt(d.added)}) · ${state}${when ? " · оновлено " + when : ""}</small></div>
          <div class="adm-athlete__acts">${ok ? "" : `<button class="link" data-yk-ok="${a.id}" type="button">✓ підтвердити</button>`}<button class="link" data-yk-set="${a.id}" type="button">виправити</button></div>
        </li>`;
      })
      .join("");
  }

  $("yk-adm-list").addEventListener("click", async (e) => {
    const ok = e.target.closest("[data-yk-ok]");
    const set = e.target.closest("[data-yk-set]");
    try {
      if (ok) {
        const id = ok.dataset.ykOk;
        const d = ykDocs.get(id);
        await ykCol().doc(id).update({ verifiedKm: d.total, verifiedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() });
        status("yk-adm-status", "✓ Підтверджено");
      } else if (set) {
        const id = set.dataset.ykSet;
        const d = ykDocs.get(id);
        const raw = window.prompt("Пробіг з початку року, км (замінить усі додавання й зніме підтвердження):", d ? String(d.total) : "");
        if (raw === null) return;
        const v = Math.round(Number(raw.replace(",", ".")) * 10) / 10;
        if (!(v >= 0) || v > 30000) return status("yk-adm-status", "Введи цифру в кілометрах", true);
        await ykCol().doc(id).set({ base: v, added: 0, total: v, log: [], updatedAt: FV.serverTimestamp() });
        status("yk-adm-status", "✓ Збережено");
      } else return;
      loadYearKm();
    } catch (err) {
      status("yk-adm-status", "Не вдалося зберегти 😕", true);
    }
  });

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

  // ---------- Google-таблиця ----------

  // Доступ до таблиць просимо лише тут, а не під час входу. Токен живе ~1 годину, тримаємо в пам'яті.
  let sheetsToken = null;
  async function getSheetsToken() {
    if (sheetsToken && sheetsToken.until > Date.now()) return sheetsToken.value;
    if (CLIENT_ID && window.google && google.accounts && google.accounts.oauth2) {
      // Вікно Google відкривається синхронно від натискання кнопки, тож Safari його не блокує
      const res = await new Promise((resolve, reject) => {
        google.accounts.oauth2
          .initTokenClient({
            client_id: CLIENT_ID,
            scope: SHEETS_SCOPE,
            login_hint: user.email,
            callback: (r) => (r.error ? reject(Object.assign(new Error(r.error), { code: r.error })) : resolve(r)),
            error_callback: (e) => reject(Object.assign(new Error(e.type || "popup"), { code: e.type === "popup_closed" ? "auth/popup-closed-by-user" : e.type })),
          })
          .requestAccessToken({ prompt: "" });
      });
      sheetsToken = { value: res.access_token, until: Date.now() + (Number(res.expires_in) || 3000) * 1000 - 60000 };
      return sheetsToken.value;
    }
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.addScope(SHEETS_SCOPE);
    provider.setCustomParameters({ login_hint: user.email });
    const res = await auth.currentUser.reauthenticateWithPopup(provider);
    sheetsToken = { value: res.credential.accessToken, until: Date.now() + 50 * 60000 };
    return sheetsToken.value;
  }

  async function sheetsApi(path, options) {
    const token = await getSheetsToken();
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET.id}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`sheets_${res.status}`);
    return res.json();
  }

  const range = (tab, a1) => encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${a1}`);

  function sheetError(e) {
    if (/sheets_40[13]/.test(e.message)) return "Немає доступу до таблиці: увійдіть акаунтом, якому вона відкрита.";
    if (/sheets_404/.test(e.message)) return "Таблицю не знайдено. Перевірте attendanceSheet у js/config.js.";
    if (e.code === "auth/popup-closed-by-user") return "Вікно Google закрили — доступ до таблиці не надано.";
    return "Помилка Google-таблиці 😕 " + (e.code || e.message);
  }

  // Читає аркуш: атлети (колонка B) і відмітки 1/0 по тижнях (колонки F…)
  let preview = null;
  async function previewImport() {
    status("sheet-import-status", "Читаю таблицю…");
    $("sheet-preview-box").hidden = true;
    try {
      const data = await sheetsApi(`/values/${range(SHEET.tab, "A1:BE300")}`);
      const rows = (data.values || []).slice(1).filter((r) => r[1] && String(r[1]).trim().length >= 2);
      // Скільки неділь уже було: «Теоретична кількість» першого атлета або останній тиждень з відміткою
      let held = 0;
      rows.forEach((r) => r.slice(FIRST_WEEK_COL).forEach((v, i) => String(v).trim() === "1" && (held = Math.max(held, i + 1))));
      const theory = rows.length ? parseInt(rows[0][2], 10) : NaN;
      if (theory > 0 && theory <= 53) held = Math.max(held, theory);
      held = Math.min(held, Club.sundaysOfYear(FIRST_SEASON).length); // 3 січня 2027 — вже новий сезон
      const people = rows.map((r) => ({
        name: String(r[1]).trim().replace(/\s+/g, " "),
        weeks: r.slice(FIRST_WEEK_COL, FIRST_WEEK_COL + held).map((v) => String(v).trim() === "1"),
      }));
      const marks = people.reduce((n, p) => n + p.weeks.filter(Boolean).length, 0);
      const known = new Set(athletes.map((a) => a.name.toLowerCase()));
      const fresh = people.filter((p) => !known.has(p.name.toLowerCase())).length;
      const overlap = [...Array(held)].filter((_, i) => runs.has(Club.runId(FIRST_SEASON, i + 1))).length;
      preview = { people, held };
      $("sheet-preview-text").innerHTML =
        `Знайдено атлетів: <b>${people.length}</b> (нових: ${fresh}), неділь ${FIRST_SEASON} року: <b>${held}</b>, відміток: <b>${marks}</b>.` +
        (overlap ? `<br><b>Увага:</b> ${overlap} з цих неділь уже є в адмінці — їхні відмітки буде замінено даними з таблиці (кілометри збережуться).` : "");
      $("sheet-preview-box").hidden = false;
      status("sheet-import-status", "");
    } catch (e) {
      status("sheet-import-status", sheetError(e), true);
    }
  }

  async function runImport() {
    if (!preview) return;
    status("sheet-import-status", "Імпортую…");
    const byName = new Map(athletes.map((a) => [a.name.toLowerCase(), a]));
    const newAthletes = [];
    for (const p of preview.people) {
      if (byName.has(p.name.toLowerCase())) continue;
      const persona = Club.pickPersona([...athletes, ...newAthletes].map((a) => a.persona));
      const a = { id: db.collection("athletes").doc().id, name: p.name, persona: persona.persona, emoji: persona.emoji, active: true };
      newAthletes.push(a);
      byName.set(p.name.toLowerCase(), a);
    }
    const newRuns = new Map();
    for (let w = 1; w <= preview.held; w++) {
      const id = Club.runId(FIRST_SEASON, w);
      const old = runs.get(id);
      const present = preview.people.filter((p) => p.weeks[w - 1]).map((p) => byName.get(p.name.toLowerCase()).id);
      newRuns.set(id, { date: Club.sundayOf(FIRST_SEASON, w), km: old && typeof old.km === "number" ? old.km : null, present, updatedBy: user.email, updatedAt: FV.serverTimestamp() });
    }
    const pub = { athletes: {}, runs: {}, updatedAt: FV.serverTimestamp() };
    newAthletes.forEach((a) => (pub.athletes[a.id] = publicAthlete(a)));
    newRuns.forEach((r, id) => (pub.runs[id] = publicRun(r)));

    const writes = [];
    newAthletes.forEach((a) => writes.push((b) => b.set(db.collection("athletes").doc(a.id), { name: a.name, persona: a.persona, emoji: a.emoji, active: true, updatedAt: FV.serverTimestamp() })));
    newRuns.forEach((r, id) => writes.push((b) => b.set(db.collection("runs").doc(id), r)));
    try {
      // Пакети по 400 записів (ліміт Firestore — 500); публічний документ — у першому пакеті
      for (let i = 0; i < writes.length || i === 0; i += 400) {
        const batch = db.batch();
        writes.slice(i, i + 400).forEach((fn) => fn(batch));
        if (i === 0) batch.set(publicDoc(), pub, { merge: true });
        await batch.commit();
      }
      await loadAll();
      $("sheet-preview-box").hidden = true;
      preview = null;
      status("sheet-import-status", `✓ Імпортовано. Нових атлетів: ${newAthletes.length}, неділь: ${newRuns.size}.`);
    } catch (e) {
      status("sheet-import-status", "Не вдалося імпортувати 😕 " + (e.code || ""), true);
    }
  }

  async function exportSheet() {
    status("sheet-export-status", "Вивантажую…");
    try {
      const pub = { athletes: {}, runs: {} };
      athletes.forEach((a) => (pub.athletes[a.id] = publicAthlete(a)));
      runs.forEach((r, id) => (pub.runs[id] = publicRun(r)));
      // Сезон вибраної неділі. 2026 — у свої давні аркуші, кожен наступний — у нові, щоб не затерти архів
      const season = Number(sunday.slice(0, 4));
      const first = season === FIRST_SEASON;
      const tab = first ? SHEET.tab : String(season);
      const kmTab = first ? SHEET.kmTab : `${SHEET.kmTab} ${season}`;
      const s = Club.stats(Club.season(pub, season));
      const yearRuns = s.runs;
      const sundays = Club.sundaysOfYear(season);
      const held = yearRuns.length;
      const presentIn = new Map(yearRuns.map((r) => [r.date, new Set(r.present)]));
      const lastDay = held ? yearRuns[held - 1].date : "";
      const header = ["№", "ПІБ атлета", "Теоретична кількість пробіжок", "Фактична кількість пробіжок", "% ефективності",
        ...sundays.map((d, i) => (first ? String(i + 1) : `${d.slice(8)}.${d.slice(5, 7)}`))];
      const list = athletes.filter((a) => a.active || yearRuns.some((r) => r.present.includes(a.id)));
      const body = list.map((a, i) => {
        const marks = sundays.map((d) => (d > lastDay ? "" : presentIn.has(d) ? (presentIn.get(d).has(a.id) ? 1 : 0) : ""));
        const fact = marks.filter((m) => m === 1).length;
        return [i + 1, a.name, held, fact, held ? Math.round((fact / held) * 100) + "%" : "0%", ...marks];
      });

      const meta = await sheetsApi("?fields=sheets.properties.title");
      const missing = [tab, kmTab].filter((t) => !meta.sheets.some((sh) => sh.properties.title === t));
      if (missing.length) {
        await sheetsApi(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: missing.map((title) => ({ addSheet: { properties: { title } } })) }) });
      }
      await sheetsApi(`/values/${range(tab, "A1:BE300")}:clear`, { method: "POST", body: "{}" });
      await sheetsApi(`/values/${range(tab, "A1")}?valueInputOption=USER_ENTERED`, {
        method: "PUT",
        body: JSON.stringify({ values: [header, ...body] }),
      });

      // Кілометри — на окремому аркуші, щоб не ламати структуру основного
      const kmRows = [["Тиждень", "Дата", "Км пробіжки", "Учасників", "Км клубу"]];
      yearRuns.forEach((r) => kmRows.push([sundays.indexOf(r.date) + 1, r.date, r.km === null ? "" : r.km, r.count, r.km === null ? "" : Math.round(r.km * r.count * 10) / 10]));
      kmRows.push(["Разом", "", "", yearRuns.reduce((n, r) => n + r.count, 0), Math.round(yearRuns.reduce((n, r) => n + (r.km || 0) * r.count, 0) * 10) / 10]);
      await sheetsApi(`/values/${range(kmTab, "A1:E400")}:clear`, { method: "POST", body: "{}" });
      await sheetsApi(`/values/${range(kmTab, "A1")}?valueInputOption=USER_ENTERED`, { method: "PUT", body: JSON.stringify({ values: kmRows }) });

      status("sheet-export-status", `✓ Вивантажено о ${new Date().toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}. Сезон ${season}, аркуш «${tab}». Атлетів: ${list.length}, неділь: ${held}.`);
    } catch (e) {
      status("sheet-export-status", sheetError(e), true);
    }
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
    ["runs", "athletes", "users", "yearkm", "newyear", "codes", "sheet"].forEach((p) => ($("pane-" + p).hidden = p !== btn.dataset.pane));
    if (btn.dataset.pane === "yearkm") loadYearKm();
    if (btn.dataset.pane === "newyear") loadNy();
    if (btn.dataset.pane === "codes") loadCodes();
    if (btn.dataset.pane === "users") loadUsers();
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
  $("ath-list").addEventListener("click", async (e) => {
    const renameId = e.target.dataset.rename;
    const toggleId = e.target.dataset.toggle;
    const a = athletes.find((x) => x.id === (renameId || toggleId));
    if (!a) return;
    const next = { ...a };
    if (renameId) {
      const name = prompt("Прізвище та ім'я:", a.name);
      if (!name || name.trim().length < 2) return;
      next.name = name.trim().replace(/\s+/g, " ");
    } else next.active = !a.active;
    try {
      await writeAthlete(next);
    } catch (err) {
      status("ath-status", "Не вдалося зберегти 😕", true);
    }
  });

  $("usr-search").addEventListener("input", renderUsers);
  $("usr-list").addEventListener("click", (e) => {
    const link = e.target.closest("[data-link]");
    if (link) {
      const pick = $("usr-list").querySelector(`[data-pick="${link.dataset.link}"]`);
      if (!pick.value) return status("usr-status", "Спершу оберіть учасника клубу", true);
      return linkUser(link.dataset.link, pick.value);
    }
    const un = e.target.closest("[data-unlink]");
    if (un) linkUser(un.dataset.unlink, null);
  });

  $("code-generate").addEventListener("click", generateCodes);
  $("code-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-code]");
    if (b && (await copy(b.dataset.code))) b.textContent = "✓";
  });

  $("sheet-preview").addEventListener("click", previewImport);
  $("sheet-import").addEventListener("click", runImport);
  $("sheet-export").addEventListener("click", exportSheet);
  document.querySelectorAll(".sheet-tab").forEach((el) => (el.textContent = SHEET.tab));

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
    document.querySelectorAll(".adm-note-pwa").forEach((el) => (el.hidden = !(STANDALONE && isIOS)));
    $("adm-inapp").hidden = !IN_APP;
    $("adm-inapp-url").textContent = location.href.split("#")[0];
    if (CLIENT_ID && STANDALONE) {
      $("adm-signin").textContent = "Увійти з Google";
      loadScript(GIS_SRC).catch(() => {}); // для доступу до Google-таблиці
    } else if (CLIENT_ID) {
      try {
        await setupGis();
      } catch (e) {
        status("adm-login-status", "Не вдалося завантажити кнопку Google — спробую звичайний вхід.");
      }
    }
  })();
})();
