// Вкладка «Клуб»: публічна статистика недільних пробіжок з документа club/public (лише вигадані персонажі).
(function () {
  const $ = (id) => document.getElementById(id);
  const MEDALS = ["🥇", "🥈", "🥉"];
  const TOP_N = 10;

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n) => Number(n).toLocaleString("uk-UA");
  const plural = Club.plural;

  function tile(value, label) {
    return `<div class="stat"><span class="stat__val">${value}</span><span class="stat__lbl">${label}</span></div>`;
  }

  const currentSeason = () => Number(Kyiv.today().slice(0, 4));
  const rewardsOf = (year) => (window.REWARDS_ARCHIVE && window.REWARDS_ARCHIVE[year]) || window.REWARDS || [];
  let picked = 0; // 0 = поточний сезон
  const season = () => picked || currentSeason();
  let last = null; // останні завантажені дані, щоб перемикати сезон без нового запиту

  // Перемикач сезонів: поточний і ті, де є неділі
  function seasonSwitch(pub) {
    const now = currentSeason();
    const years = new Set([now]);
    Club.stats(pub).runs.forEach((r) => years.add(Club.seasonOf(r)));
    const list = [...years].sort((a, b) => b - a);
    $("club-season").hidden = list.length < 2;
    $("club-season").innerHTML = list
      .map((y) => `<button class="seg__btn${y === season() ? " is-active" : ""}" data-season="${y}" type="button">${y}${y < now ? " · архів" : ""}</button>`)
      .join("");
  }

  // Хто дивиться: прив'язаний учасник клубу бачить справжні імена, решта — вигаданих персонажів
  let viewerId = "";
  const who = (a) => `${a.emoji ? escapeHtml(a.emoji) + " " : ""}${escapeHtml(a.persona)}`;
  const whoText = (a) => `${a.emoji ? a.emoji + " " : ""}${a.persona}`;

  const MONTHS = ["січ", "лют", "бер", "кві", "тра", "чер", "лип", "сер", "вер", "жов", "лис", "гру"];
  const monthOf = (iso) => Number(iso.slice(5, 7)) - 1;
  const people = (n) => `${n} ${plural(n, "учасник", "учасники", "учасників")}`;

  // Підписи місяців під колонками тижнів (лише там, де місяць змінюється)
  function monthRow(runs, cls) {
    let prev = -1;
    return `<div class="${cls}">${runs
      .map((r) => {
        const m = monthOf(r.date);
        const label = m !== prev ? MONTHS[m] : "";
        prev = m;
        return `<span>${label}</span>`;
      })
      .join("")}</div>`;
  }

  // Стовпчики: скільки людей було на кожній неділі. Гортається вліво-вправо, відкривається на останніх тижнях.
  function chart(runs, year) {
    const max = Math.max(1, ...runs.map((r) => r.count));
    const avg = runs.reduce((n, r) => n + r.count, 0) / runs.length;
    const bars = runs
      .map((r, i) => {
        const h = Math.max(4, Math.round((r.count / max) * 100));
        const info = `${Club.formatDate(r.date)}: ${people(r.count)}${r.km !== null ? ` · ${num(r.km)} км` : ""}`;
        return `<button class="club-bar${i === runs.length - 1 ? " is-last" : ""}" type="button" data-info="${escapeHtml(info)}" aria-label="${escapeHtml(info)}"><span style="height:${h}%"></span><i>${r.count}</i></button>`;
      })
      .join("");
    return `
      <h3 class="profile__sub">Учасників на пробіжках · ${year}</h3>
      <div class="club-scroll" data-scroll-end>
        <div class="club-chart" style="--avg:${Math.round((avg / max) * 100)}%">${bars}</div>
        ${monthRow(runs, "club-months club-months--chart")}
      </div>
      <p class="club-chart__info" id="club-chart-info">Гортай вліво, щоб побачити попередні тижні. Торкнись стовпчика — деталі. Пунктир — середнє.</p>`;
  }

  // «Шлях марафону»: скільки учасників уже дійшли до кожної нагороди за рік
  function rewards(athletes, year) {
    const list = rewardsOf(year);
    if (!list.length) return "";
    const total = athletes.filter((a) => a.active || a.yearCount > 0).length;
    return `
      <h3 class="profile__sub">Нагороди ${year}</h3>
      <p class="muted small-left">Скільки учасників уже отримали кожну нагороду програми «Марафон підтримки».</p>
      <div class="club-path">
        ${list
          .map((r, i) => {
            const got = athletes.filter((a) => a.yearCount >= r.runs).length;
            return `<div class="club-step${i === list.length - 1 ? " is-final" : ""}">
              <span class="club-step__icon">${r.icon}</span>
              <b class="club-step__runs">${r.runs}</b>
              <span class="club-step__name">${escapeHtml(r.name)}</span>
              <span class="club-step__got"><b>${got}</b> з ${total}</span>
            </div>`;
          })
          .join("")}
      </div>`;
  }

  // Теплова карта: рядок — персонаж, клітинка — неділя. Гортається, ім'я персонажа лишається зліва.
  function heatmap(athletes, runs, year) {
    const rows = athletes.filter((a) => a.yearCount > 0).sort((a, b) => b.yearCount - a.yearCount || a.persona.localeCompare(b.persona, "uk"));
    if (!rows.length) return "";
    const sets = runs.map((r) => new Set(r.present));
    return `
      <h3 class="profile__sub">Карта пробіжок · ${year}</h3>
      <p class="muted small-left">Рядок — учасник, клітинка — неділя. <span class="club-legend"><i class="on"></i> був <i></i> не був</span></p>
      <div class="club-scroll club-heat" data-scroll-end style="--cols:${runs.length}">
        <div class="club-heat__row club-heat__head"><span class="club-heat__who"></span>${monthRow(runs, "club-months club-months--heat")}</div>
        ${rows
          .map(
            (a) => `<div class="club-heat__row">
              <span class="club-heat__who${a.id === viewerId ? " is-me" : ""}" title="${escapeHtml(a.persona)}">${who(a)}</span>
              <span class="club-heat__cells">${runs
                .map((r, i) => {
                  const on = sets[i].has(a.id);
                  return `<button class="club-cell${on ? " on" : ""}" type="button" data-info="${escapeHtml(`${whoText(a)} · ${Club.formatDate(r.date)}: ${on ? "був ✓" : "не був"}`)}"></button>`;
                })
                .join("")}</span>
            </div>`
          )
          .join("")}
      </div>
      <p class="club-chart__info" id="club-heat-info">Торкнись клітинки, щоб побачити неділю.</p>`;
  }

  // Повний перелік — згорнутий, хто хоче, той розгорне
  function roster(athletes, held, lastRun) {
    const yearMoves = addMoves(athletes, "yearCount", lastRun);
    const list = athletes
      .filter((a) => a.active || a.yearCount > 0)
      .sort((a, b) => b.yearCount - a.yearCount || a.persona.localeCompare(b.persona, "uk"));
    const year = season();
    const next = (n) => {
      if (year < currentSeason()) {
        const got = rewardsOf(year).filter((r) => n >= r.runs).pop();
        return got ? `${got.icon} ${escapeHtml(got.name)}` : "без нагороди";
      }
      const r = window.nextReward ? window.nextReward(n) : null;
      return r ? `${r.icon} ${escapeHtml(r.name)} · ще ${r.runs - n}` : "🏁 усі нагороди";
    };
    return `
      <details class="club-roster">
        <summary>Усі учасники (${list.length})</summary>
        <ol class="leaders club-list">
          ${list
            .map((a, i) =>
              row(i + 1, a, `${held ? Math.round((a.yearCount / held) * 100) : 0}%`, `${a.yearCount} з ${held} · ${next(a.yearCount)}${a.streak > 1 ? ` · 🔥 ${a.streak} поспіль` : ""}`, yearMoves.get(a.id))
            )
            .join("")}
        </ol>
      </details>`;
  }

  // Зміна місця відносно попередньої неділі: місце за кількістю пробіжок до і після останньої неділі
  function addMoves(list, key, lastRun) {
    const here = new Set(lastRun ? lastRun.present : []);
    const now = list.map((a) => a[key]);
    const before = list.map((a) => a[key] - (here.has(a.id) ? 1 : 0));
    const rank = (v, all) => all.filter((x) => x > v).length + 1;
    const moves = new Map();
    list.forEach((a, i) => {
      if (before[i] === 0 && now[i] > 0) moves.set(a.id, { isNew: true, move: 0 });
      else moves.set(a.id, { isNew: false, move: before[i] > 0 ? rank(before[i], before) - rank(now[i], now) : 0 });
    });
    return moves;
  }

  function badge(m) {
    if (!m) return "";
    if (m.isNew) return ' <span class="mv mv--new" title="Новий з минулої неділі">NEW</span>';
    if (m.move > 0) return ` <span class="mv mv--up" title="Піднявся за минулу неділю на ${m.move}">▲${m.move}</span>`;
    if (m.move < 0) return ` <span class="mv mv--down" title="Опустився за минулу неділю на ${-m.move}">▼${-m.move}</span>`;
    return "";
  }

  function row(place, a, right, sub, m) {
    return `
      <li class="leaders__row${a.id === viewerId ? " is-me" : ""}">
        <span class="leaders__place">${MEDALS[place - 1] || place}</span>
        <span class="leaders__name">${who(a)}${a.id === viewerId ? " <small>(ти)</small>" : ""}${badge(m)}<small class="club-sub">${sub}</small></span>
        <span></span>
        <span class="leaders__km">${right}</span>
      </li>`;
  }

  // Блок «Мої неділі» для прив'язаного учасника
  function mine(s, year, held) {
    const me = s.athletes.find((a) => a.id === viewerId);
    if (!me) return "";
    const place = s.athletes.filter((a) => a.yearCount > me.yearCount).length + 1;
    const archive = year < currentSeason();
    const next = !archive && window.nextReward ? window.nextReward(me.yearCount) : null;
    return `
      <h3 class="profile__sub">Мої неділі · ${year}</h3>
      <div class="stats club-tiles">
        ${tile(`${me.yearCount} з ${held}`, "пробіжок")}
        ${tile(`${held ? Math.round((me.yearCount / held) * 100) : 0}%`, "відвідуваність")}
        ${tile(me.streak, "поспіль зараз")}
        ${tile(`#${place}`, `місце з ${s.athletes.filter((a) => a.yearCount > 0).length}`)}
      </div>
      <p class="muted small-left">${next ? `До нагороди «${escapeHtml(next.name)}» ${next.icon} ще ${next.runs - me.yearCount} ${plural(next.runs - me.yearCount, "пробіжка", "пробіжки", "пробіжок")}.` : archive ? `Сезон ${year} завершено.` : "Ти отримав усі нагороди програми 🏁"}</p>`;
  }

  function render(pub, names, meId) {
    viewerId = names && meId ? meId : "";
    if (names && pub) {
      // Справжні імена замість персонажів (вигадані лишаємо, якщо імені немає)
      const athletes = {};
      Object.entries(pub.athletes || {}).forEach(([id, a]) => {
        athletes[id] = names[id] ? { ...a, p: names[id].name, e: "" } : a;
      });
      pub = { ...pub, athletes };
    }
    $("club-lead").textContent = viewerId
      ? "Відвідуваність недільних пробіжок Titan Club Rivne. Ти бачиш справжні імена, бо ти в клубі."
      : "Відвідуваність недільних пробіжок Titan Club Rivne. Щоб зберегти приватність, імена замінені на вигаданих персонажів.";
    seasonSwitch(pub);
    const year = season();
    const s = Club.stats(Club.season(pub, year));
    if (!s.held) {
      $("club-body").innerHTML =
        EmptyState.html("🏃", `Сезон ${year} починається`, "Облік почався з нуля. Після першої відміченої неділі тут з'явиться статистика.") + rewards(s.athletes, year);
      return;
    }
    const yearRuns = s.runs;
    s.athletes.forEach((a) => (a.yearCount = a.count));

    const record = s.runs.reduce((m, r) => (r.count > m.count ? r : m), s.runs[0]);
    const active = s.athletes.filter((a) => a.count > 0);
    const loyal = [...active].sort((a, b) => b.count - a.count || b.km - a.km).slice(0, TOP_N);
    const streaks = [...active].filter((a) => a.bestStreak > 1).sort((a, b) => b.bestStreak - a.bestStreak || b.streak - a.streak).slice(0, 5);
    const hasKm = s.clubKm > 0;
    const lastRun = s.runs[s.runs.length - 1];
    const moves = addMoves(s.athletes, "count", lastRun);

    $("club-body").innerHTML = `
      <div class="stats club-tiles">
        ${tile(s.held, plural(s.held, "неділя", "неділі", "неділь"))}
        ${tile(hasKm ? num(s.clubKm) : "—", "км разом")}
        ${tile(num(s.avg), "у середньому")}
        ${tile(record.count, `рекорд · ${Club.formatDate(record.date)}`)}
      </div>
      ${viewerId ? mine(s, year, yearRuns.length) : ""}
      ${rewards(s.athletes, year)}
      ${chart(yearRuns, year)}
      <h3 class="profile__sub">Найвірніші</h3>
      <p class="muted small-left">▲▼ — як змінилось місце за минулу неділю, NEW — новенькі.</p>
      <ol class="leaders club-list">
        ${loyal.map((a, i) => row(i + 1, a, `${a.pct}%`, `${a.count} з ${s.held}${a.km ? ` · ${num(Math.round(a.km))} км` : ""}`, moves.get(a.id))).join("")}
      </ol>
      ${
        streaks.length
          ? `<h3 class="profile__sub">Серії без пропусків</h3>
             <ol class="leaders club-list">
               ${streaks.map((a, i) => row(i + 1, a, a.bestStreak, a.streak > 1 ? `🔥 зараз ${a.streak} поспіль` : "найдовша серія")).join("")}
             </ol>`
          : ""
      }
      ${heatmap(s.athletes, yearRuns, year)}
      ${roster(s.athletes, yearRuns.length, yearRuns[yearRuns.length - 1])}
      <p class="muted small-left club-foot">Дані вносять адміни клубу після кожної неділі.${
        viewerId || !(window.Account && Account.enabled())
          ? ""
          : ' Ти з клубу? <button class="link" data-goto-account type="button">Увійди через Google</button> і напиши адміну: він підтвердить твою пошту, і ти побачиш справжні імена.'
      }</p>`;
    // Графік і карту відкриваємо на найсвіжіших тижнях
    requestAnimationFrame(() => document.querySelectorAll("#club-body [data-scroll-end]").forEach((el) => (el.scrollLeft = el.scrollWidth)));
  }

  let loading = false;
  async function load() {
    if (loading) return;
    if (!Leaderboard.enabled) {
      $("club-body").innerHTML = EmptyState.html("📡", "Статистика недоступна", "Потрібен інтернет. Перевір з'єднання й спробуй ще раз.", "club");
      return;
    }
    loading = true;
    try {
      const { db } = await Leaderboard.connect();
      const snap = await db.collection("club").doc("public").get();
      // Прив'язаний учасник клубу (адмін підтвердив його пошту) читає імена атлетів
      let names = null, meId = "";
      if (window.Account && Account.enabled()) {
        try {
          const st = await Account.refresh();
          if (st.athleteId) {
            names = await Account.athleteNames();
            meId = st.athleteId;
          }
        } catch (e) {}
      }
      last = [snap.exists ? snap.data() : null, names, meId];
      render(...last);
    } catch (e) {
      $("club-body").innerHTML = EmptyState.html("😕", "Не вдалося завантажити", "Перевір з'єднання й спробуй ще раз.", "club");
    } finally {
      loading = false;
    }
  }

  $("club-body").addEventListener("click", (e) => {
    const el = e.target.closest(".club-bar, .club-cell");
    if (!el) return;
    const cls = el.classList.contains("club-bar") ? "club-bar" : "club-cell";
    document.querySelectorAll(`.${cls}.is-on`).forEach((b) => b.classList.remove("is-on"));
    el.classList.add("is-on");
    $(cls === "club-bar" ? "club-chart-info" : "club-heat-info").textContent = el.dataset.info;
  });

  $("club-season").addEventListener("click", (e) => {
    const b = e.target.closest("[data-season]");
    if (!b || !last) return;
    picked = Number(b.dataset.season) === currentSeason() ? 0 : Number(b.dataset.season);
    render(...last);
    if (window.YearKm) YearKm.renderBoard();
  });

  document.querySelectorAll(".tabs__btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.dataset.tab === "club") load();
    })
  );

  window.ClubUI = { load, render, season };
})();
