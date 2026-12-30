// Стиль «1 січня» для «Фото з пробіжки»: новорічний забіг 2027 (гірлянда, кілометри, час, темп і контур маршруту).
// photo.js передає сюди canvas і свої помічники; тут лише малювання.
(function () {
  const ORANGE = "#f85a0a";
  const BLUE = "#1f6fc4";
  const YELLOW = "#ffc21a";
  const INK = "#26262b";

  const img = (src) => {
    const i = new Image();
    i.src = src;
    return i;
  };
  const IMG = {
    logoW: img("assets/logo-np-white.png"),
  };

  // Маршрут забігу (обведений зі Strava): коло 1 ≈ 17 км, коло 2 ≈ 10 км
  const L1 = [543,770,512,735,465,775,330,885,298,910,268,916,255,905,240,800,205,540,180,365,170,293,120,225,47,135,105,92,168,52,188,60,205,55,400,75,600,97,768,113,806,96,822,205,880,247,882,330,893,385,970,450,1053,510,1170,438,1290,360,1300,372,1311,522,1190,603,1150,612,1100,640,1075,645,1040,630,1025,612,990,600,983,570,960,553,930,547,900,555,870,590,790,695,787,730,700,718,675,705,653,688,620,715,580,745,543,770];
  const L2 = [553,800,586,778,626,749,655,727,671,739,698,752,787,757,940,762,1190,830,1158,960,1053,937,1063,990,1063,1050,1053,1120,1015,1137,965,1132,910,1178,825,1168,780,1188,735,1225,710,1265,675,1290,628,1295,625,1240,638,1200,635,1105,600,1030,592,985,622,878,570,858,537,852,533,806,553,800];

  // Напис Oswald; y — базова лінія. Повертає ширину
  function O(g, s, x, y, size, o) {
    o = o || {};
    g.save();
    g.font = `${o.wt || 700} ${size}px Oswald, sans-serif`;
    g.textBaseline = "alphabetic";
    const chars = [...String(s)];
    const ls = (o.em || 0) * size;
    const total = chars.reduce((a, c) => a + g.measureText(c).width + ls, 0) - ls;
    let k = 1;
    if (o.max && total > o.max) k = o.max / total;
    let px = o.align === "right" ? x - total * k : o.align === "center" ? x - (total * k) / 2 : x;
    g.translate(px, y);
    g.scale(k, k);
    px = 0;
    if (o.shadow) {
      g.shadowColor = "rgba(0,0,0,.45)";
      g.shadowBlur = o.shadow;
    }
    chars.forEach((c) => {
      if (o.stroke) {
        g.strokeStyle = o.color || "#fff";
        g.lineWidth = o.stroke;
        g.lineJoin = "round";
        g.strokeText(c, px, 0);
      } else {
        g.fillStyle = o.color || "#fff";
        g.fillText(c, px, 0);
      }
      px += g.measureText(c).width + ls;
    });
    g.restore();
    return total * k;
  }

  // 27 чи 10 км — за введеною відстанню (порожньо — 27)
  function dist(v) {
    const km = parseFloat(v.km);
    return km > 0 && km < 14 ? 10 : 27;
  }

  // Кілометри для великого напису: «27», «27,1»
  const kmText = (v) => (parseFloat(v.km) > 0 ? String(v.km).replace(".", ",").replace(/,0+$/, "") : String(dist(v)));

  function loop(g, pts, x, y, k, color, lw, halo) {
    g.save();
    g.lineJoin = g.lineCap = "round";
    g.beginPath();
    for (let i = 0; i < pts.length; i += 2) g[i ? "lineTo" : "moveTo"](x + pts[i] * k, y + pts[i + 1] * k);
    if (halo) {
      g.strokeStyle = halo;
      g.lineWidth = lw * 2;
      g.stroke();
    }
    g.strokeStyle = color;
    g.lineWidth = lw;
    g.stroke();
    g.restore();
  }

  // Гірлянда: провислий дріт і кольорові лампочки
  function garland(g, x0, x1, y, sag, n, r) {
    const seg = 3;
    const cols = [ORANGE, YELLOW, BLUE, "#ffffff"];
    const sw = (x1 - x0) / seg;
    const at = (t) => {
      const s = Math.min(seg - 1, Math.floor(t * seg));
      const u = t * seg - s;
      return [x0 + (s + u) * sw, y + sag * 4 * u * (1 - u)];
    };
    g.save();
    g.strokeStyle = INK;
    g.lineWidth = Math.max(2, r * 0.28);
    g.beginPath();
    for (let i = 0; i <= 90; i++) {
      const [px, py] = at(i / 90);
      g[i ? "lineTo" : "moveTo"](px, py);
    }
    g.stroke();
    for (let i = 0; i < n; i++) {
      const [px, py] = at((i + 0.5) / n);
      g.fillStyle = INK;
      g.fillRect(px - r * 0.36, py - r * 0.1, r * 0.72, r * 0.7);
      g.shadowColor = cols[i % 4];
      g.shadowBlur = r * 1.4;
      g.fillStyle = cols[i % 4];
      g.beginPath();
      g.ellipse(px, py + r * 1.45, r * 0.72, r, 0, 0, 7);
      g.fill();
      g.shadowBlur = 0;
    }
    g.restore();
  }

  // Сніг: ті самі сніжинки щоразу (без Math.random, щоб картинка не «стрибала» під час набору)
  function snow(g, x, y, w, h, n) {
    let s = 11;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.save();
    g.fillStyle = "#fff";
    for (let i = 0; i < n; i++) {
      g.globalAlpha = 0.35 + 0.55 * r();
      g.beginPath();
      g.arc(x + r() * w, y + r() * h, 2 + 6 * r() * r(), 0, 7);
      g.fill();
    }
    g.restore();
  }

  // Логотип забігу — без слова Premium
  function logo(g, x, y, h, color) {
    const i = color ? IMG.logoC : IMG.logoW;
    if (i.complete && i.naturalWidth) g.drawImage(i, x, y, (h * i.naturalWidth) / i.naturalHeight, h);
  }

  function shade(g, H, y0, y1, a) {
    g.fillStyle = H.linear(g, 0, y0, 0, y1, [[0, `rgba(14,18,34,${a})`], [1, "rgba(14,18,34,0)"]]);
    g.fillRect(0, Math.min(y0, y1), H.w, Math.abs(y1 - y0));
  }

  function top(g, H) {
    const { w, M, S } = H;
    const y = S ? 150 : M;
    logo(g, M, y - 6, S ? 96 : 80);
    O(g, "НОВОРІЧНИЙ ЗАБІГ", w - M, y + (S ? 36 : 30), S ? 42 : 36, { align: "right", em: 0.02, shadow: 12 });
    O(g, "01.01.2027", w - M, y + (S ? 84 : 70), S ? 36 : 30, { align: "right", em: 0.04, color: YELLOW, shadow: 12 });
  }

  function draw(g, H) {
    const { w, h, M, S, v } = H;
    const is27 = dist(v) === 27;
    H.paintPhoto(g, H.fmt, H.photo);
    shade(g, H, 0, S ? 620 : 400, 0.55);
    snow(g, 0, 0, w, h - (S ? 600 : 400), S ? 90 : 70);

    // Шапка: гірлянда, логотип, назва й дата
    garland(g, -20, w + 20, S ? 96 : -6, S ? 60 : 44, 24, S ? 17 : 15);
    const ty = S ? 226 : 98;
    logo(g, M, ty - 8, S ? 100 : 86);
    O(g, "НОВОРІЧНИЙ ЗАБІГ", w - M, ty + (S ? 38 : 33), S ? 46 : 40, { align: "right", em: 0.02, shadow: 12 });
    O(g, "01.01.2027", w - M, ty + (S ? 90 : 77), S ? 40 : 34, { align: "right", em: 0.04, color: YELLOW, shadow: 12 });

    // Діагональ: помаранчева для 27 км, синя для 10 км
    const ph = S ? 560 : 350;
    const poly = (dy) => {
      g.beginPath();
      g.moveTo(0, h - ph + 60 + dy);
      g.lineTo(w, h - ph - 50 + dy);
      g.lineTo(w, h);
      g.lineTo(0, h);
      g.closePath();
    };
    g.fillStyle = "#fff";
    poly(-14);
    g.fill();
    g.fillStyle = H.linear(g, 0, h - ph, w, h, is27 ? [[0, "#ff7a1f"], [1, ORANGE]] : [[0, "#3f8fe0"], [1, BLUE]]);
    poly(0);
    g.fill();

    // Контур маршруту: перше коло напівпрозоре, якщо людина бігла лише друге
    const k = (S ? 430 : 300) / 1264;
    const rx = w - M - 1311 * k;
    const ry = h - ph + (S ? 34 : 22) - 52 * k;
    const lw = S ? 11 : 9;
    loop(g, L1, rx, ry, k, is27 ? "#fff" : "rgba(255,255,255,.35)", lw);
    loop(g, L2, rx, ry, k, YELLOW, lw);
    g.fillStyle = "#fff";
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(rx + 543 * k, ry + 785 * k, S ? 15 : 13, 0, 7);
    g.fill();
    g.stroke();

    // Кілометри, час, темп
    const by = h - (S ? 270 : 128);
    const kw = O(g, kmText(v), M - 6, by, S ? 256 : 182, { max: S ? 480 : 420 });
    O(g, "КМ", M + kw + 14, by, S ? 100 : 76);
    let x = M;
    const sy = by + (S ? 92 : 78);
    const fs = S ? 62 : 54;
    [["час", v.time], ["темп", v.pace]].forEach(([a, b]) => {
      if (!b || b === "—") return;
      const lab = H.T(g, a, x, sy - fs * 0.6, fs * 0.5, 600, { alpha: 0.9 });
      x += lab + 14 + O(g, b, x + lab + 14, sy, fs) + 44;
    });

    if (S) O(g, "Rankova Studio, Рівне", M, h - 92, 34, { wt: 600 });
  }

  // У перші дні року стиль «1 січня» вибрано одразу
  function isSeason(now) {
    const t = (now || new Date()).getTime();
    return t >= Date.UTC(2026, 11, 31, 22) && t < Date.UTC(2027, 0, 7, 22);
  }

  window.NYPhoto = { style: { id: "ny", name: "1 січня" }, images: Object.values(IMG), isSeason, draw };
})();
