/* SquashProgress — движок. Контент живёт в data.js (window.SQ). */
(() => {
  "use strict";
  const D = window.SQ;
  const KEY = "squash_progress_v1";

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const uid = () => Math.random().toString(36).slice(2, 10);
  // Даты — строки YYYY-MM-DD по МЕСТНОМУ времени. toISOString() давал UTC:
  // в Москве после полуночи «сегодня» было вчера, а понедельник превращался в воскресенье.
  const p2 = (n) => String(n).padStart(2, "0");
  const ymd = (x) =>
    `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
  const parseD = (d) => new Date(d + "T00:00:00");
  const today = () => ymd(new Date());
  const fmt = (d) =>
    d && !isNaN(parseD(d))
      ? parseD(d).toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "short",
        })
      : "—";
  const dayMs = 86400000;
  const monday = (d) => {
    const x = parseD(d);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return ymd(x);
  };
  const addDays = (d, n) => {
    const x = parseD(d);
    x.setDate(x.getDate() + n);
    return ymd(x);
  };
  // разница в днях по календарю (без сдвига на летнее время)
  const daysBetween = (a, b) =>
    Math.round(
      (Date.UTC(...b.split("-").map((v, i) => +v - (i === 1 ? 1 : 0))) -
        Date.UTC(...a.split("-").map((v, i) => +v - (i === 1 ? 1 : 0)))) /
        dayMs,
    );
  const skillName = (id) =>
    (D.SKILLS.find((s) => s.id === id) || {}).name || id;
  const drillById = (id) => D.DRILLS.find((d) => d.id === id);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const plural = (n, a, b, c) => {
    const m = n % 10,
      h = n % 100;
    return m === 1 && h !== 11
      ? a
      : m >= 2 && m <= 4 && (h < 10 || h >= 20)
        ? b
        : c;
  };

  // ---------- state ----------
  const blank = () => ({
    profile: { level: 1, weeklyTarget: 3, name: "" },
    sessions: [],
    matches: [],
    ratings: {},
    scores: {},
    goals: [],
    tech: {},
    plan: null,
  });
  // приводим данные (из хранилища или импорта) к ожидаемой форме, чтобы неполный файл ничего не ломал
  const normalize = (raw) => {
    const b = blank();
    const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const S2 = Object.assign(b, o);
    S2.profile = Object.assign(blank().profile, o.profile || {});
    if (!(S2.profile.weeklyTarget > 0)) S2.profile.weeklyTarget = 3;
    if (![1, 2, 3].includes(S2.profile.level)) S2.profile.level = 1;
    for (const k of ["sessions", "matches", "goals"])
      if (!Array.isArray(S2[k])) S2[k] = [];
    for (const k of ["ratings", "scores", "tech"])
      if (!S2[k] || typeof S2[k] !== "object" || Array.isArray(S2[k]))
        S2[k] = {};
    return S2;
  };
  let S;
  try {
    S = normalize(JSON.parse(localStorage.getItem(KEY) || "{}"));
  } catch {
    S = blank();
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  const toast = (msg) => {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2200);
  };

  const modal = (html, onMount) => {
    const dlg = $("#modal");
    // крестик идёт первым: на него падает фокус, и клавиатура телефона не выскакивает сама
    $("#modalBody").innerHTML =
      `<button class="dlg-x" data-close aria-label="Закрыть">✕</button>` + html;
    dlg.showModal();
    $$("[data-close]", dlg).forEach((b) => (b.onclick = () => dlg.close()));
    numericKeyboards(dlg);
    // поля со счётчиком: − значение +
    $$("input[data-step]", dlg).forEach((inp) => {
      const wrap = document.createElement("div");
      wrap.className = "stepper";
      inp.replaceWith(wrap);
      const mk = (txt, d) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = txt;
        b.onclick = () => {
          inp.value = Math.max(0, (+inp.value || 0) + d);
          inp.dispatchEvent(new Event("input"));
        };
        return b;
      };
      wrap.append(mk("−", -1), inp, mk("+", 1));
    });
    onMount && onMount(dlg);
  };
  // цифровая клавиатура на телефоне для числовых полей
  const numericKeyboards = (root) =>
    $$("input[type=number]", root).forEach(
      (i) =>
        (i.inputMode = i.step && i.step.includes(".") ? "decimal" : "numeric"),
    );

  // ---------- derived metrics ----------
  const curRating = (id) => {
    const h = S.ratings[id];
    return h && h.length ? h[h.length - 1].v : 0;
  };
  const load = (s) => (s.min || 0) * (s.rpe || 0); // session-RPE (Foster)
  const weeklyLoads = (n = 12) => {
    const res = [];
    let w = monday(today());
    for (let i = 0; i < n; i++) {
      res.unshift({ week: w, load: 0, min: 0, count: 0 });
      w = addDays(w, -7);
    }
    const idx = Object.fromEntries(res.map((r, i) => [r.week, i]));
    const all = [
      ...S.sessions,
      ...S.matches.map((m) => ({
        date: m.date,
        min: m.min || 45,
        rpe: m.rpe || 8,
      })),
    ];
    all.forEach((s) => {
      const i = idx[monday(s.date)];
      if (i !== undefined) {
        res[i].load += load(s);
        res[i].min += s.min || 0;
        res[i].count++;
      }
    });
    return res;
  };
  const loadStatus = () => {
    const w = weeklyLoads(5);
    const cur = w[4].load;
    const prev = w.slice(0, 4).map((x) => x.load);
    const chronic = prev.reduce((a, b) => a + b, 0) / 4;
    const T = D.LOAD_RULES;
    if (chronic < 1)
      return {
        cur,
        chronic,
        ratio: null,
        level: "info",
        text: "Недостаточно данных: нужно 2–4 недели записей, чтобы оценить нагрузку.",
      };
    const ratio = cur / chronic;
    if (ratio > T.high)
      return { cur, chronic, ratio, level: "warn", text: T.highText };
    if (ratio > T.caution)
      return { cur, chronic, ratio, level: "caution", text: T.cautionText };
    return { cur, chronic, ratio, level: "ok", text: T.okText };
  };
  const weekStreak = () => {
    let w = monday(today());
    let n = 0;
    const weeks = new Set(
      [...S.sessions, ...S.matches].map((s) => monday(s.date)),
    );
    if (!weeks.has(w)) w = addDays(w, -7);
    while (weeks.has(w)) {
      n++;
      w = addDays(w, -7);
    }
    return n;
  };
  const matchResult = (m) => {
    let a = 0,
      b = 0;
    (m.games || []).forEach(([x, y]) => (x > y ? a++ : y > x ? b++ : 0));
    // счёт не указан — ни победа, ни поражение
    const known = a + b > 0;
    return { a, b, known, win: known && a > b, loss: known && b > a };
  };
  const weakestSkills = (n = 2, pool = D.SKILLS) => {
    const rated = pool.map((s) => ({ s, v: curRating(s.id) || 0 }));
    // нерейтингованные считаем «неизвестными» — в конец, если есть оценённые
    const anyRated = rated.some((x) => x.v > 0);
    return rated
      .sort(
        (a, b) =>
          (anyRated ? (a.v || 99) - (b.v || 99) : 0) ||
          (a.s.prio || 9) - (b.s.prio || 9),
      )
      .slice(0, n)
      .map((x) => x.s);
  };
  const bestScore = (id) => {
    const h = S.scores[id] || [];
    return h.length ? Math.max(...h.map((x) => x.v)) : null;
  };
  const lastScores = (id, n = 5) => (S.scores[id] || []).slice(-n);
  const benchFor = (d) =>
    d.metric && d.metric.bench
      ? d.metric.bench[Math.min(S.profile.level, 3) - 1]
      : null;
  const masteryReached = (d) => {
    // Challenge Point (Guadagnoli & Lee): 2 последних результата ≥ ориентира уровня → усложняй
    const b = benchFor(d);
    const l = lastScores(d.id, 2);
    return b != null && l.length >= 2 && l.every((x) => x.v >= b);
  };
  const struggling = (d) => {
    // 2 последних результата < 50% ориентира → упрости
    const b = benchFor(d);
    const l = lastScores(d.id, 2);
    return b != null && l.length >= 2 && l.every((x) => x.v < b * 0.5);
  };

  // ---------- charts (SVG) ----------
  const barChart = (
    data,
    {
      w = 520,
      h = 160,
      key = "v",
      label = "l",
      color = "var(--accent)",
      fmtV = (v) => v,
    } = {},
  ) => {
    const max = Math.max(1, ...data.map((d) => d[key]));
    const bw = w / data.length;
    return `<svg viewBox="0 0 ${w} ${h + 22}" width="100%" preserveAspectRatio="none">${data
      .map((d, i) => {
        const bh = (d[key] / max) * h;
        return `<rect x="${i * bw + 3}" y="${h - bh}" width="${bw - 6}" height="${bh}" rx="3" fill="${d.color || color}" opacity="${d[key] ? 1 : 0.25}"><title>${esc(d[label])}: ${fmtV(d[key])}</title></rect>${data.length <= 8 || (data.length - 1 - i) % 2 === 0 ? `<text x="${i * bw + bw / 2}" y="${h + 15}" text-anchor="middle">${esc(d[label])}</text>` : ""}`;
      })
      .join("")}</svg>`;
  };
  const lineChart = (
    pts,
    { w = 520, h = 140, min = null, max = null, ref = null } = {},
  ) => {
    if (pts.length < 2)
      return `<div class="empty small">Нужно минимум 2 записи для графика</div>`;
    const lo = min ?? Math.min(...pts.map((p) => p.v)),
      hi = max ?? Math.max(...pts.map((p) => p.v));
    const rng = hi - lo || 1;
    const X = (i) => 20 + (i / (pts.length - 1)) * (w - 40);
    const Y = (v) => 10 + (1 - (v - lo) / rng) * (h - 20);
    const path = pts
      .map((p, i) => `${i ? "L" : "M"}${X(i)},${Y(p.v)}`)
      .join("");
    const refLine =
      ref != null
        ? `<line x1="20" x2="${w - 20}" y1="${Y(ref)}" y2="${Y(ref)}" stroke="var(--accent2)" stroke-dasharray="4 4"/><text x="${w - 22}" y="${Y(ref) - 4}" text-anchor="end">цель ${ref}</text>`
        : "";
    return `<svg viewBox="0 0 ${w} ${h + 18}" width="100%">${refLine}<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.v)}" r="3.5" fill="var(--accent)"><title>${esc(p.l)}: ${p.v}</title></circle>`).join("")}<text x="20" y="${h + 14}">${esc(pts[0].l)}</text><text x="${w - 20}" y="${h + 14}" text-anchor="end">${esc(pts[pts.length - 1].l)}</text></svg>`;
  };
  const radar = (items, max = 5, size = 300) => {
    const n = items.length,
      c = size / 2,
      r = c - 46;
    const pt = (i, v) => {
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      return [c + Math.cos(a) * r * (v / max), c + Math.sin(a) * r * (v / max)];
    };
    let g = "";
    for (let k = 1; k <= max; k++)
      g += `<polygon points="${items.map((_, i) => pt(i, k).join(",")).join(" ")}" fill="none" stroke="var(--line)"/>`;
    items.forEach((it, i) => {
      const [x, y] = pt(i, max);
      const [lx, ly] = pt(i, max + 0.9);
      g += `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="var(--line)"/><text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle">${esc(it.short || it.name)}</text>`;
    });
    const poly = items.map((it, i) => pt(i, it.v || 0).join(",")).join(" ");
    return `<svg viewBox="0 0 ${size} ${size}" width="100%" style="max-width:${size + 60}px">${g}<polygon points="${poly}" fill="rgba(245,197,24,.25)" stroke="var(--accent)" stroke-width="2"/></svg>`;
  };

  // ---------- plan generator ----------
  const levelOk = (d) => d.level <= S.profile.level + 1;
  const drillsFor = (skillId, mode, types) =>
    D.DRILLS.filter(
      (d) =>
        d.skills.includes(skillId) &&
        (d.mode === mode || d.mode === "both") &&
        levelOk(d) &&
        (!types || types.includes(d.type)),
    );

  function generatePlan({ minutes, mode, focus }) {
    const blocks = [];
    const push = (kind, title, min, extra = {}) =>
      blocks.push({ id: uid(), kind, title, min, ...extra });
    const focusSkills =
      focus === "auto"
        ? weakestSkills(
            2,
            D.SKILLS.filter((s) => s.trainable !== false),
          )
        : [D.SKILLS.find((s) => s.id === focus)];
    const warm = minutes >= 45 ? 10 : 7,
      cool = 5;
    push("warm", "Разминка (RAMP)", warm, {
      desc: D.WARMUP.map((w) => `• ${w.name} — ${w.desc}`).join("\n"),
    });
    let left = minutes - warm - cool;
    const used = new Set();
    const take = (list) => {
      const fresh = list.filter((d) => !used.has(d.id));
      const d = fresh.length ? pick(fresh) : null;
      if (d) used.add(d.id);
      return d;
    };
    const addDrill = (d, min) => {
      if (!d || min < 2) return 0;
      const m = masteryReached(d);
      push(
        d.type === "game" || d.type === "pressure" ? "game" : "main",
        d.name,
        min,
        {
          drill: d.id,
          desc: d.desc,
          metric: d.metric?.label,
          harder: m ? d.harder : null,
          easier: struggling(d),
        },
      );
      return min;
    };

    if (mode === "solo") {
      // Соло: блоки контроль/касание чередуются с «силовым» драйвом; гостинг в конце (Better Squash)
      const ghost = Math.min(8, Math.max(4, Math.round(left * 0.18)));
      left -= ghost;
      const powerPool = D.DRILLS.filter(
        (d) =>
          d.type === "power" &&
          (d.mode === "solo" || d.mode === "both") &&
          levelOk(d),
      );
      // силовой блок — по возможности на фокусный навык, иначе базовый драйв от задней стены
      const power =
        take(
          powerPool.filter((d) =>
            focusSkills.some((s) => d.skills.includes(s.id)),
          ),
        ) ||
        take(powerPool.filter((d) => d.id === "d_glass")) ||
        take(powerPool);
      let i = 0;
      let k = 0; // счётчик фокусных блоков — отдельно от чередования с силовым
      while (left >= 4) {
        const isPower = i % 2 === 1 && power;
        const sk = focusSkills[k % focusSkills.length];
        if (!isPower) k++;
        const d = isPower
          ? power
          : take(drillsFor(sk.id, "solo", ["control", "touch"])) ||
            take(drillsFor(sk.id, "solo")) ||
            take(
              D.DRILLS.filter(
                (x) => x.mode !== "pair" && levelOk(x) && x.type !== "move",
              ),
            );
        if (!d) break;
        const len = Math.min(left, isPower ? 4 : left >= 16 ? 8 : 6);
        if (isPower)
          push("main", d.name + " (силовой блок)", len, {
            drill: d.id,
            desc: d.desc,
            metric: d.metric?.label,
          });
        else addDrill(d, len);
        left -= len;
        i++;
        if (i > 14) break;
      }
      const g = take(
        D.DRILLS.filter(
          (d) => d.type === "move" && d.mode !== "pair" && levelOk(d),
        ),
      );
      push("main", g ? g.name : "Гостинг", ghost + Math.max(0, left), {
        drill: g?.id,
        desc: g?.desc || "6 точек, возврат на T после каждой",
      });
    } else {
      // Пара: упражнения на слабые навыки → игра с условием → игра под давлением
      const game = Math.round(left * 0.3),
        pres = minutes >= 45 ? Math.round(left * 0.15) : 0;
      let drillTime = left - game - pres;
      let i = 0;
      while (drillTime >= 6 && i < 6) {
        const sk = focusSkills[i % focusSkills.length];
        const d =
          take(drillsFor(sk.id, "pair", ["control", "touch", "power"])) ||
          take(drillsFor(sk.id, "pair"));
        if (!d) {
          i++;
          continue;
        }
        const len = Math.min(drillTime, 10);
        addDrill(d, len);
        drillTime -= len;
        i++;
      }
      const cg =
        take(
          D.DRILLS.filter(
            (d) =>
              d.type === "game" &&
              d.mode !== "solo" &&
              focusSkills.some((s) => d.skills.includes(s.id)),
          ),
        ) ||
        take(D.DRILLS.filter((d) => d.type === "game" && d.mode !== "solo"));
      addDrill(cg, game + drillTime);
      if (pres)
        addDrill(take(D.DRILLS.filter((d) => d.type === "pressure")), pres);
    }
    push("cool", "Заминка и рефлексия", cool, {
      desc: "Лёгкая ходьба, растяжка икр, бёдер, ягодиц, предплечья. Ответь на вопросы рефлексии в конце.",
    });
    // навык без упражнений в этом формате — честно предупреждаем, а не подменяем молча
    const noDrills = focusSkills.filter(
      (sk) => !drillsFor(sk.id, mode === "solo" ? "solo" : "pair").length,
    );
    return {
      id: uid(),
      created: today(),
      minutes,
      mode,
      focusSel: focus,
      note: noDrills.length
        ? `Для навыка «${noDrills.map((x) => x.name).join("», «")}» нет ${mode === "solo" ? "соло-упражнений — его тренируют с партнёром" : "упражнений в паре"}. В плане — общие упражнения.`
        : "",
      focus: focusSkills.map((s) => s.id),
      blocks,
      cue: pick(D.CUES || ["Фокус на мишени, а не на руке"]),
    };
  }

  // ---------- timer ----------
  // Состояние таймера хранится в S.timer и считается от реального времени (endsAt),
  // поэтому не сбивается при сворачивании браузера, блокировке экрана и перезагрузке.
  // установка как приложения (Android/Chrome присылает событие, iOS — только вручную)
  let installEvt = null;
  const standalone = () =>
    matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone === true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvt = e;
    const b = document.getElementById("installBtn");
    if (b) b.classList.add("show");
  });

  let tickH = null;
  let wakeLock = null;
  let lastBeep = null;
  let audio;
  const beep = (f = 880, d = 0.18) => {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      const o = audio.createOscillator(),
        g = audio.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(audio.destination);
      g.gain.setValueAtTime(0.25, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + d);
      o.start();
      o.stop(audio.currentTime + d);
    } catch {}
  };
  const vibrate = (p) => {
    try {
      navigator.vibrate && navigator.vibrate(p);
    } catch {}
  };
  const say = (text) => {
    if (S.profile.voice === false || !("speechSynthesis" in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ru-RU";
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  };
  const pad = (n) => String(n).padStart(2, "0");
  const fmtClock = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  const curBlock = () => S.plan.blocks[S.timer.i];
  const leftSec = () => {
    const t = S.timer;
    if (!t) return 0;
    const ms = t.running ? t.endsAt - Date.now() : t.leftMs;
    return Math.max(0, Math.ceil(ms / 1000));
  };
  const keepAwake = async (on) => {
    // экран не гаснет, пока идёт тренировка (Screen Wake Lock API)
    try {
      if (on && "wakeLock" in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => (wakeLock = null));
      } else if (!on && wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
    } catch {}
  };
  const startTicker = () => {
    clearInterval(tickH);
    tickH = setInterval(tick, 250);
  };
  function tick() {
    const t = S.timer;
    if (!t || !t.running || !S.plan?.running) return;
    const s = leftSec();
    if (s <= 3 && s > 0 && lastBeep !== s) {
      lastBeep = s;
      beep(660, 0.1);
    }
    if (s <= 0) {
      beep(990, 0.45);
      vibrate([300, 120, 300]);
      advance();
      return;
    }
    const c = $("#tClock");
    if (c) c.textContent = fmtClock(s);
    const bar = $("#tBar");
    if (bar) bar.style.width = `${100 * (1 - s / (curBlock().min * 60))}%`;
  }
  function startBlock(i, running = true) {
    const t = S.timer;
    const b = S.plan.blocks[i];
    const ms = b.min * 60000;
    t.i = i;
    t.running = running;
    t.endsAt = Date.now() + ms;
    t.leftMs = ms;
    lastBeep = null;
    save();
    say(`${b.title}. ${b.min} ${plural(b.min, "минута", "минуты", "минут")}.`);
  }
  function advance() {
    const t = S.timer;
    t.spent = (t.spent || 0) + (curBlock().min * 60 - leftSec()); // фактически потраченные секунды
    if (t.i >= S.plan.blocks.length - 1) return finishSession(false, true);
    startBlock(t.i + 1, true);
    render();
  }
  function togglePause() {
    const t = S.timer;
    if (t.running) {
      t.leftMs = t.endsAt - Date.now();
      t.running = false;
      keepAwake(false);
    } else {
      t.endsAt = Date.now() + t.leftMs;
      t.running = true;
      keepAwake(true);
      startTicker();
    }
    save();
    render();
  }
  function changeScore(delta) {
    const sc = S.timer.scores;
    const id = curBlock().id;
    sc[id] = Math.max(0, (sc[id] || 0) + delta);
    vibrate(15);
    save();
    const el = $("#tScoreV");
    if (el) el.textContent = sc[id];
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (S.timer?.running) {
      keepAwake(true); // браузер снимает блокировку при сворачивании — берём заново
      tick();
    }
    if (S.ghostRun?.running) {
      keepAwake(true);
      ghostTick();
    }
  });

  // ---------- гостинг с голосом ----------
  // Точки: 0 перёд-лево, 1 перёд-право, 2 сбоку-лево, 3 сбоку-право, 4 зад-лево, 5 зад-право.
  // Голос называет случайную точку, ты бежишь от T, имитируешь удар и возвращаешься на T до следующей команды.
  const GHOST_PTS = [
    { word: "Лево вперёд", short: "Перёд ←", x: 32, y: 34 },
    { word: "Право вперёд", short: "Перёд →", x: 168, y: 34 },
    { word: "Лево сбоку", short: "Сбоку ←", x: 26, y: 145 },
    { word: "Право сбоку", short: "Сбоку →", x: 174, y: 145 },
    { word: "Лево назад", short: "Зад ←", x: 32, y: 232 },
    { word: "Право назад", short: "Зад →", x: 168, y: 232 },
  ];
  const GHOST_PRESETS = {
    1: { label: "Новичок", sets: 4, work: 30, rest: 30, interval: 4 },
    2: { label: "Средний", sets: 6, work: 40, rest: 40, interval: 3.2 },
    3: { label: "Сильный", sets: 8, work: 45, rest: 20, interval: 2.5 },
  };
  const GHOST_READY = 5; // секунд на то, чтобы встать на T
  const ghostCfg = () => {
    if (!S.ghostCfg)
      S.ghostCfg = {
        ...GHOST_PRESETS[Math.min(3, S.profile.level || 1)],
        points: 6,
        style: "words",
      };
    delete S.ghostCfg.label;
    return S.ghostCfg;
  };
  const ghostTotalSec = (c) => c.sets * c.work + (c.sets - 1) * c.rest;
  const ghostActive = (c) =>
    c.points === 4 ? [0, 1, 4, 5] : [0, 1, 2, 3, 4, 5];
  let ghostH = null;
  let ghostLastBeep = null;

  function ghostCall() {
    const r = S.ghostRun,
      c = ghostCfg();
    const pool = ghostActive(c).filter((p) => p !== r.pt);
    r.pt = pick(pool);
    r.calls++;
    r.setCalls++;
    if (S.profile.voice === false) beep(1040, 0.12);
    else say(c.style === "numbers" ? String(r.pt + 1) : GHOST_PTS[r.pt].word);
    vibrate(40);
    save();
  }
  function ghostPhase(phase, sec) {
    const r = S.ghostRun;
    r.phase = phase;
    r.endsAt = Date.now() + sec * 1000;
    r.leftMs = sec * 1000;
    ghostLastBeep = null;
    if (phase === "work") {
      r.setCalls = 0;
      r.pt = null;
      beep(990, 0.3);
      ghostCall();
      r.nextCallAt = Date.now() + ghostCfg().interval * 1000;
    } else if (phase === "rest") {
      r.pt = null;
      beep(520, 0.4);
      vibrate([200, 100, 200]);
      say(`Отдых. Следующий подход ${r.set + 1}.`);
    }
    save();
  }
  function ghostTick() {
    const r = S.ghostRun;
    if (!r || !r.running) return;
    const now = Date.now();
    r.spentMs += now - (r.lastTs || now);
    r.lastTs = now;
    const c = ghostCfg();
    const left = r.endsAt - now;
    const s = Math.max(0, Math.ceil(left / 1000));
    if (r.phase !== "work" && s <= 3 && s > 0 && ghostLastBeep !== s) {
      ghostLastBeep = s;
      beep(660, 0.1);
    }
    if (left <= 0) {
      if (r.phase === "ready") {
        r.set = 1;
        ghostPhase("work", c.work);
      } else if (r.phase === "work") {
        if (r.set >= c.sets) return ghostFinish(false);
        ghostPhase("rest", c.rest);
      } else {
        r.set++;
        ghostPhase("work", c.work);
      }
      return render();
    }
    // следующая команда, если до конца подхода хватает времени добежать
    if (r.phase === "work" && now >= r.nextCallAt) {
      if (left > c.interval * 600) ghostCall();
      r.nextCallAt = Math.max(r.nextCallAt + c.interval * 1000, now + 200);
    }
    ghostPaint();
  }
  // точечное обновление экрана без перерисовки (чтобы ничего не мигало)
  function ghostPaint() {
    const r = S.ghostRun;
    if (!r) return;
    const left = r.running ? r.endsAt - Date.now() : r.leftMs;
    const s = Math.max(0, Math.ceil(left / 1000));
    const clock = $("#gClock");
    if (clock) clock.textContent = fmtClock(s);
    const c = ghostCfg();
    const full =
      r.phase === "work" ? c.work : r.phase === "rest" ? c.rest : GHOST_READY;
    const bar = $("#gBar");
    if (bar) bar.style.width = `${100 * (1 - left / 1000 / full)}%`;
    $$(".gpt").forEach((el) =>
      el.classList.toggle("hot", +el.dataset.p === r.pt),
    );
    const ray = $("#gRay");
    if (ray) {
      const p = GHOST_PTS[r.pt];
      ray.style.display = p ? "" : "none";
      if (p) {
        ray.setAttribute("x2", p.x);
        ray.setAttribute("y2", p.y);
      }
    }
    const big = $("#gBig");
    if (big)
      big.textContent =
        r.phase === "work" && r.pt != null
          ? c.style === "numbers"
            ? r.pt + 1
            : GHOST_PTS[r.pt].short
          : r.phase === "rest"
            ? "Отдых"
            : "На T";
    const n = $("#gCalls");
    if (n) n.textContent = r.calls;
  }
  function ghostStart() {
    const c = ghostCfg();
    S.ghostRun = {
      phase: "ready",
      set: 0,
      running: true,
      calls: 0,
      setCalls: 0,
      pt: null,
      spentMs: 0,
      lastTs: Date.now(),
    };
    beep(); // звук и речь по жесту пользователя — иначе iOS их не пустит
    say(
      `Гостинг. ${c.sets} ${plural(c.sets, "подход", "подхода", "подходов")}. Встань на T.`,
    );
    ghostPhase("ready", GHOST_READY);
    keepAwake(true);
    clearInterval(ghostH);
    ghostH = setInterval(ghostTick, 100);
  }
  function ghostPause() {
    const r = S.ghostRun;
    const now = Date.now();
    if (r.running) {
      r.leftMs = r.endsAt - now;
      r.callLeftMs = (r.nextCallAt || now) - now;
      r.running = false;
      clearInterval(ghostH);
      keepAwake(false);
      speechSynthesis?.cancel?.();
    } else {
      r.endsAt = now + r.leftMs;
      r.nextCallAt = now + Math.max(0, r.callLeftMs || 0);
      r.lastTs = now;
      r.running = true;
      keepAwake(true);
      clearInterval(ghostH);
      ghostH = setInterval(ghostTick, 100);
    }
    save();
    render();
  }
  function ghostFinish(early) {
    const r = S.ghostRun;
    clearInterval(ghostH);
    keepAwake(false);
    r.running = false;
    // остановили до первой команды — записывать нечего
    if (early && !r.calls) {
      S.ghostRun = null;
      save();
      toast("Гостинг отменён");
      return render();
    }
    r.early = early;
    r.phase = "done";
    if (!early) {
      beep(990, 0.5);
      vibrate([300, 120, 300]);
      say("Гостинг завершён. Отличная работа!");
    }
    save();
    render();
  }
  // Challenge Point: успевал — темп растёт, не успевал — команды реже
  function ghostVerdict(v) {
    const r = S.ghostRun,
      c = ghostCfg();
    const before = c.interval;
    if (v === "hard") c.interval = Math.min(8, +(c.interval + 0.3).toFixed(1));
    if (v === "easy")
      c.interval = Math.max(1.5, +(c.interval - 0.2).toFixed(1));
    (S.ghostLog = S.ghostLog || []).push({
      date: today(),
      sets: r.early ? r.set : c.sets,
      work: c.work,
      rest: c.rest,
      interval: before,
      points: c.points,
      calls: r.calls,
      verdict: v,
    });
    const min = Math.max(1, Math.round(r.spentMs / 60000));
    // ориентир упражнения «гостинг по 6 точкам» — касаний за 30 с при выдержанном темпе
    const scores =
      v !== "hard" && c.points === 6 && !r.early
        ? [{ drill: "m_six", v: Math.round(30 / before) }]
        : [];
    S.ghostRun = null;
    save();
    toast(
      before === c.interval
        ? "Темп оставлен прежним"
        : `Темп в следующий раз: команда каждые ${c.interval} с`,
    );
    render();
    openSessionForm({
      date: today(),
      type: "fitness",
      min,
      rpe: v === "hard" ? 8 : v === "easy" ? 5 : 7,
      skills: ["movement", "fitness"],
      drills: ["m_six"],
      scores,
      notes: `Гостинг: ${r.early ? r.set : c.sets}×${c.work} с / отдых ${c.rest} с, команда каждые ${before} с, ${c.points} точек, ${r.calls} команд.`,
    });
  }

  function ghostCourtSvg(c, pt) {
    const act = ghostActive(c);
    const p = GHOST_PTS[pt];
    return `<svg class="gcourt" viewBox="0 0 200 260" aria-hidden="true">
      <rect x="2" y="2" width="196" height="256" rx="4" class="gc-line"/>
      <line x1="2" y1="145" x2="198" y2="145" class="gc-line"/>
      <line x1="100" y1="145" x2="100" y2="258" class="gc-line"/>
      <rect x="2" y="145" width="50" height="43" class="gc-line"/>
      <rect x="148" y="145" width="50" height="43" class="gc-line"/>
      <text x="100" y="16" class="gc-wall">передняя стена</text>
      <line id="gRay" x1="100" y1="145" x2="${p ? p.x : 100}" y2="${p ? p.y : 145}" class="gc-ray" style="${p ? "" : "display:none"}"/>
      <circle cx="100" cy="145" r="7" class="gc-t"/>
      ${act
        .map(
          (i) =>
            `<g class="gpt ${i === pt ? "hot" : ""}" data-p="${i}"><circle cx="${GHOST_PTS[i].x}" cy="${GHOST_PTS[i].y}" r="17"/><text x="${GHOST_PTS[i].x}" y="${GHOST_PTS[i].y + 6}">${i + 1}</text></g>`,
        )
        .join("")}
    </svg>`;
  }

  function ghostRunView() {
    const r = S.ghostRun,
      c = ghostCfg();
    if (r.phase === "done") {
      return `<div class="court">
        <div class="court-title">${r.early ? "Гостинг остановлен" : "Гостинг завершён"}</div>
        <div class="gstats"><div><b>${r.early ? r.set : c.sets}</b><span>подходов</span></div><div><b>${r.calls}</b><span>команд</span></div><div><b>${Math.max(1, Math.round(r.spentMs / 60000))}</b><span>мин</span></div></div>
        <p class="muted">Темп был: команда каждые <b>${c.interval} с</b>. Ты успевал вернуться на T до следующей команды?</p>
        <div class="gverdict">
          <button class="btn big" data-gv="hard">Не успевал</button>
          <button class="btn big primary" data-gv="ok">В самый раз</button>
          <button class="btn big green" data-gv="easy">Легко</button>
        </div>
        <p class="muted small">«Не успевал» — в следующий раз команды будут реже на 0,3 с, «Легко» — чаще на 0,2 с. После выбора откроется запись в дневник.</p>
      </div>`;
    }
    const left = r.running ? r.endsAt - Date.now() : r.leftMs;
    const s = Math.max(0, Math.ceil(left / 1000));
    const full =
      r.phase === "work" ? c.work : r.phase === "rest" ? c.rest : GHOST_READY;
    const voiceOn = S.profile.voice !== false;
    const label =
      r.phase === "work"
        ? `Подход ${r.set} из ${c.sets}`
        : r.phase === "rest"
          ? `Отдых · далее подход ${r.set + 1} из ${c.sets}`
          : "Приготовься";
    return `<div class="court ghost-run ph-${r.phase}">
      <div class="court-top"><span>${label}</span>
        <button class="btn sm ghost" id="tVoice">${voiceOn ? "Голос: вкл" : "Голос: выкл"}</button></div>
      <div class="court-bar"><i id="gBar" style="width:${100 * (1 - left / 1000 / full)}%"></i></div>
      <div class="gwrap">
        ${ghostCourtSvg(c, r.phase === "work" ? r.pt : null)}
        <div class="gside">
          <div class="gbig" id="gBig">${r.phase === "work" && r.pt != null ? (c.style === "numbers" ? r.pt + 1 : GHOST_PTS[r.pt].short) : r.phase === "rest" ? "Отдых" : "На T"}</div>
          <div class="court-clock gclock ${r.running ? "" : "paused"}" id="gClock">${fmtClock(s)}</div>
          <div class="muted">команд: <b id="gCalls">${r.calls}</b> · каждые ${c.interval} с</div>
        </div>
      </div>
      <div class="court-cue">Сплит-степ на T перед каждой командой</div>
      <div class="court-ctrl">
        <button class="btn big" id="gStop">■ Стоп</button>
        <button class="btn big primary" id="gPause">${r.running ? "❚❚ Пауза" : "▶ Старт"}</button>
        <button class="btn big" id="gSkip">Далее ⏭</button>
      </div></div>`;
  }
  // ---------- views ----------
  const V = {};

  V.dashboard = () => {
    const wk = weeklyLoads(1)[0];
    const ls = loadStatus();
    const streak = weekStreak();
    const last10 = S.matches.filter((m) => matchResult(m).known).slice(-10);
    const wins = last10.filter((m) => matchResult(m).win).length;
    const weak = weakestSkills(
      1,
      D.SKILLS.filter((s) => s.trainable !== false),
    )[0];
    const recDrill = weak && drillsFor(weak.id, "solo")[0];
    const rated = D.SKILLS.filter((s) => curRating(s.id)).length;
    const goal = S.goals
      .filter((g) => !g.done)
      .sort((a, b) => (a.deadline || "9").localeCompare(b.deadline || "9"))[0];
    const tip = D.TIPS[Math.floor(Date.now() / dayMs) % D.TIPS.length];
    const insights = matchInsights();
    const hasS = S.sessions.length > 0;
    return `
      <div class="page-head"><div><h1>Привет${S.profile.name ? ", " + esc(S.profile.name) : ""}!</h1><p class="muted">${wk.count ? `На этой неделе ${wk.count} из ${S.profile.weeklyTarget} тренировок` : "Практика · измерение · разбор матчей"}</p></div></div>
      ${rated < 4 ? `<div class="card hl mb"><h3>Начни с самооценки</h3><p class="muted">Оцени навыки по рубрике 1–5 — тогда тренировки будут собираться под твои слабые места.</p><a class="btn primary" href="#skills">Оценить навыки</a></div>` : ""}
      <div class="card today mb"><h3>Сегодня</h3>${weak ? `<p class="today-main">${curRating(weak.id) ? "Слабое место" : "Начни с навыка"} — <b>${esc(weak.name)}</b>${curRating(weak.id) ? ` <span class="muted">· ${curRating(weak.id)}/5</span>` : ""}</p>${recDrill ? `<p class="muted small">Упражнение: <b style="color:var(--text)">${esc(recDrill.name)}</b>${recDrill.metric ? ` — ${esc(recDrill.metric.label.toLowerCase())}` : ""}</p>` : ""}` : ""}
        <div class="row mt"><a class="btn primary" href="#plan">Собрать тренировку</a><a class="btn" href="#ghost">Гостинг</a><button class="btn ghost" id="dashLog">+ Записать</button></div>
        <div class="tip mt small">${esc(tip)}</div></div>
      <div class="grid g4">
        <div class="card stat"><div class="v">${wk.count}/${S.profile.weeklyTarget}</div><div class="l">тренировок за неделю</div><div class="bar mt"><i style="width:${Math.min(100, (wk.count / S.profile.weeklyTarget) * 100)}%"></i></div></div>
        <div class="card stat"><div class="v">${streak}</div><div class="l">${plural(streak, "неделя", "недели", "недель")} без пропусков</div></div>
        <div class="card stat"><div class="v">${wk.min}</div><div class="l">минут за неделю</div></div>
        <div class="card stat"><div class="v">${last10.length ? Math.round((wins / last10.length) * 100) + "%" : "—"}</div><div class="l">побед ${last10.length ? `в ${last10.length} ${plural(last10.length, "последнем матче", "последних матчах", "последних матчах")}` : "в матчах"}</div></div>
      </div>
      ${
        hasS || insights.length
          ? `<div class="grid g2 mt">
        ${
          hasS
            ? `<div class="card ${ls.level === "warn" ? "warn" : ""}"><h3>Нагрузка ${ls.ratio ? `· индекс ${ls.ratio.toFixed(2)}` : ""}</h3><p class="${ls.level === "ok" ? "" : "muted"}">${esc(ls.text)}</p>${barChart(
                weeklyLoads(8).map((w) => ({ v: w.load, l: fmt(w.week) })),
                { h: 90 },
              )}</div>`
            : ""
        }
        ${
          insights.length
            ? `<div class="card"><h3>Выводы по матчам</h3>${insights
                .slice(0, 3)
                .map(
                  (x) =>
                    `<div class="list-item"><b>${esc(x.title)}</b><div class="muted small">${esc(x.text)}</div></div>`,
                )
                .join("")}</div>`
            : ""
        }</div>`
          : ""
      }
      ${goal ? `<div class="card mt"><h3>Ближайшая цель</h3>${goalRow(goal)}</div>` : `<a class="card mt linkcard" href="#goals"><span><b>Поставь цель</b><span class="muted small"> — например, «3 соло-тренировки в неделю»</span></span><span class="muted">→</span></a>`}`;
  };

  V.ghost = () => {
    if (S.ghostRun) return ghostRunView();
    const c = ghostCfg();
    const log = (S.ghostLog || []).slice(-6).reverse();
    const vName = { hard: "не успевал", ok: "в самый раз", easy: "легко" };
    const tot = ghostTotalSec(c);
    return `
      <div class="page-head"><div><h1>Гостинг</h1><p class="muted">Голос называет угол — беги от T и возвращайся до следующей команды</p></div></div>
      <div class="card">
        <div class="row gpresets">${Object.entries(GHOST_PRESETS)
          .map(
            ([k, p]) =>
              `<button class="btn sm ${p.sets === c.sets && p.work === c.work && p.rest === c.rest && p.interval === c.interval ? "primary" : ""}" data-gpreset="${k}">${p.label}</button>`,
          )
          .join("")}</div>
        <div class="grid g3 tight mt">
          <label>Подходов<input id="gSets" type="number" min="1" max="20" value="${c.sets}"></label>
          <label>Работа, с<input id="gWork" type="number" min="10" max="180" step="5" value="${c.work}"></label>
          <label>Отдых, с<input id="gRest" type="number" min="5" max="180" step="5" value="${c.rest}"></label>
          <label>Команда каждые, с<input id="gInt" type="number" min="1.5" max="8" step="0.1" value="${c.interval}"></label>
          <label>Точки<select id="gPts"><option value="6">6 точек</option><option value="4" ${c.points === 4 ? "selected" : ""}>4 угла</option></select></label>
          <label>Команды<select id="gStyle"><option value="words">Словами</option><option value="numbers" ${c.style === "numbers" ? "selected" : ""}>Номерами</option></select></label>
        </div>
        <div class="spread gfoot mt"><span class="muted small" id="gTotal">Всего ≈ ${Math.round(tot / 60)} мин · около ${Math.floor(c.work / c.interval) * c.sets} команд</span>
          <div class="row"><button class="btn" id="gTest">Тест голоса</button><button class="btn green" id="gGo">▶ Начать</button></div></div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h3>Схема точек</h3>${ghostCourtSvg(c, null)}<p class="muted small">1–2 — передние углы, 3–4 — боковые у линии подачи (воллеи), 5–6 — задние углы. Лево и право — когда смотришь на переднюю стену.</p></div>
        <div class="card"><h3>Как прогрессировать</h3>
          <ul class="small"><li>Положи телефон у передней стены экраном к себе.</li><li>Качество важнее скорости: сплит-степ на T перед каждой командой, выпад правильной ногой, полный замах-имитация.</li>
          <li>После тренировки отметь, успевал ли. «Не успевал» — команды станут реже, «Легко» — чаще. Так нагрузка держится на грани возможностей (Challenge Point).</li>
          <li>Отдых 1:1 развивает выносливость, короткий (1:2 и меньше) — работу под усталостью, как в длинном розыгрыше.</li>
          <li>1–2 раза в неделю достаточно, не в день перед матчем.</li></ul>
          <h3 class="mt">Последние</h3>${
            log.length
              ? log
                  .map(
                    (g) =>
                      `<div class="list-item small"><b>${fmt(g.date)}</b> · ${g.sets}×${g.work}/${g.rest} с · каждые ${g.interval} с · ${g.calls} команд · <span class="muted">${vName[g.verdict]}</span></div>`,
                  )
                  .join("")
              : `<div class="empty small">Пока нет записей</div>`
          }</div>
      </div>`;
  };

  V.plan = () => {
    if (S.plan && S.plan.running) return timerView();
    const p = S.plan;
    return `
      <div class="page-head"><div><h1>Тренировка</h1><p class="muted">План под твои слабые навыки</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Длительность, мин<input id="pMin" type="number" min="20" max="120" step="5" value="${p?.minutes || 45}"></label>
        <label>Формат<select id="pMode"><option value="solo">Соло</option><option value="pair" ${p?.mode === "pair" ? "selected" : ""}>С партнёром</option></select></label>
        <label>Фокус<select id="pFocus"><option value="auto">Авто: 2 самых слабых навыка</option>${D.SKILLS.filter(
          (s) => s.trainable !== false,
        )
          .map(
            (s) =>
              `<option value="${s.id}" ${p?.focusSel === s.id ? "selected" : ""}>${esc(s.name)}</option>`,
          )
          .join("")}</select></label>
        <label>&nbsp;<button class="btn primary" id="pGen" style="width:100%">Сгенерировать</button></label>
      </div></div>
      ${
        p
          ? `<div class="card mt"><div class="spread planhead"><div><h2>План на ${p.minutes} мин · ${p.mode === "solo" ? "соло" : "в паре"}</h2><p class="muted small">Фокус: ${p.focus.map(skillName).join(", ")} · Подсказка-внимание: «${esc(p.cue)}»</p>${p.note ? `<p class="small" style="color:var(--accent)">${esc(p.note)}</p>` : ""}</div>
        <div class="row"><button class="btn" id="pRegen">Другой вариант</button><button class="btn green" id="pStart">▶ Начать</button></div></div>
        <div class="mt">${p.blocks.map(blockRow).join("")}</div></div>`
          : `<div class="empty">Выбери параметры и нажми «Сгенерировать»</div>`
      }`;
  };
  const blockRow = (
    b,
    i,
    arr,
    cls = "",
  ) => `<div class="block ${cls}"><div class="min">${b.min}′</div><div><b class="tag-${b.kind}">${esc(b.title)}</b>
    ${b.metric ? `<div class="small">${esc(b.metric)}</div>` : ""}${b.harder ? `<div class="small" style="color:var(--accent2)">⬆ Ты стабильно выполняешь норму — делай усложнение: ${esc(b.harder)}</div>` : ""}${b.easier ? `<div class="small" style="color:var(--danger)">⬇ Последние результаты ниже половины нормы — упрости упражнение</div>` : ""}
    ${b.desc ? `<details style="border:0;padding:0;margin:4px 0 0;background:none"><summary class="small muted" style="font-weight:400">как выполнять</summary><div class="small muted" style="white-space:pre-line">${esc(b.desc)}</div></details>` : ""}</div>
    <div>${b.drill ? `<span class="chip">${esc(typeName(drillById(b.drill)?.type))}</span>` : ""}</div></div>`;
  const typeName = (t) =>
    ({
      power: "сила",
      control: "контроль",
      touch: "касание",
      move: "движение",
      game: "условная игра",
      pressure: "давление",
    })[t] || "";

  // Полноэкранный «режим корта»: крупные цифры и кнопки, видно с расстояния, жмётся в перчатке
  function timerView() {
    const p = S.plan;
    const t = S.timer;
    const b = curBlock();
    const next = p.blocks[t.i + 1];
    const s = leftSec();
    const score = t.scores[b.id] ?? 0;
    const voiceOn = S.profile.voice !== false;
    return `<div class="court">
      <div class="court-top"><span>Блок ${t.i + 1} из ${p.blocks.length}</span>
        <button class="btn sm ghost" id="tVoice" aria-label="Голос">${voiceOn ? "Голос: вкл" : "Голос: выкл"}</button></div>
      <div class="court-bar"><i id="tBar" style="width:${100 * (1 - s / (b.min * 60))}%"></i></div>
      <div class="court-title tag-${b.kind}">${esc(b.title)}</div>
      <div class="court-clock ${t.running ? "" : "paused"}" id="tClock">${fmtClock(s)}</div>
      ${
        b.metric
          ? `<div class="court-metric">${esc(b.metric)}</div>
        <div class="counter"><button class="cbtn minus" id="tMinus" aria-label="Минус один">−</button>
          <div class="cval" id="tScoreV">${score}</div>
          <button class="cbtn plus" id="tPlus" aria-label="Плюс один">+1</button></div>`
          : `<div class="court-cue">«${esc(p.cue)}»</div>`
      }
      ${b.harder ? `<div class="court-note up">⬆ ${esc(b.harder)}</div>` : ""}
      ${b.desc ? `<details class="court-how"><summary>Как выполнять</summary><div>${esc(b.desc)}</div></details>` : ""}
      <div class="court-next">${next ? `Далее: <b>${esc(next.title)}</b> · ${next.min}′` : "Последний блок"}</div>
      <div class="court-ctrl">
        <button class="btn big" id="tStop">■ Стоп</button>
        <button class="btn big primary" id="tPause">${t.running ? "❚❚ Пауза" : "▶ Старт"}</button>
        <button class="btn big" id="tNext">Далее ⏭</button>
      </div></div>`;
  }
  // spentCounted: время текущего блока уже учтено в advance()
  function finishSession(early, spentCounted = false) {
    const p = S.plan;
    const t = S.timer;
    if (t.running) {
      t.leftMs = t.endsAt - Date.now();
      t.running = false;
    }
    clearInterval(tickH);
    keepAwake(false);
    const done = early ? p.blocks.slice(0, t.i + 1) : p.blocks;
    // минуты — по фактически прошедшему времени, пропущенные блоки не засчитываются
    const spent =
      (t.spent || 0) + (spentCounted ? 0 : curBlock().min * 60 - leftSec());
    const min = Math.max(1, Math.round(spent / 60));
    if (!early) say("Тренировка завершена. Отличная работа!");
    save();
    render();
    openSessionForm(
      {
        date: today(),
        type: p.mode === "solo" ? "solo" : "pair",
        min,
        skills: p.focus,
        drills: done.filter((x) => x.drill).map((x) => x.drill),
        scores: Object.entries(t.scores)
          .map(([bid, v]) => ({
            drill: p.blocks.find((x) => x.id === bid)?.drill,
            v,
          }))
          .filter((x) => x.drill),
      },
      () => {
        S.plan.running = false;
        S.timer = null;
        save();
      },
    );
  }
  // ---------- session form ----------
  function openSessionForm(pre = {}, after) {
    const s = Object.assign(
      {
        date: today(),
        type: "solo",
        min: 45,
        rpe: 6,
        feel: 3,
        skills: [],
        notes: "",
        reflect: {},
      },
      pre,
    );
    modal(
      `<h2>${pre.id ? "Редактировать" : "Записать"} тренировку</h2>
      <div class="grid g3"><label>Дата<input name="date" type="date" value="${s.date}"></label>
      <label>Тип<select name="type">${Object.entries(D.SESSION_TYPES)
        .map(
          ([k, v]) =>
            `<option value="${k}" ${s.type === k ? "selected" : ""}>${v}</option>`,
        )
        .join("")}</select></label>
      <label>Минут<input name="min" type="number" value="${s.min}"></label></div>
      <label>Тяжесть (RPE): <b id="rpeV">${s.rpe}</b> — <span id="rpeT" class="muted">${D.RPE[s.rpe]}</span><input name="rpe" type="range" min="1" max="10" value="${s.rpe}"></label>
      <label>Самочувствие (1–5)<input name="feel" type="range" min="1" max="5" value="${s.feel}"></label>
      <label>Над чем работал</label><div class="chips-select" id="skChips">${D.SKILLS.map((k) => `<span class="chip ${s.skills.includes(k.id) ? "on" : ""}" data-id="${k.id}">${esc(k.name)}</span>`).join("")}</div>
      ${s.scores?.length ? `<p class="small mt">Результаты упражнений: ${s.scores.map((x) => `${esc(drillById(x.drill)?.name)} — <b>${x.v}</b>`).join("; ")}</p>` : ""}
      <details class="fold mt" ${(Array.isArray(s.reflect) ? s.reflect : []).some(Boolean) ? "open" : ""}><summary>Рефлексия <span class="muted">· по желанию</span></summary>${D.REFLECT.session.map((q, i) => `<label>${esc(q)}<input name="r${i}" value="${esc(s.reflect?.[i] || "")}"></label>`).join("")}</details>
      <label>Заметки<textarea name="notes">${esc(s.notes)}</textarea></label>
      <div class="row dlg-foot"><button class="btn primary" id="sSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        const r = $("[name=rpe]", dlg);
        r.oninput = () => {
          $("#rpeV").textContent = r.value;
          $("#rpeT").textContent = D.RPE[r.value];
        };
        $$("#skChips .chip", dlg).forEach(
          (c) => (c.onclick = () => c.classList.toggle("on")),
        );
        $("#sSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("date")) return toast("Укажи дату");
          if (!(+f("min") > 0))
            return toast("Укажи, сколько минут длилась тренировка");
          const rec = {
            ...s,
            id: s.id || uid(),
            date: f("date"),
            type: f("type"),
            min: +f("min"),
            rpe: +f("rpe"),
            feel: +f("feel"),
            notes: f("notes"),
            skills: $$("#skChips .chip.on", dlg).map((c) => c.dataset.id),
            reflect: D.REFLECT.session.map((_, i) => f("r" + i)),
          };
          const i = S.sessions.findIndex((x) => x.id === rec.id);
          i >= 0 ? (S.sessions[i] = rec) : S.sessions.push(rec);
          (pre.scores || []).forEach((x) => {
            if (!pre.id)
              (S.scores[x.drill] = S.scores[x.drill] || []).push({
                date: rec.date,
                v: x.v,
              });
          });
          S.sessions.sort((a, b) => a.date.localeCompare(b.date));
          after && after();
          save();
          dlg.close();
          toast("Тренировка сохранена");
          location.hash = "#log";
          render();
        };
      },
    );
  }

  V.log = () => {
    const w = weeklyLoads(12);
    const list = [...S.sessions].reverse();
    return `<div class="page-head"><div><h1>Дневник</h1><p class="muted">Нагрузка = минуты × RPE. Растить плавно.</p></div><button class="btn primary" id="addSession">+ Записать тренировку</button></div>
      ${
        list.length
          ? `<div class="grid g2 mb"><div class="card"><h3>Нагрузка по неделям (AU)</h3>${barChart(w.map((x) => ({ v: x.load, l: fmt(x.week) })))}</div>
      <div class="card"><h3>Минуты на корте по неделям</h3>${barChart(w.map((x) => ({ v: x.min, l: fmt(x.week), color: "var(--accent2)" })))}</div></div>`
          : ""
      }
      <div class="card">${list.length ? `<table><tr><th>Дата</th><th>Тип</th><th>Мин</th><th>RPE</th><th>Фокус</th><th>Заметки</th><th></th></tr>${list.map((s) => `<tr><td>${fmt(s.date)}</td><td>${esc(D.SESSION_TYPES[s.type])}</td><td>${s.min}</td><td>${s.rpe}</td><td>${s.skills.map((k) => `<span class="chip">${esc(skillName(k))}</span>`).join("")}</td><td class="small muted">${esc([...(Array.isArray(s.reflect) ? s.reflect : []).filter(Boolean), s.notes].filter(Boolean).join(" · ").slice(0, 140))}</td><td class="row"><button class="btn sm ghost" data-edit-s="${s.id}">✎</button><button class="btn sm ghost danger" data-del-s="${s.id}">✕</button></td></tr>`).join("")}</table>` : `<div class="empty">Пока пусто. Запиши первую тренировку.</div>`}</div>`;
  };

  V.skills = () => {
    const items = D.SKILLS.map((s) => ({ ...s, v: curRating(s.id) }));
    return `<div class="page-head"><div><h1>Навыки</h1><p class="muted">Оценка 1–5 по признакам. Раз в 4–6 недель.</p></div></div>
      <div class="grid g2"><div class="card" id="skRadar" style="display:grid;place-items:center">${radar(items)}</div>
      <div class="card"><h3>История оценок</h3><select id="skHist">${D.SKILLS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select><div id="skHistChart" class="mt"></div></div></div>
      <div class="card mt"><h2>Рубрика самооценки</h2><p class="small muted">Выбери уровень, который показываешь стабильно, — под цифрами появится его описание.</p><table class="rubric">${D.SKILLS.map(
        (
          s,
        ) => `<tr><td>${esc(s.name)}<div class="muted small" style="font-weight:400">${s.group || ""}</div></td><td>
        <div>${[1, 2, 3, 4, 5].map((n) => `<span class="lvl ${curRating(s.id) === n ? "on" : ""}" data-rate="${s.id}" data-v="${n}">${n}</span>`).join("")}</div>
        <div class="small muted mt lvl-desc" id="lvlDesc-${s.id}">${curRating(s.id) ? esc(s.levels[curRating(s.id) - 1]) : ""}</div></td></tr>`,
      ).join("")}</table></div>
      <h2 class="mt" style="margin-top:24px">Технические чек-листы</h2><p class="muted small">Сними себя на телефон (сзади корта, по центру, выше стекла) и отметь пункты, которые выполняются стабильно.</p>
      ${D.TECH.map((t) => {
        const ch = S.tech[t.id] || {};
        const n = t.points.filter((_, i) => ch[i]).length;
        return `<details><summary>${esc(t.name)} <span class="muted small">· ${n}/${t.points.length}</span></summary>
        ${t.points.map((p, i) => `<label class="row" style="color:var(--text);margin-bottom:4px"><input type="checkbox" data-tech="${t.id}" data-i="${i}" ${ch[i] ? "checked" : ""}> ${esc(p)}</label>`).join("")}
        ${t.faults?.length ? `<h3 class="mt">Частые ошибки → исправление</h3><table>${t.faults.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="muted">${esc(b)}</td></tr>`).join("")}</table>` : ""}</details>`;
      }).join("")}`;
  };

  V.drills = () => {
    const f =
      V.drills.f || (V.drills.f = { skill: "", mode: "", type: "", q: "" });
    return `<div class="page-head"><div><h1>Упражнения</h1><p class="muted">${D.DRILLS.length} упражнений с нормами. Дважды выполнил норму — усложняй.</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Поиск<input id="fQ" value="${esc(f.q)}" placeholder="драйв, боаст, гостинг…"></label>
        <label>Навык<select id="fSkill"><option value="">все</option>${D.SKILLS.map((s) => `<option value="${s.id}" ${f.skill === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label>Формат<select id="fMode"><option value="">все</option><option value="solo" ${f.mode === "solo" ? "selected" : ""}>соло</option><option value="pair" ${f.mode === "pair" ? "selected" : ""}>в паре</option></select></label>
        <label>Тип<select id="fType"><option value="">все</option>${["power", "control", "touch", "move", "game", "pressure"].map((t) => `<option value="${t}" ${f.type === t ? "selected" : ""}>${typeName(t)}</option>`).join("")}</select></label>
      </div></div>
      <div class="grid g2 mt" id="drillList">${drillListHtml()}</div>`;
  };
  const drillListHtml = () => {
    const f = V.drills.f;
    const list = D.DRILLS.filter(
      (d) =>
        (!f.skill || d.skills.includes(f.skill)) &&
        (!f.mode || d.mode === f.mode || d.mode === "both") &&
        (!f.type || d.type === f.type) &&
        (!f.q ||
          (d.name + d.en + d.desc).toLowerCase().includes(f.q.toLowerCase())),
    );
    return (
      list.map(drillCard).join("") ||
      `<div class="empty">Ничего не найдено</div>`
    );
  };
  const drillCard = (d) => {
    const best = bestScore(d.id),
      hist = S.scores[d.id] || [],
      bench = benchFor(d),
      m = masteryReached(d);
    return `<div class="card drill-card"><h3><span>${esc(d.name)}<div class="muted small" style="font-weight:400">${esc(d.en || "")}</div></span><span>${"●".repeat(d.level)}<span class="muted">${"●".repeat(3 - d.level)}</span></span></h3>
      <div>${d.mode === "solo" ? `<span class="chip blue">соло</span>` : d.mode === "pair" ? `<span class="chip green">в паре</span>` : `<span class="chip">соло/пара</span>`}<span class="chip">${typeName(d.type)}</span><span class="chip">${d.min}′</span></div>
      <p class="small mt">${esc(d.desc)}</p>
      ${d.metric ? `<div class="metric">${esc(d.metric.label)}${d.metric.bench ? `<div class="muted">Ориентиры: новичок ${d.metric.bench[0]} · средний ${d.metric.bench[1]} · продвинутый ${d.metric.bench[2]}${d.metric.estimate ? " (оценка)" : ""}</div>` : ""}</div>` : ""}
      ${d.harder && m ? `<p class="small" style="color:var(--accent2)">⬆ Норма выполнена — усложняй: ${esc(d.harder)}</p>` : ""}
      ${struggling(d) ? `<p class="small" style="color:var(--danger)">⬇ Два последних результата меньше половины ориентира — упрости: шире мишень, медленнее темп, меньше расстояние.</p>` : ""}
      ${(d.harder && !m) || d.src ? `<details class="more"><summary>Подробнее</summary>${d.harder && !m ? `<p class="small">Усложнение: ${esc(d.harder)}</p>` : ""}${d.src ? `<p class="small muted">Источник: ${esc(d.src)}</p>` : ""}</details>` : ""}
      ${
        hist.length >= 2
          ? lineChart(
              hist.map((x) => ({ v: x.v, l: fmt(x.date) })),
              { h: 70, ref: bench },
            )
          : ""
      }
      <div class="spread mt"><span class="small muted">${best != null ? `Рекорд: <b style="color:var(--text)">${best}</b> · записей ${hist.length}` : "Нет результатов"}</span>
      ${d.metric ? `<span class="row"><input type="number" style="width:90px" placeholder="рез." id="sc-${d.id}"><button class="btn sm" data-score="${d.id}">Записать</button></span>` : ""}</div></div>`;
  };

  // ---------- matches ----------
  function matchInsights() {
    const ms = S.matches
      .slice(-5)
      .filter((m) => m.ue != null || m.winners != null);
    if (!ms.length) return [];
    const sum = (k) => ms.reduce((a, m) => a + (+m[k] || 0), 0);
    const agg = {
      ue: sum("ue"),
      winners: sum("winners"),
      forced: sum("forced"),
      tins: sum("tins"),
      ueFront: sum("ueFront"),
      ueMid: sum("ueMid"),
      ueBack: sum("ueBack"),
      games: ms.reduce((a, m) => a + (m.games?.length || 0), 0) || 1,
      n: ms.length,
      goalsHit: ms.filter((m) => m.goalHit === "yes").length,
      goalsSet: ms.filter((m) => m.goal1).length,
    };
    return D.MATCH_RULES.filter((r) => r.when(agg)).map((r) => ({
      title: r.title,
      text: typeof r.text === "function" ? r.text(agg) : r.text,
      skill: r.skill,
    }));
  }

  V.matches = () => {
    const ms = [...S.matches].reverse();
    const tot = S.matches.length;
    const w = S.matches.filter((m) => matchResult(m).win).length;
    const l = S.matches.filter((m) => matchResult(m).loss).length;
    const ins = matchInsights();
    const uePts = S.matches
      .filter((m) => m.ue != null && m.games?.length)
      .map((m) => ({ v: +(m.ue / m.games.length).toFixed(1), l: fmt(m.date) }));
    if (!tot)
      return `<div class="page-head"><div><h1>Матчи</h1><p class="muted">Виннеры, ошибки и где они случаются</p></div></div>
      <div class="card empty-big"><h2>Матчей пока нет</h2><p class="muted">Перед игрой поставь 1–2 цели-процесса, после — запиши счёт, виннеры и невынужденные ошибки. Через пару матчей здесь появятся выводы: в какой зоне корта ты теряешь очки и что тренировать.</p><button class="btn primary" id="addMatch">+ Записать матч</button></div>`;
    return `<div class="page-head"><div><h1>Матчи</h1><p class="muted">Виннеры, ошибки и где они случаются</p></div><button class="btn primary" id="addMatch">+ Записать матч</button></div>
      <div class="grid g4"><div class="card stat"><div class="v">${tot}</div><div class="l">матчей</div></div><div class="card stat"><div class="v">${w}–${l}</div><div class="l">победы–поражения</div></div>
      <div class="card stat"><div class="v">${uePts.length ? uePts[uePts.length - 1].v : "—"}</div><div class="l">невынужд. ошибок за гейм (последний)</div></div>
      <div class="card stat"><div class="v">${S.matches.filter((m) => m.goal1).length ? Math.round((S.matches.filter((m) => m.goalHit === "yes").length / S.matches.filter((m) => m.goal1).length) * 100) + "%" : "—"}</div><div class="l">матчей с выполненной целью-процессом</div></div></div>
      <div class="grid g2 mt"><div class="card"><h3>Невынужденные ошибки за гейм</h3>${lineChart(uePts, { h: 110, min: 0 })}</div>
      <div class="card"><h3>Выводы (последние 5 матчей)</h3>${ins.length ? ins.map((x) => `<div class="list-item"><b>${esc(x.title)}</b><div class="small muted">${esc(x.text)}</div>${x.skill ? `<button class="btn sm mt" data-train="${x.skill}">Собрать тренировку на «${esc(skillName(x.skill))}»</button>` : ""}</div>`).join("") : `<div class="empty small">Записывай ошибки и виннеры — здесь появятся подсказки</div>`}</div></div>
      <div class="card mt">${
        ms.length
          ? ms
              .map((m) => {
                const r = matchResult(m);
                return `<div class="list-item"><div class="spread"><div><b>${fmt(m.date)} · ${esc(m.opp || "Соперник")}</b> ${m.oppType ? `<span class="chip">${esc(D.OPP_TYPES[m.oppType]?.name || "")}</span>` : ""} ${r.known ? `<span class="chip ${r.win ? "green" : r.loss ? "red" : ""}">${r.win ? "Победа" : r.loss ? "Поражение" : "Ничья"} ${r.a}:${r.b}</span>` : `<span class="chip">счёт не указан</span>`}
        <span class="muted small">${(m.games || []).map((g) => g.join("–")).join(", ")}</span></div><div class="row"><button class="btn sm ghost" data-edit-m="${m.id}">✎</button><button class="btn sm ghost danger" data-del-m="${m.id}">✕</button></div></div>
        <div class="small muted">${m.winners != null ? `Виннеры ${m.winners} · Невынужд. ${m.ue} (перед ${m.ueFront || 0} / сред ${m.ueMid || 0} / зад ${m.ueBack || 0}) · Тин ${m.tins || 0}` : ""}${m.goal1 ? ` · Цель: «${esc(m.goal1)}» — ${m.goalHit === "yes" ? "✅" : m.goalHit === "part" ? "🟡" : "❌"}` : ""}</div>
        ${m.good || m.bad ? `<div class="small">${m.good ? "👍 " + esc(m.good) : ""} ${m.bad ? " 👎 " + esc(m.bad) : ""}</div>` : ""}</div>`;
              })
              .join("")
          : `<div class="empty">Матчей пока нет</div>`
      }</div>`;
  };

  function openMatchForm(pre = {}) {
    const m = Object.assign(
      {
        date: today(),
        opp: "",
        oppType: "",
        games: [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        min: 45,
        rpe: 8,
        goal1: "",
        goal2: "",
        goalHit: "",
        winners: "",
        ue: "",
        forced: "",
        ueFront: "",
        ueMid: "",
        ueBack: "",
        tins: "",
        good: "",
        bad: "",
        reflect: [],
      },
      pre,
    );
    const g = [...m.games];
    while (g.length < 5) g.push(["", ""]);
    const ot = m.oppType && D.OPP_TYPES[m.oppType];
    modal(
      `<h2>${pre.id ? "Редактировать" : "Записать"} матч</h2>
      <div class="grid g3"><label>Дата<input name="date" type="date" value="${m.date}"></label><label>Соперник<input name="opp" value="${esc(m.opp)}"></label>
      <label>Стиль соперника<select name="oppType"><option value="">—</option>${Object.entries(
        D.OPP_TYPES,
      )
        .map(
          ([k, v]) =>
            `<option value="${k}" ${m.oppType === k ? "selected" : ""}>${esc(v.name)}</option>`,
        )
        .join("")}</select></label></div>
      <div id="oppPlan" class="tip small" style="${ot ? "" : "display:none"}">${ot ? esc(ot.plan) : ""}</div>
      <h3 class="mt">План (до матча)</h3><div class="grid g2"><label>Цель-процесс 1<input name="goal1" value="${esc(m.goal1)}" placeholder="${esc(pick(D.PROCESS_GOALS))}"></label><label>Цель-процесс 2<input name="goal2" value="${esc(m.goal2)}"></label></div>
      <h3>Счёт по геймам · я – соперник</h3><div class="games">${g.map((x, i) => `<div class="game"><span>${i + 1}</span><input type="number" name="g${i}a" value="${x[0] === 0 && x[1] === 0 ? "" : x[0]}"><i>–</i><input type="number" name="g${i}b" value="${x[0] === 0 && x[1] === 0 ? "" : x[1]}"></div>`).join("")}</div>
      <h3 class="mt">Статистика · по памяти или по видео</h3><div class="grid g4 tight"><label>Мои виннеры<input type="number" data-step name="winners" value="${m.winners}"></label><label>Невынужд. ошибки<input type="number" data-step name="ue" value="${m.ue}"></label><label>Вынужд. ошибки<input type="number" data-step name="forced" value="${m.forced}"></label><label>Мячей в тин<input type="number" data-step name="tins" value="${m.tins}"></label></div>
      <p class="small muted">Где были невынужденные ошибки</p><div class="grid g3 tight3"><label>Перед<input type="number" data-step name="ueFront" value="${m.ueFront}"></label><label>Середина<input type="number" data-step name="ueMid" value="${m.ueMid}"></label><label>Зад<input type="number" data-step name="ueBack" value="${m.ueBack}"></label></div>
      <div class="grid g3 tight"><label>Минут<input type="number" name="min" value="${m.min}"></label><label>RPE<input type="number" min="1" max="10" name="rpe" value="${m.rpe}"></label><label>Цели выполнены?<select name="goalHit"><option value="">—</option><option value="yes" ${m.goalHit === "yes" ? "selected" : ""}>Да</option><option value="part" ${m.goalHit === "part" ? "selected" : ""}>Частично</option><option value="no" ${m.goalHit === "no" ? "selected" : ""}>Нет</option></select></label></div>
      <details class="fold" ${m.good || m.bad ? "open" : ""}><summary>Рефлексия <span class="muted">· по желанию</span></summary>
      <label>Что сработало<input name="good" value="${esc(m.good)}"></label><label>Что не сработало<input name="bad" value="${esc(m.bad)}"></label>
      ${D.REFLECT.match.map((q, i) => `<label>${esc(q)}<input name="mr${i}" value="${esc(m.reflect?.[i] || "")}"></label>`).join("")}</details>
      <div class="row dlg-foot"><button class="btn primary" id="mSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        $("[name=oppType]", dlg).onchange = (e) => {
          const o = D.OPP_TYPES[e.target.value];
          const el = $("#oppPlan");
          el.style.display = o ? "" : "none";
          el.textContent = o ? o.plan : "";
        };
        $("#mSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("date")) return toast("Укажи дату");
          const num = (n) => (f(n) === "" ? null : +f(n));
          const games = [];
          for (let i = 0; i < 5; i++) {
            const a = f(`g${i}a`),
              b = f(`g${i}b`);
            if (a !== "" && b !== "") games.push([+a, +b]);
          }
          const rec = {
            ...m,
            id: m.id || uid(),
            date: f("date"),
            opp: f("opp"),
            oppType: f("oppType"),
            games,
            min: +f("min"),
            rpe: +f("rpe"),
            goal1: f("goal1"),
            goal2: f("goal2"),
            goalHit: f("goalHit"),
            winners: num("winners"),
            ue: num("ue"),
            forced: num("forced"),
            tins: num("tins"),
            ueFront: num("ueFront"),
            ueMid: num("ueMid"),
            ueBack: num("ueBack"),
            good: f("good"),
            bad: f("bad"),
            reflect: D.REFLECT.match.map((_, i) => f("mr" + i)),
          };
          const i = S.matches.findIndex((x) => x.id === rec.id);
          i >= 0 ? (S.matches[i] = rec) : S.matches.push(rec);
          S.matches.sort((a, b) => a.date.localeCompare(b.date));
          save();
          dlg.close();
          toast("Матч сохранён");
          render();
        };
      },
    );
  }

  // ---------- goals ----------
  const goalRow = (g) => {
    const pct = g.target
      ? Math.min(100, Math.round(((+g.current || 0) / g.target) * 100))
      : g.done
        ? 100
        : 0;
    const daysLeft = g.deadline ? daysBetween(today(), g.deadline) : null;
    return `<div class="list-item"><div class="spread"><div><b>${esc(g.title)}</b> <span class="chip ${g.kind === "process" ? "green" : g.kind === "outcome" ? "red" : "blue"}">${{ process: "процесс", performance: "результат", outcome: "итог" }[g.kind] || ""}</span></div>
      <div class="row">${g.target ? `<button class="btn sm" data-gplus="${g.id}">+1</button>` : ""}<button class="btn sm ${g.done ? "green" : ""}" data-gdone="${g.id}">${g.done ? "✓ Выполнена" : "Готово"}</button><button class="btn sm ghost danger" data-gdel="${g.id}">✕</button></div></div>
      ${g.target ? `<div class="bar mt"><i style="width:${pct}%"></i></div><div class="small muted">${g.current || 0} / ${g.target} ${esc(g.unit || "")}</div>` : ""}
      <div class="small muted">${daysLeft != null ? (daysLeft >= 0 ? `Осталось ${daysLeft} ${plural(daysLeft, "день", "дня", "дней")}` : "Срок прошёл") : ""}${g.ifthen ? ` · План «если–то»: ${esc(g.ifthen)}` : ""}</div></div>`;
  };

  V.goals =
    () => `<div class="page-head"><div><h1>Цели</h1><p class="muted">Процесс → результат → итог. Контролируешь процесс.</p></div><button class="btn primary" id="addGoal">+ Новая цель</button></div>
    <div class="card">${S.goals.length ? S.goals.map(goalRow).join("") : `<div class="empty">Целей нет. Примеры:<br>${D.GOAL_EXAMPLES.map((e) => `<span class="chip">${esc(e)}</span>`).join(" ")}</div>`}</div>`;

  function openGoalForm() {
    modal(
      `<h2>Новая цель</h2><label>Формулировка (конкретно и измеримо)<input name="title" placeholder="${esc(pick(D.GOAL_EXAMPLES))}"></label>
      <div class="grid g3"><label>Уровень<select name="kind"><option value="process">процесс</option><option value="performance">результат</option><option value="outcome">итог</option></select></label>
      <label>Целевое число<input type="number" name="target" placeholder="напр. 12"></label><label>Единица<input name="unit" placeholder="тренировок"></label></div>
      <label>Дедлайн<input type="date" name="deadline" value="${addDays(today(), 42)}"></label>
      <label>План «если–то»<input name="ifthen" placeholder="Если вторник 19:00, то иду на корт на 30-минутное соло"></label>
      <div class="row dlg-foot"><button class="btn primary" id="gSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        $("#gSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("title").trim()) return toast("Сформулируй цель");
          S.goals.push({
            id: uid(),
            title: f("title"),
            kind: f("kind"),
            target: f("target") ? +f("target") : null,
            unit: f("unit"),
            current: 0,
            deadline: f("deadline"),
            ifthen: f("ifthen"),
            done: false,
          });
          save();
          dlg.close();
          render();
        };
      },
    );
  }

  // ---------- guide ----------
  V.guide =
    () => `<div class="page-head"><div><h1>Принципы</h1><p class="muted">Выжимка исследования и источники</p></div></div>
    ${D.GUIDE.map((s, i) => `<details ${i === 0 ? "open" : ""}><summary>${esc(s.title)}</summary>${s.html}</details>`).join("")}
    <details><summary>Источники</summary><ul class="small">${D.SOURCES.map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul></details>`;

  // ---------- data ----------
  V.data = () => `<div class="page-head"><h1>Данные и профиль</h1></div>
    <div class="grid g2"><div class="card"><h3>Профиль</h3><label>Имя<input id="prName" value="${esc(S.profile.name)}"></label>
      <label>Уровень игры (влияет на подбор упражнений и ориентиры)<select id="prLevel"><option value="1">Новичок</option><option value="2" ${S.profile.level === 2 ? "selected" : ""}>Средний</option><option value="3" ${S.profile.level === 3 ? "selected" : ""}>Продвинутый</option></select></label>
      <label>Цель: тренировок в неделю<input id="prWeek" type="number" min="1" max="10" value="${S.profile.weeklyTarget}"></label><button class="btn primary" id="prSave">Сохранить</button></div>
    <div class="card"><h3>Резервная копия</h3><p class="muted small">Данные хранятся только в этом браузере (localStorage). Делай экспорт, чтобы не потерять.</p>
      <div class="row"><button class="btn" id="exp">⬇ Экспорт JSON</button><label class="btn" style="margin:0">⬆ Импорт<input type="file" id="imp" accept=".json" hidden></label><button class="btn danger" id="reset">Сбросить всё</button></div></div></div>
    <div class="card mt"><h3>Приложение на телефоне</h3>
      <p class="muted small">Установи сайт на главный экран — он откроется как приложение, без адресной строки, и будет работать на корте без интернета. Во время тренировки экран не гаснет, блоки объявляются голосом и вибрацией.</p>
      ${
        standalone()
          ? `<p>Уже установлено.</p>`
          : `<button class="btn primary install ${installEvt ? "show" : ""}" id="installBtn">Установить приложение</button>
      <p class="small mt"><b>iPhone (Safari):</b> «Поделиться» → «На экран „Домой“».<br><b>Android (Chrome):</b> меню ⋮ → «Установить приложение» или кнопка выше.</p>`
      }
      <p class="muted small">Чтобы установить на телефон, сайт должен открываться по https (например, через GitHub Pages или Netlify). Данные хранятся в каждом браузере отдельно — перенести их с компьютера можно через экспорт и импорт.</p></div>`;

  // ---------- router & events ----------
  // 5 разделов вместо 10 вкладок; внутри раздела — переключатель подвкладок
  const GROUPS = {
    home: [["dashboard", "Главная"]],
    train: [
      ["plan", "План"],
      ["ghost", "Гостинг"],
      ["drills", "Упражнения"],
    ],
    diary: [
      ["log", "Тренировки"],
      ["matches", "Матчи"],
    ],
    progress: [
      ["skills", "Навыки"],
      ["goals", "Цели"],
    ],
    more: [
      ["guide", "Принципы"],
      ["data", "Данные"],
    ],
  };
  const groupOf = (tab) =>
    Object.keys(GROUPS).find((g) => GROUPS[g].some(([t]) => t === tab));
  const lastInGroup = {};

  function render() {
    let tab = (location.hash || "#dashboard").slice(1).split("?")[0];
    if (!V[tab]) tab = "dashboard";
    const g = groupOf(tab);
    lastInGroup[g] = tab;
    const items = GROUPS[g];
    const sub =
      items.length > 1
        ? `<div class="subnav">${items.map(([t, l]) => `<a href="#${t}" class="${t === tab ? "on" : ""}">${l}</a>`).join("")}</div>`
        : "";
    // ушли с экрана корта (например, жестом «назад») — тренировка не должна идти невидимо
    const live =
      S.plan?.running && tab !== "plan"
        ? `<a class="livebar" href="#plan"><span><b>${S.timer?.running ? "Идёт тренировка" : "Тренировка на паузе"}</b> · ${esc(S.timer ? curBlock()?.title || "" : "")}</span><span>Вернуться →</span></a>`
        : S.ghostRun && tab !== "ghost"
          ? `<a class="livebar" href="#ghost"><span><b>${S.ghostRun.running ? "Идёт гостинг" : S.ghostRun.phase === "done" ? "Гостинг завершён" : "Гостинг на паузе"}</b></span><span>Вернуться →</span></a>`
          : "";
    $("#app").innerHTML = live + sub + V[tab]();
    numericKeyboards($("#app"));
    // новая страница открывается сверху; перерисовка той же страницы прокрутку не трогает
    if (render.tab !== tab) window.scrollTo(0, 0);
    render.tab = tab;
    $$("#nav a").forEach((a) => {
      const ag = a.dataset.group;
      a.classList.toggle("active", ag === g);
      a.setAttribute("href", "#" + (lastInGroup[ag] || GROUPS[ag][0][0]));
    });
    bind(tab);
  }

  function bind(tab) {
    const on = (sel, ev, fn) =>
      $$(sel).forEach((el) => el.addEventListener(ev, fn));
    // plan
    on("#pGen, #pRegen", "click", () => {
      const raw = +($("#pMin")?.value || S.plan?.minutes || 45);
      const minutes = Math.min(120, Math.max(20, Math.round(raw) || 45));
      if (minutes !== raw)
        toast(`Длительность: от 20 до 120 минут — взял ${minutes}`);
      S.plan = generatePlan({
        minutes,
        mode: $("#pMode")?.value || S.plan.mode,
        focus: $("#pFocus")?.value || S.plan?.focusSel || "auto",
      });
      save();
      render();
    });
    on("#pStart", "click", () => {
      S.plan.running = true;
      S.timer = { i: 0, scores: {}, running: true };
      beep(); // первый звук по жесту пользователя «разблокирует» аудио на iOS
      startBlock(0, true);
      keepAwake(true);
      startTicker();
      render();
    });
    on("#tPause", "click", togglePause);
    on("#tNext", "click", () => {
      beep(880, 0.1);
      advance();
    });
    on("#tStop", "click", () => {
      if (confirm("Завершить тренировку и записать её в дневник?"))
        finishSession(true);
    });
    // ghost
    const gRead = () => {
      const c = ghostCfg();
      const num = (sel, lo, hi, def) => {
        const v = parseFloat($(sel)?.value);
        return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
      };
      c.sets = Math.round(num("#gSets", 1, 20, c.sets));
      c.work = Math.round(num("#gWork", 10, 180, c.work));
      c.rest = Math.round(num("#gRest", 5, 180, c.rest));
      c.interval = +num("#gInt", 1.5, 8, c.interval).toFixed(1);
      c.points = +($("#gPts")?.value || c.points);
      c.style = $("#gStyle")?.value || c.style;
      save();
      return c;
    };
    on("#gSets, #gWork, #gRest, #gInt", "change", () => {
      const c = gRead();
      $$("[data-gpreset]").forEach((b) => {
        const p = GHOST_PRESETS[b.dataset.gpreset];
        b.classList.toggle(
          "primary",
          p.sets === c.sets &&
            p.work === c.work &&
            p.rest === c.rest &&
            p.interval === c.interval,
        );
      });
      const el = $("#gTotal");
      if (el)
        el.textContent = `Всего ≈ ${Math.round(ghostTotalSec(c) / 60)} мин · около ${Math.floor(c.work / c.interval) * c.sets} команд`;
    });
    on("#gPts, #gStyle", "change", () => {
      gRead();
      render();
    });
    on("[data-gpreset]", "click", (e) => {
      const p = GHOST_PRESETS[e.currentTarget.dataset.gpreset];
      Object.assign(ghostCfg(), {
        sets: p.sets,
        work: p.work,
        rest: p.rest,
        interval: p.interval,
      });
      save();
      render();
    });
    on("#gTest", "click", () => {
      const c = gRead();
      beep();
      if (S.profile.voice === false)
        return toast("Голос выключен в режиме корта");
      if (!("speechSynthesis" in window))
        return toast("Браузер не умеет говорить — будут только сигналы");
      say(
        c.style === "numbers"
          ? "Один. Шесть. Три."
          : "Лево вперёд. Право назад. Право сбоку.",
      );
    });
    on("#gGo", "click", () => {
      gRead();
      ghostStart();
      render();
    });
    on("#gPause", "click", ghostPause);
    on("#gSkip", "click", () => {
      // пропустить текущую фазу (например, сократить отдых)
      const r = S.ghostRun;
      if (!r.running) ghostPause();
      S.ghostRun.endsAt = Date.now();
      ghostTick();
    });
    on("#gStop", "click", () => {
      if (confirm("Остановить гостинг?")) ghostFinish(true);
    });
    on("[data-gv]", "click", (e) => ghostVerdict(e.currentTarget.dataset.gv));
    on("#tPlus", "click", () => changeScore(1));
    on("#tMinus", "click", () => changeScore(-1));
    on("#tVoice", "click", () => {
      S.profile.voice = S.profile.voice === false;
      save();
      if (S.profile.voice) say("Голос включён");
      render();
    });
    // log
    on("#addSession, #dashLog", "click", () => openSessionForm());
    on("[data-edit-s]", "click", (e) =>
      openSessionForm(
        S.sessions.find((s) => s.id === e.currentTarget.dataset.editS),
      ),
    );
    on("[data-del-s]", "click", (e) => {
      if (confirm("Удалить тренировку?")) {
        S.sessions = S.sessions.filter(
          (s) => s.id !== e.currentTarget.dataset.delS,
        );
        save();
        render();
      }
    });
    // skills
    const showLvl = (id, v) => {
      const s = D.SKILLS.find((x) => x.id === id);
      $("#lvlDesc-" + id).textContent = v ? `${v}: ${s.levels[v - 1]}` : "";
    };
    on("[data-rate]", "mouseenter", (e) =>
      showLvl(e.target.dataset.rate, +e.target.dataset.v),
    );
    on("[data-rate]", "mouseleave", (e) =>
      showLvl(e.target.dataset.rate, curRating(e.target.dataset.rate)),
    );
    on("[data-rate]", "click", (e) => {
      const id = e.target.dataset.rate,
        v = +e.target.dataset.v;
      const h = (S.ratings[id] = S.ratings[id] || []);
      if (h.length && h[h.length - 1].date === today()) h[h.length - 1].v = v;
      else h.push({ date: today(), v });
      save();
      // обновляем на месте, без перерисовки страницы — ничего не скачет
      $$(`[data-rate="${id}"]`).forEach((el) =>
        el.classList.toggle("on", +el.dataset.v === v),
      );
      showLvl(id, v);
      $("#skRadar").innerHTML = radar(
        D.SKILLS.map((x) => ({ ...x, v: curRating(x.id) })),
      );
      const hs = $("#skHist");
      if (hs && hs.value === id) hs.dispatchEvent(new Event("change"));
    });
    const hist = $("#skHist");
    if (hist) {
      const draw = () => {
        $("#skHistChart").innerHTML = lineChart(
          (S.ratings[hist.value] || []).map((x) => ({
            v: x.v,
            l: fmt(x.date),
          })),
          { min: 1, max: 5 },
        );
      };
      hist.onchange = draw;
      draw();
    }
    on("[data-tech]", "change", (e) => {
      const t = e.target.dataset.tech;
      (S.tech[t] = S.tech[t] || {})[e.target.dataset.i] = e.target.checked;
      save();
    });
    // drills
    const fl = V.drills.f;
    if (tab === "drills") {
      // обновляем только список: поле поиска не пересоздаётся и клавиатура не закрывается
      $("#fQ").oninput = (e) => {
        fl.q = e.target.value;
        $("#drillList").innerHTML = drillListHtml();
        numericKeyboards($("#drillList"));
        bindScores();
      };
      ["Skill", "Mode", "Type"].forEach(
        (k) =>
          ($("#f" + k).onchange = (e) => {
            fl[k.toLowerCase()] = e.target.value;
            render();
          }),
      );
    }
    const bindScores = () => on("[data-score]", "click", onScore);
    function onScore(e) {
      const id = e.currentTarget.dataset.score;
      const v = $("#sc-" + id).value;
      if (v === "") return;
      (S.scores[id] = S.scores[id] || []).push({ date: today(), v: +v });
      save();
      const d = drillById(id);
      toast(
        masteryReached(d)
          ? "Норма выполнена 2 раза подряд — пора усложнять!"
          : "Результат записан",
      );
      render();
    }
    bindScores();
    // matches
    on("#addMatch", "click", () => openMatchForm());
    on("[data-edit-m]", "click", (e) =>
      openMatchForm(
        S.matches.find((m) => m.id === e.currentTarget.dataset.editM),
      ),
    );
    on("[data-del-m]", "click", (e) => {
      if (confirm("Удалить матч?")) {
        S.matches = S.matches.filter(
          (m) => m.id !== e.currentTarget.dataset.delM,
        );
        save();
        render();
      }
    });
    on("[data-train]", "click", (e) => {
      S.plan = generatePlan({
        minutes: 45,
        mode: "solo",
        focus: e.currentTarget.dataset.train,
      });
      save();
      location.hash = "#plan";
    });
    // goals
    on("#addGoal", "click", openGoalForm);
    on("[data-gplus]", "click", (e) => {
      const g = S.goals.find((x) => x.id === e.currentTarget.dataset.gplus);
      g.current = (+g.current || 0) + 1;
      if (g.target && g.current >= g.target) {
        g.done = true;
        toast("Цель достигнута! 🎉");
      }
      save();
      render();
    });
    on("[data-gdone]", "click", (e) => {
      const g = S.goals.find((x) => x.id === e.currentTarget.dataset.gdone);
      g.done = !g.done;
      save();
      render();
    });
    on("[data-gdel]", "click", (e) => {
      if (!confirm("Удалить цель?")) return;
      S.goals = S.goals.filter((x) => x.id !== e.currentTarget.dataset.gdel);
      save();
      render();
    });
    // data
    on("#prSave", "click", () => {
      S.profile.name = $("#prName").value;
      S.profile.level = +$("#prLevel").value;
      S.profile.weeklyTarget = +$("#prWeek").value || 3;
      save();
      toast("Профиль сохранён");
    });
    on("#exp", "click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(S, null, 2)], { type: "application/json" }),
      );
      a.download = `squash-progress-${today()}.json`;
      a.click();
    });
    on("#imp", "change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      e.target.value = ""; // чтобы тот же файл можно было выбрать ещё раз
      file.text().then((t) => {
        let data;
        try {
          data = JSON.parse(t);
        } catch {
          return alert("Не удалось прочитать файл: это не JSON");
        }
        if (
          !data ||
          typeof data !== "object" ||
          !("sessions" in data || "profile" in data)
        )
          return alert("Это не резервная копия SquashProgress");
        if (!confirm("Импорт заменит все текущие данные. Продолжить?")) return;
        S = normalize(data);
        save();
        toast("Импортировано");
        render();
      });
    });
    on("#installBtn", "click", async () => {
      if (!installEvt) return;
      installEvt.prompt();
      await installEvt.userChoice.catch(() => {});
      installEvt = null;
      render();
    });
    on("#reset", "click", () => {
      if (confirm("Удалить все данные без возможности восстановления?")) {
        S = blank();
        save();
        render();
      }
    });
  }

  // восстановление таймера после перезагрузки или возврата в приложение
  if (S.plan && S.plan.running) {
    if (!S.timer) {
      S.timer = {
        i: 0,
        scores: {},
        running: false,
        leftMs: S.plan.blocks[0].min * 60000,
      };
    } else if (S.timer.running && S.timer.endsAt <= Date.now()) {
      // блок закончился, пока приложение было закрыто — ставим на паузу в начале следующего
      const last = S.timer.i >= S.plan.blocks.length - 1;
      if (!last) S.timer.i++;
      S.timer.running = false;
      S.timer.leftMs = last ? 0 : S.plan.blocks[S.timer.i].min * 60000;
    }
    if (S.timer.running) startTicker();
    save();
  }

  // гостинг после перезагрузки продолжается с паузы — голосу нужен новый жест пользователя
  if (S.ghostRun && S.ghostRun.running) {
    const r = S.ghostRun;
    r.leftMs = Math.max(0, r.endsAt - Date.now());
    r.callLeftMs = Math.max(0, (r.nextCallAt || 0) - Date.now());
    r.running = false;
    save();
  }

  // офлайн-режим и установка на телефон (нужен https или localhost)
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost")
  ) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").catch(() => {});
    // новая версия скачалась в фоне — предлагаем перезагрузить (данные и таймер сохраняются)
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || $("#updBar")) return;
      const bar = document.createElement("div");
      bar.id = "updBar";
      bar.innerHTML = `<span>Доступна новая версия</span><button class="btn sm primary">Обновить</button>`;
      bar.querySelector("button").onclick = () => location.reload();
      document.body.append(bar);
    });
  }

  window.addEventListener("hashchange", render);
  render();
})();
