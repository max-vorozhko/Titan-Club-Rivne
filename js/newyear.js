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
  const payComment = (r) => `${r.name}, ${r.dist} км, ${PKG[r.pkg]}${r.online ? ", онлайн" : ""}`;

  let mine = []; // мої заявки з цього пристрою
  let loaded = false;

  async function col() {
    const { db, uid } = await Leaderboard.connect();
    const year = db.collection("nyRun").doc(String(NY.year));
    return { regs: year.collection("regs"), runners: year.collection("runners"), db, uid };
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
    const leftMs = startAt() - Date.now();
    const days = Math.floor(leftMs / 86400000);
    if (days > 0) sub = `⏱ ${days} ${plural(days, "день", "дні", "днів")} до старту · ${sub}`;
    else if (leftMs > 0) sub = `⏱ Старт уже скоро · ${sub}`;
    $("ny-home-sub").textContent = sub;
  }

  // ---------- Екран забігу ----------

  function renderFacts() {
    const both = NY.start && NY.start10;
    const time = both ? `старт 27 км о ${NY.start}, 10 км о ${NY.start10}` : NY.start ? `старт о ${NY.start}` : "час старту уточнимо";
    $("ny-when").textContent = `${NY.date}: ${time}`;
    $("ny-where").textContent = NY.place;
    $("ny-medal-until").hidden = !medalOpen();
    $("ny-medal-closed").hidden = medalOpen() || !regOpen();
    $("ny-open").hidden = !regOpen() || !cfg.firebase;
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
      <div class="ny-mine__meta">${r.dist} км${r.online ? " · 🌐 онлайн" : ""} · ${PKG[r.pkg]} · ${state}</div>
      ${r.online && r.post ? `<p class="ny-mine__kit">📦 Медаль: Нова пошта, ${escapeHtml(r.post)}</p>` : ""}
      ${kit}${r.paid ? "" : payBlock(r)}
      <button class="link ny-mine__story" data-ny-story="${escapeHtml(r.id)}" type="button">📸 Картинка для сторіс</button>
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
    // Онлайн — лише з медаллю (її надсилаємо поштою), тож після 22 грудня онлайн недоступний
    const online = $("ny-online");
    online.disabled = !medalOpen();
    if (online.disabled) online.checked = false;
    if (online.checked) medal.checked = true;
    $("ny-pkg-base").disabled = online.checked;
    $("ny-post-field").hidden = !online.checked;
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

  // «+380 0671234567», «0671234567», «+380 +380671234567» → «+380 67 123 45 67»; інше лишаємо як є
  function normPhone(raw) {
    let d = raw.replace(/\D/g, "");
    if (d.indexOf("380380") === 0) d = d.slice(3);
    if (d.indexOf("3800") === 0) d = "380" + d.slice(4);
    if (d.length === 10 && d[0] === "0") d = "38" + d;
    if (d.length !== 12 || d.indexOf("380") !== 0) return raw;
    return `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  }

  function readForm() {
    const v = (id) => $(id).value.trim().replace(/\s+/g, " ");
    const dist = document.querySelector('input[name="ny-dist"]:checked');
    const pkg = document.querySelector('input[name="ny-pkg"]:checked');
    const r = { name: v("ny-name"), phone: normPhone(v("ny-phone")), birth: $("ny-birth").value, sos: v("ny-sos"), social: v("ny-social") };
    if (r.name.length < 2) return { error: "Вкажи прізвище та ім'я", field: "ny-name" };
    if (!/^\+?[0-9 ()-]{9,20}$/.test(r.phone)) return { error: "Перевір номер телефону", field: "ny-phone" };
    if (!/^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(r.birth)) return { error: "Вкажи дату народження", field: "ny-birth" };
    if (!dist) return { error: "Обери дистанцію" };
    if (!pkg) return { error: "Обери пакет" };
    if (r.sos.length < 3) return { error: "Вкажи контакт на випадок екстреної ситуації", field: "ny-sos" };
    const online = $("ny-online").checked;
    const post = v("ny-post");
    if (online && pkg.value !== "medal") return { error: "Онлайн-участь — лише з медаллю" };
    if (online && post.length < 5) return { error: "Вкажи місто й відділення Нової пошти для медалі", field: "ny-post" };
    if (!$("ny-agree").checked) return { error: "Потрібна згода з правилами забігу", field: "ny-agree" };
    if (pkg.value === "medal" && !medalOpen()) return { error: "Реєстрація з медаллю вже закрита" };
    return { reg: { ...r, dist: dist.value, pkg: pkg.value, online, post } };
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
      const { regs, runners, db, uid } = await col();
      const doc = { uid, name: reg.name, phone: reg.phone, birth: reg.birth, sos: reg.sos, dist: reg.dist, pkg: reg.pkg, agree: true, createdAt: firebase.firestore.FieldValue.serverTimestamp() };
      if (reg.social) doc.social = reg.social;
      if (reg.online) {
        doc.online = true;
        doc.post = reg.post;
      }
      // Заявка (приватна) і картка в публічному списку «Хто біжить» (лише ім'я, дистанція, пакет) — одним записом
      const ref = regs.doc();
      const batch = db.batch();
      batch.set(ref, doc);
      batch.set(runners.doc(ref.id), publicOf(doc, false));
      await batch.commit();
      mine.push({ ...doc, id: ref.id, createdAt: null });
      $("ny-form").reset();
      formOpen = false;
      say("");
      renderMine();
      renderHome();
      syncPkg();
      loadRunners();
      if (window.Analytics && Analytics.event) Analytics.event(`ny-reg-${reg.dist}-${reg.pkg}`);
      showStory(mine[mine.length - 1], true);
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
      const { regs, runners, db } = await col();
      const batch = db.batch();
      batch.delete(runners.doc(id));
      batch.delete(regs.doc(id));
      await batch.commit();
      mine = mine.filter((x) => x.id !== id);
      renderMine();
      renderHome();
      loadRunners();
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
    loadRunners();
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

  // ---------- Публічний список «Хто біжить» ----------
  // nyRun/{рік}/runners/{id заявки}: лише ім'я, дистанція, пакет, онлайн, оплата. Телефон, дата народження й
  // екстрений контакт лишаються в приватній заявці regs/{id}.
  function publicOf(r, paid) {
    const p = { name: r.name, dist: r.dist, pkg: r.pkg, online: !!r.online, paid: !!paid };
    p.createdAt = r.createdAt || firebase.firestore.FieldValue.serverTimestamp();
    return p;
  }

  function runnerLi(r) {
    const marks = `${r.pkg === "medal" ? "🏅" : ""}${r.online ? "🌐" : ""}${r.paid ? "✅" : ""}`;
    return `<li>${escapeHtml(r.name)}${marks ? `<span>${marks}</span>` : ""}</li>`;
  }

  function renderRunners(list) {
    $("ny-runners-box").hidden = false;
    $("ny-runners-n").textContent = list.length ? `· ${list.length}` : "";
    const col = (d) => {
      const rs = list.filter((r) => r.dist === d);
      const body = rs.length ? `<ol>${rs.map(runnerLi).join("")}</ol>` : `<p class="ny-runners__empty">Поки нікого — будь першим!</p>`;
      return `<div class="ny-runners__col ny-runners__col--${d}"><h4>${d} км · ${rs.length}</h4>${body}</div>`;
    };
    $("ny-runners").innerHTML = col("27") + col("10");
  }

  async function loadRunners() {
    if (!cfg.firebase) return;
    try {
      const { runners } = await col();
      const snap = await runners.get();
      const list = snap.docs
        .map((d) => d.data())
        .filter((r) => r && r.name)
        .sort((a, b) => (a.createdAt && b.createdAt ? a.createdAt.toMillis() - b.createdAt.toMillis() : 0));
      renderRunners(list);
      sayIn("ny-runners-status")("");
    } catch (err) {
      if ($("ny-runners-box").hidden) return;
      sayIn("ny-runners-status")("Не вдалося оновити список учасників.", true);
    }
  }

  // ---------- Таймер до старту ----------
  // Старт 1 січня о NY.start за Києвом (взимку UTC+2); без часу — опівночі
  function startAt() {
    const m = /^(\d{1,2}):(\d{2})$/.exec(NY.start || "");
    return m ? Date.UTC(NY.year, 0, 1, +m[1] - 2, +m[2]) : Date.UTC(NY.year, 0, 1, -2, 0);
  }

  function plural(n, one, few, many) {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  }

  const pad = (n) => (n < 10 ? "0" + n : String(n));
  let timerId = 0;

  function tick() {
    const box = $("ny-timer");
    const left = startAt() - Date.now();
    box.hidden = Date.now() > SHOW_UNTIL;
    if (left <= 0) {
      $("ny-timer-lbl").textContent = Date.now() - startAt() < 6 * 3600000 ? "Забіг уже стартував! 🏃🎄" : "Дякуємо всім, хто біг! 🎉";
      $("ny-timer-row").hidden = true;
      stopTimer();
      return;
    }
    const sec = Math.floor(left / 1000);
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60;
    $("ny-t-d").textContent = d;
    $("ny-t-dl").textContent = plural(d, "день", "дні", "днів");
    $("ny-t-h").textContent = pad(h);
    $("ny-t-m").textContent = pad(m);
    $("ny-t-s").textContent = pad(s2);
  }

  function startTimer() {
    tick();
    if (!timerId && startAt() > Date.now()) timerId = setInterval(tick, 1000);
  }

  function stopTimer() {
    clearInterval(timerId);
    timerId = 0;
  }

  // ---------- Поділитися ----------

  const SITE = (cfg.shareUrl || location.href.split("#")[0].split("?")[0]).replace(/[?#].*$/, "");
  const EVENT_URL = SITE + "?go=newyear";
  const shareText = () =>
    `Новорічний забіг Titan Club Rivne: 1 січня ${NY.year} біжимо ${NY.year % 100} км (або 10 км) і починаємо рік правильно 🏃‍♂️🎄 Реєстрація:`;

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {}
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {}
    ta.remove();
    return ok;
  }

  async function shareEvent() {
    const say2 = sayIn("ny-share-status");
    if (navigator.share) {
      try {
        await navigator.share({ title: "Новорічний забіг Titan Club Rivne", text: shareText(), url: EVENT_URL });
        track("ny-share-link");
        return say2("");
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    const ok = await copyText(`${shareText()} ${EVENT_URL}`);
    say2(ok ? "Посилання скопійовано — встав його в чат другу 👍" : EVENT_URL);
    track("ny-share-copy");
  }

  function track(name) {
    try {
      if (window.Analytics && Analytics.event) Analytics.event(name);
    } catch (e) {}
  }

  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  // Текст з розрідкою (canvas letterSpacing є не в усіх WebView, тож малюємо посимвольно)
  function spaced(g, text, x, y, sp) {
    const w = [...text].reduce((a, ch) => a + g.measureText(ch).width, 0) + sp * (text.length - 1);
    let cx = x - w / 2;
    g.textAlign = "left";
    for (const ch of text) {
      g.fillText(ch, cx, y);
      cx += g.measureText(ch).width + sp;
    }
    g.textAlign = "center";
  }

  function fitFont(g, text, weight, size, family, maxW) {
    let s = size;
    do {
      g.font = `${weight} ${s}px ${family}`;
      s -= 4;
    } while (g.measureText(text).width > maxW && s > 20);
  }

  // Картинка 1080×1920 для сторіс: світанок 1 січня, дистанція, медаль (для пакета з медаллю), ім'я
  async function storyImage(r) {
    const W = 1080, H = 1920;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    try {
      await Promise.all([document.fonts.load("700 100px Oswald"), document.fonts.load("600 40px Montserrat"), document.fonts.load("700 40px Montserrat")]);
    } catch (e) {}
    const is10 = r.dist === "10";
    const accent = is10 ? "#7DB8F0" : "#FFC21A";

    // небо: ніч → світанок
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#1B1C24");
    sky.addColorStop(0.45, "#33333A");
    sky.addColorStop(0.78, is10 ? "#1F5E9E" : "#C94600");
    sky.addColorStop(1, is10 ? "#2F7FD0" : "#F85A0A");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    // сніжинки (детерміновані, щоб картинка була однакова щоразу)
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 140; i++) {
      const x = rnd() * W, y = rnd() * H * 0.9, rad = 1.5 + rnd() * 4;
      g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.45})`;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
    // сонце на горизонті
    const sun = g.createRadialGradient(W / 2, H + 120, 40, W / 2, H + 120, 900);
    sun.addColorStop(0, "rgba(255,214,120,.85)");
    sun.addColorStop(1, "rgba(255,214,120,0)");
    g.fillStyle = sun;
    g.fillRect(0, H - 900, W, 900);

    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    try {
      const logo = await loadImg("assets/logo-np-white.png");
      const lw = 270, lh = (logo.height / logo.width) * lw;
      g.drawImage(logo, (W - lw) / 2, 96, lw, lh);
    } catch (e) {}

    g.fillStyle = "#ffffff";
    g.font = "700 64px Oswald, sans-serif";
    spaced(g, "Я БІЖУ", W / 2, 470, 12);
    g.font = "700 420px Oswald, sans-serif";
    const numW = g.measureText(r.dist).width;
    g.font = "700 130px Oswald, sans-serif";
    const kmW = g.measureText("КМ").width;
    const x0 = (W - numW - 28 - kmW) / 2;
    g.textAlign = "left";
    g.font = "700 420px Oswald, sans-serif";
    g.fillText(r.dist, x0, 880);
    g.fillStyle = accent;
    g.font = "700 130px Oswald, sans-serif";
    g.fillText("КМ", x0 + numW + 28, 880);
    g.textAlign = "center";
    g.fillStyle = "#ffffff";
    g.font = "700 60px Oswald, sans-serif";
    spaced(g, `ПЕРШІ КІЛОМЕТРИ ${NY.year}-ГО`, W / 2, 975, 5);

    let y;
    if (r.pkg === "medal") {
      try {
        const m = await loadImg("assets/ny-medal.png");
        const mh = 500, mw = (m.width / m.height) * mh;
        g.drawImage(m, (W - mw) / 2, 1020, mw, mh);
      } catch (e) {}
      y = 1590;
    } else {
      g.font = "600 46px Montserrat, sans-serif";
      g.fillStyle = "rgba(255,255,255,.88)";
      g.fillText("Новорічна традиція клубу:", W / 2, 1140);
      g.fillText("1 січня біжимо стільки км, який рік", W / 2, 1205);
      y = 1400;
    }

    g.fillStyle = "#ffffff";
    fitFont(g, r.name, 700, 66, "Montserrat, sans-serif", W - 160);
    g.fillText(r.name, W / 2, y);
    if (r.bib) {
      g.font = "700 50px Oswald, sans-serif";
      g.fillStyle = accent;
      g.fillText(`СТАРТОВИЙ № ${bibText(r.bib)}`, W / 2, y + 66);
    }

    // низ
    g.fillStyle = "rgba(0,0,0,.3)";
    g.fillRect(0, H - 240, W, 240);
    g.fillStyle = "#ffffff";
    g.font = "700 50px Oswald, sans-serif";
    const start = Number(r.dist) === 10 && NY.start10 ? NY.start10 : NY.start;
    const when = start ? `1 СІЧНЯ ${NY.year} · ${start}` : `1 СІЧНЯ ${NY.year}`;
    g.fillText(`${when} · RANKOVA STUDIO`, W / 2, H - 165);
    g.font = "600 34px Montserrat, sans-serif";
    g.fillText("Біжи з нами 👉 реєстрація в застосунку Titan Run", W / 2, H - 100);
    g.fillStyle = "rgba(255,255,255,.8)";
    g.font = "600 34px Montserrat, sans-serif";
    g.fillText("@titan.club.rivne", W / 2, H - 50);

    return new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.92));
  }

  let story = null; // { reg, blob, url }

  async function showStory(r, fresh) {
    if (!r) return;
    const box = $("ny-story");
    $("ny-story-title").textContent = fresh ? "Ти в списку! Поділись із друзями 🎉" : `Картинка для сторіс · ${r.name}`;
    box.hidden = false;
    $("ny-story-img").removeAttribute("src");
    try {
      const blob = await storyImage(r);
      if (story && story.url) URL.revokeObjectURL(story.url);
      story = { reg: r, blob, url: URL.createObjectURL(blob) };
      $("ny-story-img").src = story.url;
    } catch (e) {
      $("ny-story-title").textContent = "Не вдалося створити картинку 😕";
    }
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const storyName = () => `titan-novorichnyi-zabih-${story.reg.dist}km.jpg`;

  function saveStory() {
    const a = document.createElement("a");
    a.href = story.url;
    a.download = storyName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    track("ny-story-save");
  }

  async function shareStory() {
    if (!story) return;
    const file = new File([story.blob], storyName(), { type: "image/jpeg" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: `${shareText()} ${EVENT_URL}` });
        track("ny-story-share");
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    saveStory();
    sayMine("Цей браузер не вміє ділитись картинкою напряму: її збережено, додай у сторіс вручну 📸");
  }

  // ---------- Події ----------

  document.addEventListener("titan:tab", (e) => {
    if (e.detail === "newyear") startTimer();
    else stopTimer();
    if (e.detail === "newyear") open();
  });
  $("ny-form").addEventListener("submit", submit);
  // Кнопка вгорі сторінки веде до форми (вона внизу, під описом)
  $("ny-open-go").addEventListener("click", () => {
    if ($("ny-form").hidden && !$("ny-add").hidden) $("ny-add").click();
    $("ny-form").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("ny-share").addEventListener("click", shareEvent);
  $("ny-online").addEventListener("change", syncPkg);
  $("ny-story-share").addEventListener("click", shareStory);
  $("ny-story-save").addEventListener("click", () => story && saveStory());
  if (/; wv\)/.test(navigator.userAgent)) $("ny-story-wv").hidden = false;
  // Поле телефону: «+380 » вже стоїть; якщо стерли — повертаємо при фокусі
  $("ny-phone").addEventListener("focus", (e) => {
    if (!e.target.value.trim()) e.target.value = "+380 ";
  });
  $("ny-phone").addEventListener("blur", (e) => {
    const n = normPhone(e.target.value.trim());
    if (n !== e.target.value.trim()) e.target.value = n;
  });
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
    const st = e.target.closest("[data-ny-story]");
    if (st) showStory(mine.find((x) => x.id === st.dataset.nyStory), false);
  });

  renderHome();
  // Статус на картці головної: тихо підвантажуємо заявки, якщо Firebase увімкнено і картку видно
  if (cfg.firebase && Date.now() < SHOW_UNTIL) loadMine().then(renderHome, () => {});

  // Посилання на сторінку забігу: «…?go=newyear» (надійніше для Instagram і месенджерів, які губять «#…»)
  // і старе «…#newyear» (QR-коди, афіші). Відкриваємо одразу після розбору сторінки, не чекаючи картинок і Firebase:
  // у вбудованому браузері Instagram подія load приходить дуже пізно, і людина бачила головну.
  const wantsNy = () => location.hash === "#newyear" || /[?&]go=newyear(&|$)/.test(location.search);
  function openFromLink() {
    if (!wantsNy() || Date.now() > SHOW_UNTIL) return;
    const b = document.querySelector('.tabs__btn[data-tab="newyear"]');
    if (b && !b.classList.contains("is-active")) b.click();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(openFromLink, 0));
  else setTimeout(openFromLink, 0);
  window.addEventListener("hashchange", openFromLink);

  window.NewYear = { open, config: NY, storyImage };
})();
