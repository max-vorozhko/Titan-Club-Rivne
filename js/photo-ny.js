// Шаблон «Новорічний забіг» для «Фото з пробіжки»: фото на весь кадр, тепле світло гірлянди, сніг і велике «2027».
// photo.js передає сюди canvas і фото; тут лише малювання.
(function () {
  const ORANGE = "#ff5f0f";
  const YELLOW = "#ffc21a";
  const BLUE = "#2f8cf0";
  const DARK = "13,14,22";

  const img = (src) => {
    const i = new Image();
    i.src = src;
    return i;
  };
  const IMG = { logo: img("assets/logo-np-white.png"), rankova: img("assets/rankova-studio.png") };

  // Сталий «випадок»: світло й сніг однакові щоразу й не миготять під час зсуву фото
  function rnd(seed) {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }

  const font = (size, wt) => `${wt || 700} ${size}px Oswald, sans-serif`;

  function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  // Напис; y — базова лінія, em — інтервал між літерами. Повертає ширину
  function O(g, s, x, y, size, o) {
    o = o || {};
    g.font = font(size, o.wt);
    g.textBaseline = "alphabetic";
    const ls = (o.em || 0) * size;
    const chars = [...s];
    const ws = chars.map((c) => g.measureText(c).width);
    const total = ws.reduce((a, b) => a + b, 0) + ls * (chars.length - 1);
    let px = o.align === "right" ? x - total : x;
    g.fillStyle = o.color || "#fff";
    chars.forEach((c, i) => {
      g.fillText(c, px, y);
      px += ws[i] + ls;
    });
    return total;
  }

  function glow(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(0.35, `rgba(${rgb},${a * 0.35})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  // Вогник поза фокусом: рівний диск із яскравішим краєм, як в об'єктиві
  function bokeh(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a * 0.55})`);
    gr.addColorStop(0.82, `rgba(${rgb},${a * 0.75})`);
    gr.addColorStop(0.93, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  }

  // Шар світла (накладається режимом screen): гірлянда у фокусі, розмиті вогні по кутах, сніг
  function lights(w, h, S) {
    const c = canvas(w, h);
    const g = c.getContext("2d");
    g.globalCompositeOperation = "lighter";
    const warm = ["255,176,84", "255,148,48", "255,206,130", "255,120,30"];
    const r = rnd(41);
    const k = S ? 1.15 : 1;

    // тепле сяйво згори
    glow(g, w * 0.04, 0, 560 * k, "255,130,40", 0.42);
    glow(g, w * 0.98, 0, 620 * k, "255,150,60", 0.4);

    // розмиті вогні: великі в кутах, до центру меншають і рідшають
    for (let i = 0; i < 34; i++) {
      const side = i % 2 ? 1 : -1;
      const d = r() * r();
      const x = side < 0 ? d * w * 0.42 : w - d * w * 0.42;
      const y = r() * r() * (S ? 760 : 560) - 10;
      const away = Math.min(1, Math.abs(x - w / 2) / (w / 2));
      bokeh(g, x, y, (12 + 44 * r()) * (0.4 + 0.6 * away) * k, warm[i % 4], 0.12 + 0.24 * r() * away);
    }

    // дві нитки гірлянди
    const wire = (x0, y0, x1, y1, sag, n, size) => {
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t + sag * 4 * t * (1 - t);
        glow(g, x, y, size * 9, "255,150,50", 0.55);
        glow(g, x, y, size * 3.2, "255,214,150", 0.95);
        g.fillStyle = "#fff6e2";
        g.beginPath();
        g.arc(x, y, size, 0, 7);
        g.fill();
      }
    };
    const y0 = S ? 60 : 6;
    wire(-30, y0 + 70, w * 0.55, y0 - 90, 100 * k, 11, 6 * k);
    wire(w * 0.52, y0 - 60, w + 30, y0 + 120, 70 * k, 9, 7.5 * k);

    // сніг: далекий дрібний, середній і кілька великих розмитих пластівців біля країв
    const flakes = (n, r0, r1, a, edge) => {
      for (let i = 0; i < n; i++) {
        let x = r();
        if (edge) x = x < 0.5 ? x * 0.36 : 1 - (1 - x) * 0.36;
        const y = r() * h;
        const rr = r0 + (r1 - r0) * r();
        // там, де зазвичай обличчя, снігу майже немає
        if (Math.hypot((x - 0.5) / 0.42, (y / h - 0.32) / 0.2) < 1 && i % 6) continue;
        const gr = g.createRadialGradient(x * w, y, 0, x * w, y, rr);
        gr.addColorStop(0, `rgba(255,255,255,${a})`);
        gr.addColorStop(edge ? 0.3 : 0.6, `rgba(255,255,255,${a * 0.8})`);
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.fillRect(x * w - rr, y - rr, 2 * rr, 2 * rr);
      }
    };
    flakes(150, 2, 4.5, 0.55);
    flakes(46, 4, 8, 0.7, true);
    flakes(13, 16, 34, 0.32, true);
    return c;
  }

  // Шар напису: «2027» на всю ширину, над ним назва й дата, під ним дистанція й логотип
  function title(w, h, S, is27) {
    const c = canvas(w, h);
    const g = c.getContext("2d");
    const M = 60;
    const W = w - 2 * M;
    // розмір — щоб чотири цифри рівно заповнили ширину
    g.font = font(100);
    const m = (s) => g.measureText(s);
    const size = (W / (m("2027").width - 6)) * 100;
    const cap = size * 0.81;
    const base = S ? 1500 : h - 160;

    const fall = g.createLinearGradient(0, base - cap - (S ? 420 : 330), 0, base);
    fall.addColorStop(0, `rgba(${DARK},0)`);
    fall.addColorStop(0.55, `rgba(${DARK},.55)`);
    fall.addColorStop(1, `rgba(${DARK},.92)`);
    g.fillStyle = fall;
    g.fillRect(0, 0, w, base);
    g.fillStyle = `rgba(${DARK},.92)`;
    g.fillRect(0, base, w, h - base);

    g.font = font(size);
    const x20 = M - size * 0.03;
    const x27 = x20 + g.measureText("20").width;
    g.lineJoin = "round";
    g.strokeStyle = "#fff";
    g.lineWidth = 6;
    g.strokeText("20", x20, base);
    g.save();
    g.shadowColor = "rgba(255,95,15,.55)";
    g.shadowBlur = 60;
    const fire = g.createLinearGradient(0, base - cap, 0, base);
    fire.addColorStop(0, "#ff7d2b");
    fire.addColorStop(1, ORANGE);
    g.fillStyle = fire;
    g.fillText("27", x27, base);
    g.restore();

    const ty = base - cap - 34;
    O(g, "НОВОРІЧНИЙ ЗАБІГ", M, ty, 58, { em: 0.02 });
    O(g, "01.01.2027", w - M, ty, 58, { align: "right", em: 0.02, wt: 500 });

    const by = base + 104;
    O(g, is27 ? "27 КМ" : "10 КМ", M, by, 78, { color: is27 ? YELLOW : BLUE });
    // Клуб і партнер — білим
    const mark = (i, right, y, lh) => {
      if (!i.complete || !i.naturalWidth) return 0;
      const lw = (lh * i.naturalWidth) / i.naturalHeight;
      const t = canvas(Math.ceil(lw), Math.ceil(lh));
      const tg = t.getContext("2d");
      tg.drawImage(i, 0, 0, lw, lh);
      if (i === IMG.rankova) {
        tg.globalCompositeOperation = "source-in";
        tg.fillStyle = "#fff";
        tg.fillRect(0, 0, t.width, t.height);
      }
      g.drawImage(t, right - lw, y);
      if (i === IMG.rankova) g.drawImage(t, right - lw, y); // напис у файлі напівпрозорий
      return lw;
    };
    const lw = mark(IMG.logo, w - M, by - 88, 108);
    mark(IMG.rankova, w - M - lw - 44, by - 68, 70);
    return c;
  }

  let cache = {};
  const once = (key, fn) => cache[key] || (cache[key] = fn());

  // Фото: вертикальне — від верху, горизонтальне (групове) — нижчою смугою, щоб не обрізати людей.
  // Краї смуги м'яко переходять у розмите продовження того самого кадру.
  function photo(g, H) {
    const { w, h } = H;
    const S = H.fmt === "story";
    const land = H.photo.width / H.photo.height > 1.15;
    const [y, ph] = land ? (S ? [330, 900] : [0, 930]) : S ? [0, 1500] : [0, h];

    const tiny = canvas(27, Math.round((27 * h) / w));
    const tg = tiny.getContext("2d");
    const s = Math.max(tiny.width / H.photo.width, tiny.height / H.photo.height);
    tg.drawImage(H.photo, (tiny.width - H.photo.width * s) / 2, (tiny.height - H.photo.height * s) / 2, H.photo.width * s, H.photo.height * s);
    g.imageSmoothingQuality = "high";
    g.drawImage(tiny, 0, 0, w, h);
    g.fillStyle = `rgba(${DARK},.45)`;
    g.fillRect(0, 0, w, h);

    const strip = canvas(w, ph);
    const sg = strip.getContext("2d");
    H.cover(sg, 0, 0, w, ph);
    sg.globalCompositeOperation = "destination-in";
    const m = sg.createLinearGradient(0, 0, 0, ph);
    m.addColorStop(0, y ? "rgba(0,0,0,0)" : "#000");
    m.addColorStop(0.14, "#000");
    m.addColorStop(y + ph < h ? 0.84 : 1, "#000");
    m.addColorStop(1, y + ph < h ? "rgba(0,0,0,0)" : "#000");
    sg.fillStyle = m;
    sg.fillRect(0, 0, w, ph);
    g.drawImage(strip, 0, y);
  }

  // H: w, h, fmt, photo, dist (27|10), cover(ctx, x, y, w, h) — кадрування з масштабом і зсувом
  function draw(g, H) {
    const { w, h } = H;
    const S = H.fmt === "story";
    photo(g, H);

    // Кіношний тон: холодні тіні, тепле світло згори, темніші краї
    g.save();
    g.globalCompositeOperation = "soft-light";
    const tone = g.createLinearGradient(0, 0, w * 0.35, h);
    tone.addColorStop(0, "rgba(255,160,90,.42)");
    tone.addColorStop(0.45, "rgba(255,190,130,.16)");
    tone.addColorStop(1, "rgba(20,30,80,.6)");
    g.fillStyle = tone;
    g.fillRect(0, 0, w, h);
    g.restore();
    const vig = g.createRadialGradient(w / 2, h * 0.4, w * 0.42, w / 2, h * 0.42, h * 0.72);
    vig.addColorStop(0, `rgba(${DARK},0)`);
    vig.addColorStop(1, `rgba(${DARK},.46)`);
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);
    const top = g.createLinearGradient(0, 0, 0, S ? 460 : 300);
    top.addColorStop(0, `rgba(${DARK},.62)`);
    top.addColorStop(1, `rgba(${DARK},0)`);
    g.fillStyle = top;
    g.fillRect(0, 0, w, S ? 460 : 300);

    const is27 = H.dist !== 10;
    g.drawImage(once("t" + H.fmt + is27, () => title(w, h, S, is27)), 0, 0, w, h);
    g.save();
    g.globalCompositeOperation = "screen";
    g.drawImage(once("l" + H.fmt, () => lights(w, h, S)), 0, 0, w, h);
    g.restore();
  }

  // До 7 січня шаблон вибрано одразу, щойно відкриваєш «Фото»
  function isSeason(now) {
    return (now || new Date()).getTime() < Date.UTC(2027, 0, 7, 22);
  }

  window.NYPhoto = {
    style: { id: "ny", name: "Новорічний" },
    images: Object.values(IMG),
    isSeason,
    draw,
    reset: () => (cache = {}), // шрифти чи логотип довантажились — перемалювати шари
  };
})();
