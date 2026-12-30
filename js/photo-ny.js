// Шаблон «Новорічний забіг» для «Фото з пробіжки»: фото учасника в зимовій рамці
// (ялинова гірлянда вгорі, засніжений пагорб із назвою забігу внизу).
// photo.js передає сюди canvas і фото; тут лише малювання.
(function () {
  const ORANGE = "#f85a0a";
  const BLUE = "#1f6fc4";
  const YELLOW = "#ffc21a";
  const INK = "#26262b";
  const NIGHT = "#1b2036";

  const img = (src) => {
    const i = new Image();
    i.src = src;
    return i;
  };
  const IMG = { logo: img("assets/logo-np.png"), rankova: img("assets/rankova-studio.png") };

  // Сталий «випадок»: рамка однакова щоразу й не миготить під час зсуву фото
  function rnd(seed) {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }

  // Напис Oswald; y — базова лінія. Повертає ширину
  function O(g, s, x, y, size, o) {
    o = o || {};
    g.save();
    g.font = `700 ${size}px Oswald, sans-serif`;
    g.textBaseline = "alphabetic";
    const width = g.measureText(s).width;
    const px = o.align === "right" ? x - width : o.align === "center" ? x - width / 2 : x;
    if (o.stroke) {
      g.strokeStyle = o.color || INK;
      g.lineWidth = o.stroke;
      g.lineJoin = "round";
      g.strokeText(s, px, y);
    } else {
      g.fillStyle = o.color || INK;
      g.fillText(s, px, y);
    }
    g.restore();
    return width;
  }

  function pic(g, i, x, y, h, align) {
    if (!i.complete || !i.naturalWidth) return;
    const w = (h * i.naturalWidth) / i.naturalHeight;
    g.drawImage(i, align === "right" ? x - w : x, y, w, h);
  }

  // Ялинова гілка вздовж кривої at(t) → [x, y]: кілька шарів хвої від темної до світлої
  function fir(g, at, len, thick, seed) {
    const r = rnd(seed);
    const greens = ["#0f3029", "#17463a", "#226150", "#2f7c64"];
    g.save();
    g.lineCap = "round";
    greens.forEach((c, layer) => {
      g.strokeStyle = c;
      g.lineWidth = 4.2 - layer * 0.6;
      const n = Math.round(len * (layer < 2 ? 0.75 : 0.45));
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const t = r();
        const [x, y] = at(t);
        const [x2, y2] = at(Math.min(1, t + 0.01));
        const dir = Math.atan2(y2 - y, x2 - x) + (r() < 0.5 ? 1 : -1) * (0.45 + r() * 1.0);
        const l = thick * (0.55 + 0.5 * r()) * (1 - layer * 0.13);
        const ox = (r() - 0.5) * 10;
        const oy = (r() - 0.5) * thick * 0.5;
        g.moveTo(x + ox, y + oy);
        g.lineTo(x + ox + Math.cos(dir) * l, y + oy + Math.sin(dir) * l);
      }
      g.stroke();
    });
    g.restore();
  }

  function bulb(g, x, y, r, c) {
    g.save();
    g.fillStyle = INK;
    g.fillRect(x - r * 0.38, y - r * 1.7, r * 0.76, r * 0.8);
    g.shadowColor = c;
    g.shadowBlur = r * 2.4;
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, r * 0.78, r * 1.1, 0, 0, 7);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = "rgba(255,255,255,.65)";
    g.beginPath();
    g.ellipse(x - r * 0.25, y - r * 0.35, r * 0.16, r * 0.34, 0.3, 0, 7);
    g.fill();
    g.restore();
  }

  function ball(g, x, y, r, c, dark) {
    g.save();
    g.strokeStyle = "#e9d9a8";
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(x, y - r - 46);
    g.lineTo(x, y - r);
    g.stroke();
    g.fillStyle = "#e8c65a";
    g.fillRect(x - r * 0.2, y - r * 1.2, r * 0.4, r * 0.3);
    const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    gr.addColorStop(0, "#fff");
    gr.addColorStop(0.22, c);
    gr.addColorStop(1, dark);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    g.restore();
  }

  // Верх рамки: ялинова гірлянда з лампочками й кульками
  function garland(g, w, y) {
    const swag = (x0, x1, y0, y1, sag) => (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + sag * 4 * t * (1 - t)];
    const left = swag(-30, w / 2 + 10, y + 6, y - 6, 62);
    const right = swag(w / 2 - 10, w + 30, y - 6, y + 6, 62);
    const cornerL = swag(14, 40, y - 10, y + 235, 0);
    const cornerR = swag(w - 14, w - 40, y - 10, y + 235, 0);
    g.save();
    g.shadowColor = "rgba(8,14,24,.35)";
    g.shadowBlur = 14;
    g.shadowOffsetY = 6;
    fir(g, cornerL, 250, 50, 77);
    fir(g, cornerR, 250, 50, 91);
    fir(g, left, 600, 60, 13);
    fir(g, right, 600, 60, 29);
    g.restore();
    const cols = [YELLOW, ORANGE, "#fff3d0", BLUE];
    [left, right].forEach((at, k) => {
      for (let i = 0; i < 8; i++) {
        const [x, yy] = at((i + 0.6) / 8.2);
        bulb(g, x, yy + 26 + (i % 2) * 14, 13, cols[(i + k * 2) % 4]);
      }
    });
    ball(g, 62, y + 268, 34, "#ff7a2a", "#b93a00");
    ball(g, w - 62, y + 268, 34, "#ffd34d", "#c98a00");
    ball(g, w / 2, y + 92, 28, "#3f8fe0", "#0f4585");
  }

  function tree(g, x, y, h, dark) {
    const w = h * 0.68;
    g.save();
    g.translate(x, y);
    g.fillStyle = "#3d2a20";
    g.fillRect(-h * 0.035, -h * 0.1, h * 0.07, h * 0.14);
    [[1, 0.06, 0.5], [0.8, 0.3, 0.72], [0.56, 0.54, 1]].forEach(([k, b, t], i) => {
      const hw = (w * k) / 2;
      const yb = -h * b;
      const yt = -h * t;
      g.fillStyle = dark ? ["#143a33", "#18443b", "#1c4f44"][i] : ["#1b5145", "#216050", "#28705d"][i];
      g.beginPath();
      g.moveTo(0, yt);
      g.lineTo(hw, yb);
      g.quadraticCurveTo(0, yb + h * 0.06, -hw, yb);
      g.closePath();
      g.fill();
      // снігова шапка на кожному ярусі
      const s = i === 2 ? 0.46 : 0.62;
      const q = (u) => [hw * u, yt + (yb - yt) * u];
      const [sx, sy] = q(s);
      g.fillStyle = "#f4f8fd";
      g.beginPath();
      g.moveTo(0, yt);
      g.lineTo(sx, sy);
      g.quadraticCurveTo(sx * 0.55, sy - h * 0.055, sx * 0.3, sy + h * 0.012);
      g.quadraticCurveTo(0, sy - h * 0.06, -sx * 0.35, sy + h * 0.016);
      g.quadraticCurveTo(-sx * 0.6, sy - h * 0.055, -sx, sy);
      g.closePath();
      g.fill();
    });
    g.restore();
  }

  // Бігун, як на афіші забігу: h — зріст, y — земля
  function runner(g, x, y, h, body, dark, hat) {
    const k = h / 100;
    const limb = (pts, c, lw) => {
      g.strokeStyle = c;
      g.lineWidth = lw * k;
      g.beginPath();
      pts.forEach(([a, b], i) => g[i ? "lineTo" : "moveTo"](x + a * k, y - b * k));
      g.stroke();
    };
    g.save();
    g.lineCap = g.lineJoin = "round";
    limb([[8, 66], [-6, 56], [-10, 44]], dark, 8);
    limb([[0, 42], [-12, 24], [-34, 28]], dark, 10);
    limb([[8, 68], [1, 43]], body, 17);
    limb([[1, 42], [20, 32], [18, 5]], body, 10);
    limb([[9, 67], [20, 52], [32, 62]], body, 8);
    g.fillStyle = "#e8b48f";
    g.beginPath();
    g.arc(x + 14 * k, y - 86 * k, 9 * k, 0, 7);
    g.fill();
    g.fillStyle = hat;
    g.beginPath();
    g.arc(x + 14 * k, y - 87 * k, 9.6 * k, Math.PI, 0);
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(x + 12 * k, y - 98 * k, 3.6 * k, 0, 7);
    g.fill();
    g.restore();
  }

  function hill(g, w, h, y0, y1, y2, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, y0);
    g.bezierCurveTo(w * 0.3, y1, w * 0.65, y2, w, y0 - 14);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.fill();
  }

  function snow(g, w, y0, y1, n, seed) {
    const r = rnd(seed);
    g.save();
    g.fillStyle = "#fff";
    for (let i = 0; i < n; i++) {
      // густіше біля країв, щоб сніжинки не сідали на обличчя
      let x = r();
      x = r() < 0.7 ? (x < 0.5 ? x * 0.5 : 1 - (1 - x) * 0.5) : x;
      g.globalAlpha = 0.5 + 0.45 * r();
      g.beginPath();
      g.arc(x * w, y0 + r() * (y1 - y0), 2 + 5 * r() * r(), 0, 7);
      g.fill();
    }
    g.restore();
  }

  // Зони фото: вертикальне — від самого верху, горизонтальне (групове) — під гірляндою, щоб менше обрізати
  const wide = (p) => p.width / p.height > 1.15;
  function zone(H) {
    const S = H.fmt === "story";
    if (!wide(H.photo)) return S ? [0, 1440] : [0, 1090];
    return S ? [420, 960] : [130, 960];
  }

  // Рамка (без фото) малюється один раз і тримається в пам'яті: повзунки фото працюють плавно
  let cache = {};
  function frame(H, is27) {
    const { w, h, fmt } = H;
    const land = wide(H.photo);
    const key = [fmt, is27, land].join();
    if (cache[key]) return cache[key];
    const S = fmt === "story";
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    const base = S ? 1350 : 1010; // гребінь пагорба

    if (land) {
      const zy = zone(H)[0];
      const sky = g.createLinearGradient(0, 0, 0, zy);
      sky.addColorStop(0, "#10142a");
      sky.addColorStop(1, NIGHT);
      g.fillStyle = sky;
      g.fillRect(0, 0, w, zy);
      g.fillStyle = "#fff";
      g.fillRect(0, zy - 8, w, 8);
      snow(g, w, 0, zy - 10, S ? 70 : 24, 5);
    }
    snow(g, w, land ? zone(H)[0] : 0, base, S ? 90 : 70, 11);
    garland(g, w, S ? 40 : 14);

    // Пагорб, ялинки, бігуни
    tree(g, 176, base + 34, S ? 210 : 170, true);
    tree(g, w - 190, base + 26, S ? 200 : 160, true);
    hill(g, w, h, base + 14, base - 6, base + 58, "#c9d8ec");
    tree(g, 62, base + 74, S ? 320 : 260);
    tree(g, w - 58, base + 70, S ? 330 : 270);
    hill(g, w, h, base + 52, base + 14, base + 74, "#ffffff");
    const rh = S ? 104 : 88;
    [[0.3, ORANGE, "#c24300", BLUE], [0.4, "#33333b", "#1d1d22", ORANGE], [0.5, "#2f82d8", "#175495", YELLOW], [0.6, ORANGE, "#c24300", INK], [0.7, "#33333b", "#1d1d22", YELLOW]].forEach(([fx, b, d, hat], i) =>
      runner(g, w * fx, base + 46 + i * 3, rh, b, d, hat)
    );
    const shade = g.createLinearGradient(0, base + 90, 0, h);
    shade.addColorStop(0, "rgba(201,216,236,0)");
    shade.addColorStop(1, "rgba(201,216,236,.75)");
    g.fillStyle = shade;
    g.fillRect(0, base + 90, w, h - base - 90);

    // Назва забігу
    const fs = 188;
    const ts = 81;
    g.font = `700 ${fs}px Oswald, sans-serif`;
    const w20 = g.measureText("20").width;
    const w27 = g.measureText("27").width;
    g.font = `700 ${ts}px Oswald, sans-serif`;
    const wt = g.measureText("НОВОРІЧНИЙ").width;
    const gap = 36;
    const x = (w - (w20 + w27 + gap + wt)) / 2;
    const by = S ? 1610 : 1250;
    const cap = 0.81; // висота великих літер Oswald
    O(g, "20", x, by, fs, { stroke: 6 });
    O(g, "27", x + w20, by, fs, { color: ORANGE });
    const tx = x + w20 + w27 + gap;
    O(g, "НОВОРІЧНИЙ", tx, by - fs * cap + ts * cap, ts);
    const zw = O(g, "ЗАБІГ", tx, by, ts);
    const px = tx + zw + 24;
    const ph = ts * cap;
    g.fillStyle = is27 ? ORANGE : BLUE;
    g.fillRect(px, by - ph, tx + wt - px, ph);
    O(g, is27 ? "27 КМ" : "10 КМ", (px + tx + wt) / 2, by - ph / 2 + 20, 49, { align: "center", color: "#fff" });

    // Підпис: клуб, дата, партнер
    const ry = by + (S ? 40 : 20);
    const lh = S ? 96 : 68;
    pic(g, IMG.logo, x, ry, lh);
    O(g, "01.01.2027 · РІВНЕ", w / 2, ry + lh / 2 + 13, S ? 40 : 34, { align: "center" });
    pic(g, IMG.rankova, tx + wt, ry + lh * 0.1, lh * 0.8, "right");
    return (cache[key] = c);
  }

  // H: w, h, fmt, photo, dist (27|10), cover — помічник photo.js із масштабом і зсувом
  function draw(g, H) {
    const [y, ph] = zone(H);
    g.fillStyle = NIGHT;
    g.fillRect(0, 0, H.w, H.h);
    g.save();
    g.beginPath();
    g.rect(0, y, H.w, ph);
    g.clip();
    H.cover(0, y, H.w, ph);
    g.restore();
    g.drawImage(frame(H, H.dist !== 10), 0, 0, H.w, H.h);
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
    reset: () => (cache = {}), // шрифти чи логотипи довантажились — перемалювати рамку
  };
})();
