// Картка «Мої недільні пробіжки» на головній: лише для прив'язаного учасника клубу.
(function () {
  const $ = (id) => document.getElementById(id);
  let shownFor = "";
  let loadedAt = 0;

  async function update() {
    const card = $("member-card");
    const id = window.Account && Account.enabled() && Account.state.signedIn ? Account.state.athleteId : "";
    if (!id) {
      card.hidden = true;
      shownFor = "";
      return;
    }
    if (shownFor === id && Date.now() - loadedAt < 60000) return;
    try {
      const { db } = await Leaderboard.connect();
      const snap = await db.collection("club").doc("public").get();
      const year = Number(Kyiv.today().slice(0, 4));
      const count = Club.stats(snap.exists ? snap.data() : null).runs.filter((r) => Club.seasonOf(r) === year && r.present.includes(id)).length;
      const next = window.nextReward(count);
      const left = next ? next.runs - count : 0;
      $("member-year").textContent = year;
      $("member-count").textContent = count;
      $("member-next").textContent = next
        ? `До нагороди «${next.name}» ${next.icon} ще ${left} ${Club.plural(left, "пробіжка", "пробіжки", "пробіжок")}`
        : "Усі нагороди сезону отримано 🏁";
      $("member-bar").style.width = `${next ? Math.round((count / next.runs) * 100) : 100}%`;
      card.hidden = false;
      shownFor = id;
      loadedAt = Date.now();
    } catch (e) {}
  }

  if (window.Account) Account.onChange(update);
  document.addEventListener("titan:tab", (e) => {
    if (e.detail === "home") update();
  });
  update();
})();
