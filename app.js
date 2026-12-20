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
  const today = () => new Date().toISOString().slice(0, 10);
  const fmt = (d) =>
    new Date(d + "T00:00:00").toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
    });
  const dayMs = 86400000;
  const monday = (d) => {
    const x = new Date(d + "T00:00:00");
    const wd = (x.getDay() + 6) % 7;
    x.setDate(x.getDate() - wd);
    return x.toISOString().slice(0, 10);
  };
  const addDays = (d, n) => {
    const x = new Date(d + "T00:00:00");
    x.setDate(x.getDate() + n);
    return x.toISOString().slice(0, 10);
  };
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
  let S;
  try {
    S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "{}"));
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
    $("#modalBody").innerHTML = html;
    dlg.showModal();
    $$("[data-close]", dlg).forEach((b) => (b.onclick = () => dlg.close()));
    onMount && onMount(dlg);
  };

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
    (m.games || []).forEach(([x, y]) => (x > y ? a++ : b++));
    return { a, b, win: a > b };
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
        return `<rect x="${i * bw + 3}" y="${h - bh}" width="${bw - 6}" height="${bh}" rx="3" fill="${d.color || color}" opacity="${d[key] ? 1 : 0.25}"><title>${esc(d[label])}: ${fmtV(d[key])}</title></rect><text x="${i * bw + bw / 2}" y="${h + 15}" text-anchor="middle">${esc(d[label])}</text>`;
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
    return {
      id: uid(),
      created: today(),
      minutes,
      mode,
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
    if (document.visibilityState === "visible" && S.timer?.running) {
      keepAwake(true); // браузер снимает блокировку при сворачивании — берём заново
      tick();
    }
  });
  // ---------- views ----------
  const V = {};

  V.dashboard = () => {
    const wk = weeklyLoads(1)[0];
    const ls = loadStatus();
    const streak = weekStreak();
    const last10 = S.matches.slice(-10);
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
    return `
      <div class="page-head"><div><h1>Привет${S.profile.name ? ", " + esc(S.profile.name) : ""}!</h1><p class="muted">Прогресс = осознанная практика + измерение + разбор матчей.</p></div>
      <a class="btn primary" href="#plan">Собрать тренировку</a></div>
      ${rated < 4 ? `<div class="card hl"><h3>Начни с самооценки</h3><p class="muted">Оцени навыки по рубрике 1–5. Тогда генератор будет собирать тренировки под твои слабые места.</p><a class="btn primary" href="#skills">Оценить навыки</a></div><div class="mt"></div>` : ""}
      <div class="grid g4">
        <div class="card stat"><div class="v">${wk.count}/${S.profile.weeklyTarget}</div><div class="l">тренировок на этой неделе</div><div class="bar mt"><i style="width:${Math.min(100, (wk.count / S.profile.weeklyTarget) * 100)}%"></i></div></div>
        <div class="card stat"><div class="v">${streak}</div><div class="l">${plural(streak, "неделя", "недели", "недель")} подряд без пропусков</div></div>
        <div class="card stat"><div class="v">${wk.min}</div><div class="l">минут за неделю · нагрузка ${wk.load} AU</div></div>
        <div class="card stat"><div class="v">${last10.length ? Math.round((wins / last10.length) * 100) + "%" : "—"}</div><div class="l">побед в последних ${last10.length || 10} матчах</div></div>
      </div>
      <div class="grid g2 mt">
        <div class="card ${ls.level === "warn" ? "warn" : ""}"><h3>Нагрузка ${ls.ratio ? `· индекс ${ls.ratio.toFixed(2)}` : ""}</h3><p class="${ls.level === "ok" ? "" : "muted"}">${esc(ls.text)}</p>${barChart(
          weeklyLoads(8).map((w) => ({ v: w.load, l: fmt(w.week) })),
          { h: 90 },
        )}</div>
        <div class="card"><h3>Рекомендация на сегодня</h3>${weak ? `<p>Слабое место: <b>${esc(weak.name)}</b>${curRating(weak.id) ? ` (уровень ${curRating(weak.id)}/5)` : ""}.</p>${recDrill ? `<p class="muted small">Попробуй: <b>${esc(recDrill.name)}</b> — ${esc(recDrill.metric?.label || "")}</p>` : ""}` : ""}
          <div class="tip mt">💡 ${esc(tip)}</div></div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h3>Выводы по матчам</h3>${
          insights.length
            ? insights
                .slice(0, 3)
                .map(
                  (x) =>
                    `<div class="list-item"><b>${esc(x.title)}</b><div class="muted small">${esc(x.text)}</div></div>`,
                )
                .join("")
            : `<div class="empty small">Запиши хотя бы один матч с подсчётом ошибок и виннеров</div>`
        }</div>
        <div class="card"><h3>Ближайшая цель</h3>${goal ? goalRow(goal) : `<div class="empty small">Поставь цель-процесс, например: «3 соло-тренировки в неделю по 30 минут»</div><a class="btn" href="#goals">Добавить цель</a>`}</div>
      </div>`;
  };

  V.plan = () => {
    if (S.plan && S.plan.running) return timerView();
    const p = S.plan;
    return `
      <div class="page-head"><div><h1>Тренировка</h1><p class="muted">Генератор собирает план под самые слабые навыки: соло — чередуя контроль и силу, гостинг в конце; пара — упражнения → игра с условием → игра под давлением.</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Длительность, мин<input id="pMin" type="number" min="20" max="120" step="5" value="${p?.minutes || 45}"></label>
        <label>Формат<select id="pMode"><option value="solo">Соло</option><option value="pair" ${p?.mode === "pair" ? "selected" : ""}>С партнёром</option></select></label>
        <label>Фокус<select id="pFocus"><option value="auto">Авто: 2 самых слабых навыка</option>${D.SKILLS.filter(
          (s) => s.trainable !== false,
        )
          .map((s) => `<option value="${s.id}">${esc(s.name)}</option>`)
          .join("")}</select></label>
        <label>&nbsp;<button class="btn primary" id="pGen" style="width:100%">Сгенерировать</button></label>
      </div></div>
      ${
        p
          ? `<div class="card mt"><div class="spread"><div><h2>План на ${p.minutes} мин · ${p.mode === "solo" ? "соло" : "в паре"}</h2><p class="muted small">Фокус: ${p.focus.map(skillName).join(", ")} · Подсказка-внимание: «${esc(p.cue)}»</p></div>
        <div class="row"><button class="btn" id="pRegen">↻ Другой вариант</button><button class="btn green" id="pStart">▶ Начать с таймером</button></div></div>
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
    ${b.metric ? `<div class="small">🎯 ${esc(b.metric)}</div>` : ""}${b.harder ? `<div class="small" style="color:var(--accent2)">⬆ Ты стабильно выполняешь норму — делай усложнение: ${esc(b.harder)}</div>` : ""}${b.easier ? `<div class="small" style="color:var(--danger)">⬇ Последние результаты ниже половины нормы — упрости упражнение</div>` : ""}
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
          ? `<div class="court-metric">🎯 ${esc(b.metric)}</div>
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
      <h3 class="mt">Рефлексия</h3>${D.REFLECT.session.map((q, i) => `<label>${esc(q)}<input name="r${i}" value="${esc(s.reflect?.[i] || "")}"></label>`).join("")}
      <label>Заметки<textarea name="notes">${esc(s.notes)}</textarea></label>
      <div class="row"><button class="btn primary" id="sSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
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
    return `<div class="page-head"><div><h1>Дневник</h1><p class="muted">Нагрузка = минуты × RPE (метод session-RPE). Растить её стоит плавно.</p></div><button class="btn primary" id="addSession">+ Записать тренировку</button></div>
      <div class="grid g2"><div class="card"><h3>Нагрузка по неделям (AU)</h3>${barChart(w.map((x) => ({ v: x.load, l: fmt(x.week) })))}</div>
      <div class="card"><h3>Минуты на корте по неделям</h3>${barChart(w.map((x) => ({ v: x.min, l: fmt(x.week), color: "var(--accent2)" })))}</div></div>
      <div class="card mt">${list.length ? `<table><tr><th>Дата</th><th>Тип</th><th>Мин</th><th>RPE</th><th>Фокус</th><th>Заметки</th><th></th></tr>${list.map((s) => `<tr><td>${fmt(s.date)}</td><td>${esc(D.SESSION_TYPES[s.type])}</td><td>${s.min}</td><td>${s.rpe}</td><td>${s.skills.map((k) => `<span class="chip">${esc(skillName(k))}</span>`).join("")}</td><td class="small muted">${esc([...(s.reflect || []).filter(Boolean), s.notes].filter(Boolean).join(" · ").slice(0, 140))}</td><td class="row"><button class="btn sm ghost" data-edit-s="${s.id}">✎</button><button class="btn sm ghost danger" data-del-s="${s.id}">✕</button></td></tr>`).join("")}</table>` : `<div class="empty">Пока пусто. Запиши первую тренировку.</div>`}</div>`;
  };

  V.skills = () => {
    const items = D.SKILLS.map((s) => ({ ...s, v: curRating(s.id) }));
    return `<div class="page-head"><div><h1>Навыки</h1><p class="muted">Оцени каждый навык по наблюдаемым признакам (1–5). Переоценивай раз в 4–6 недель, лучше по видео.</p></div></div>
      <div class="grid g2"><div class="card" id="skRadar" style="display:grid;place-items:center">${radar(items)}</div>
      <div class="card"><h3>История оценок</h3><select id="skHist">${D.SKILLS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select><div id="skHistChart" class="mt"></div></div></div>
      <div class="card mt"><h2>Рубрика самооценки</h2><table class="rubric">${D.SKILLS.map(
        (
          s,
        ) => `<tr><td>${esc(s.name)}<div class="muted small" style="font-weight:400">${s.group || ""}</div></td><td>
        <div>${[1, 2, 3, 4, 5].map((n) => `<span class="lvl ${curRating(s.id) === n ? "on" : ""}" data-rate="${s.id}" data-v="${n}">${n}</span>`).join("")}</div>
        <div class="small muted mt lvl-desc" id="lvlDesc-${s.id}">${curRating(s.id) ? esc(s.levels[curRating(s.id) - 1]) : "Наведи на цифру, чтобы увидеть описание; кликни, чтобы выбрать."}</div></td></tr>`,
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
    const list = D.DRILLS.filter(
      (d) =>
        (!f.skill || d.skills.includes(f.skill)) &&
        (!f.mode || d.mode === f.mode || d.mode === "both") &&
        (!f.type || d.type === f.type) &&
        (!f.q ||
          (d.name + d.en + d.desc).toLowerCase().includes(f.q.toLowerCase())),
    );
    return `<div class="page-head"><div><h1>Упражнения</h1><p class="muted">${D.DRILLS.length} упражнений с измеримой целью. Записывай результат — прогресс виден на графике. Целевая успешность 60–80%: два раза подряд выполнил норму — усложняй, дважды меньше половины — упрости.</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Поиск<input id="fQ" value="${esc(f.q)}" placeholder="драйв, бласт…"></label>
        <label>Навык<select id="fSkill"><option value="">все</option>${D.SKILLS.map((s) => `<option value="${s.id}" ${f.skill === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label>Формат<select id="fMode"><option value="">все</option><option value="solo" ${f.mode === "solo" ? "selected" : ""}>соло</option><option value="pair" ${f.mode === "pair" ? "selected" : ""}>в паре</option></select></label>
        <label>Тип<select id="fType"><option value="">все</option>${["power", "control", "touch", "move", "game", "pressure"].map((t) => `<option value="${t}" ${f.type === t ? "selected" : ""}>${typeName(t)}</option>`).join("")}</select></label>
      </div></div>
      <div class="grid g2 mt">${list.map(drillCard).join("") || `<div class="empty">Ничего не найдено</div>`}</div>`;
  };
  const drillCard = (d) => {
    const best = bestScore(d.id),
      hist = S.scores[d.id] || [],
      bench = benchFor(d),
      m = masteryReached(d);
    return `<div class="card drill-card"><h3><span>${esc(d.name)}<div class="muted small" style="font-weight:400">${esc(d.en || "")}</div></span><span>${"●".repeat(d.level)}<span class="muted">${"●".repeat(3 - d.level)}</span></span></h3>
      <div>${d.mode === "solo" ? `<span class="chip blue">соло</span>` : d.mode === "pair" ? `<span class="chip green">в паре</span>` : `<span class="chip">соло/пара</span>`}<span class="chip">${typeName(d.type)}</span>${d.skills.map((s) => `<span class="chip">${esc(skillName(s))}</span>`).join("")}<span class="chip">${d.min}′</span></div>
      <p class="small mt">${esc(d.desc)}</p>
      ${d.metric ? `<div class="metric">🎯 ${esc(d.metric.label)}${d.metric.bench ? `<div class="muted">Ориентиры: новичок ${d.metric.bench[0]} · средний ${d.metric.bench[1]} · продвинутый ${d.metric.bench[2]}${d.metric.estimate ? " (оценка)" : ""}</div>` : ""}</div>` : ""}
      ${d.harder ? `<p class="small ${m ? "" : "muted"}" ${m ? 'style="color:var(--accent2)"' : ""}>⬆ Усложнение: ${esc(d.harder)}</p>` : ""}
      ${struggling(d) ? `<p class="small" style="color:var(--danger)">⬇ Два последних результата меньше половины ориентира — упрости: шире мишень, медленнее темп, меньше расстояние.</p>` : ""}
      ${d.src ? `<p class="small muted">Источник: ${esc(d.src)}</p>` : ""}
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
    const ins = matchInsights();
    const uePts = S.matches
      .filter((m) => m.ue != null && m.games?.length)
      .map((m) => ({ v: +(m.ue / m.games.length).toFixed(1), l: fmt(m.date) }));
    return `<div class="page-head"><div><h1>Матчи</h1><p class="muted">Перед матчем — 1–2 цели-процесса. После — виннеры, ошибки и откуда они. Это главные показатели, по данным исследований.</p></div><button class="btn primary" id="addMatch">+ Записать матч</button></div>
      <div class="grid g4"><div class="card stat"><div class="v">${tot}</div><div class="l">матчей</div></div><div class="card stat"><div class="v">${w}–${tot - w}</div><div class="l">победы–поражения</div></div>
      <div class="card stat"><div class="v">${uePts.length ? uePts[uePts.length - 1].v : "—"}</div><div class="l">невынужд. ошибок за гейм (последний)</div></div>
      <div class="card stat"><div class="v">${S.matches.filter((m) => m.goal1).length ? Math.round((S.matches.filter((m) => m.goalHit === "yes").length / S.matches.filter((m) => m.goal1).length) * 100) + "%" : "—"}</div><div class="l">матчей с выполненной целью-процессом</div></div></div>
      <div class="grid g2 mt"><div class="card"><h3>Невынужденные ошибки за гейм</h3>${lineChart(uePts, { h: 110, min: 0 })}</div>
      <div class="card"><h3>Выводы (последние 5 матчей)</h3>${ins.length ? ins.map((x) => `<div class="list-item"><b>${esc(x.title)}</b><div class="small muted">${esc(x.text)}</div>${x.skill ? `<button class="btn sm mt" data-train="${x.skill}">Собрать тренировку на «${esc(skillName(x.skill))}»</button>` : ""}</div>`).join("") : `<div class="empty small">Записывай ошибки и виннеры — здесь появятся подсказки</div>`}</div></div>
      <div class="card mt">${
        ms.length
          ? ms
              .map((m) => {
                const r = matchResult(m);
                return `<div class="list-item"><div class="spread"><div><b>${fmt(m.date)} · ${esc(m.opp || "Соперник")}</b> ${m.oppType ? `<span class="chip">${esc(D.OPP_TYPES[m.oppType]?.name || "")}</span>` : ""} <span class="chip ${r.win ? "green" : "red"}">${r.win ? "Победа" : "Поражение"} ${r.a}:${r.b}</span>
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
      <h3>Счёт по геймам (я – соперник)</h3><div class="row">${g.map((x, i) => `<span class="row" style="gap:2px"><input style="width:52px" type="number" name="g${i}a" value="${x[0] === 0 && x[1] === 0 ? "" : x[0]}">–<input style="width:52px" type="number" name="g${i}b" value="${x[0] === 0 && x[1] === 0 ? "" : x[1]}"></span>`).join("")}</div>
      <h3 class="mt">Статистика (по памяти или по видео)</h3><div class="grid g4"><label>Мои виннеры<input type="number" name="winners" value="${m.winners}"></label><label>Невынужд. ошибки<input type="number" name="ue" value="${m.ue}"></label><label>Вынужд. ошибки<input type="number" name="forced" value="${m.forced}"></label><label>Мячей в тин<input type="number" name="tins" value="${m.tins}"></label></div>
      <div class="grid g3"><label>Невынужд. из передней зоны<input type="number" name="ueFront" value="${m.ueFront}"></label><label>…из средней<input type="number" name="ueMid" value="${m.ueMid}"></label><label>…из задней<input type="number" name="ueBack" value="${m.ueBack}"></label></div>
      <div class="grid g3"><label>Минут<input type="number" name="min" value="${m.min}"></label><label>RPE<input type="number" min="1" max="10" name="rpe" value="${m.rpe}"></label><label>Цели выполнены?<select name="goalHit"><option value="">—</option><option value="yes" ${m.goalHit === "yes" ? "selected" : ""}>Да</option><option value="part" ${m.goalHit === "part" ? "selected" : ""}>Частично</option><option value="no" ${m.goalHit === "no" ? "selected" : ""}>Нет</option></select></label></div>
      <label>Что сработало<input name="good" value="${esc(m.good)}"></label><label>Что не сработало<input name="bad" value="${esc(m.bad)}"></label>
      ${D.REFLECT.match.map((q, i) => `<label>${esc(q)}<input name="mr${i}" value="${esc(m.reflect?.[i] || "")}"></label>`).join("")}
      <div class="row"><button class="btn primary" id="mSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        $("[name=oppType]", dlg).onchange = (e) => {
          const o = D.OPP_TYPES[e.target.value];
          const el = $("#oppPlan");
          el.style.display = o ? "" : "none";
          el.textContent = o ? o.plan : "";
        };
        $("#mSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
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
    const daysLeft = g.deadline
      ? Math.ceil((new Date(g.deadline) - new Date(today())) / dayMs)
      : null;
    return `<div class="list-item"><div class="spread"><div><b>${esc(g.title)}</b> <span class="chip ${g.kind === "process" ? "green" : g.kind === "outcome" ? "red" : "blue"}">${{ process: "процесс", performance: "результат", outcome: "итог" }[g.kind] || ""}</span></div>
      <div class="row">${g.target ? `<button class="btn sm" data-gplus="${g.id}">+1</button>` : ""}<button class="btn sm ${g.done ? "green" : ""}" data-gdone="${g.id}">${g.done ? "✓ Выполнена" : "Готово"}</button><button class="btn sm ghost danger" data-gdel="${g.id}">✕</button></div></div>
      ${g.target ? `<div class="bar mt"><i style="width:${pct}%"></i></div><div class="small muted">${g.current || 0} / ${g.target} ${esc(g.unit || "")}</div>` : ""}
      <div class="small muted">${daysLeft != null ? (daysLeft >= 0 ? `Осталось ${daysLeft} ${plural(daysLeft, "день", "дня", "дней")}` : "Срок прошёл") : ""}${g.ifthen ? ` · План «если–то»: ${esc(g.ifthen)}` : ""}</div></div>`;
  };

  V.goals =
    () => `<div class="page-head"><div><h1>Цели</h1><p class="muted">Сочетай цели трёх уровней: <b>процесс</b> (что делаешь), <b>результат</b> (измеримый показатель), <b>итог</b> (победы, рейтинг). Процесс контролируешь сам, итог — нет. План «если–то» повышает шанс выполнения.</p></div><button class="btn primary" id="addGoal">+ Новая цель</button></div>
    <div class="card">${S.goals.length ? S.goals.map(goalRow).join("") : `<div class="empty">Целей нет. Примеры:<br>${D.GOAL_EXAMPLES.map((e) => `<span class="chip">${esc(e)}</span>`).join(" ")}</div>`}</div>`;

  function openGoalForm() {
    modal(
      `<h2>Новая цель</h2><label>Формулировка (конкретно и измеримо)<input name="title" placeholder="${esc(pick(D.GOAL_EXAMPLES))}"></label>
      <div class="grid g3"><label>Уровень<select name="kind"><option value="process">процесс</option><option value="performance">результат</option><option value="outcome">итог</option></select></label>
      <label>Целевое число<input type="number" name="target" placeholder="напр. 12"></label><label>Единица<input name="unit" placeholder="тренировок"></label></div>
      <label>Дедлайн<input type="date" name="deadline" value="${addDays(today(), 42)}"></label>
      <label>План «если–то»<input name="ifthen" placeholder="Если вторник 19:00, то иду на корт на 30-минутное соло"></label>
      <div class="row"><button class="btn primary" id="gSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        $("#gSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("title")) return;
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
    () => `<div class="page-head"><div><h1>Принципы прогресса</h1><p class="muted">Выжимка исследования: коучинговые источники, федерации и научные работы по сквошу, моторному обучению и спортивной психологии.</p></div></div>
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
          ? `<p>✅ Уже установлено.</p>`
          : `<button class="btn primary install ${installEvt ? "show" : ""}" id="installBtn">Установить приложение</button>
      <p class="small mt"><b>iPhone (Safari):</b> «Поделиться» → «На экран „Домой“».<br><b>Android (Chrome):</b> меню ⋮ → «Установить приложение» или кнопка выше.</p>`
      }
      <p class="muted small">Чтобы установить на телефон, сайт должен открываться по https (например, через GitHub Pages или Netlify). Данные хранятся в каждом браузере отдельно — перенести их с компьютера можно через экспорт и импорт.</p></div>`;

  // ---------- router & events ----------
  function render() {
    const tab = (location.hash || "#dashboard").slice(1).split("?")[0];
    const view = V[tab] || V.dashboard;
    $("#app").innerHTML = view();
    $$("#nav a").forEach((a) =>
      a.classList.toggle(
        "active",
        a.dataset.tab === (V[tab] ? tab : "dashboard"),
      ),
    );
    bind(tab);
  }

  function bind(tab) {
    const on = (sel, ev, fn) =>
      $$(sel).forEach((el) => el.addEventListener(ev, fn));
    // plan
    on("#pGen, #pRegen", "click", () => {
      S.plan = generatePlan({
        minutes: +($("#pMin")?.value || S.plan?.minutes || 45),
        mode: $("#pMode")?.value || S.plan.mode,
        focus: $("#pFocus")?.value || "auto",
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
    on("#tPlus", "click", () => changeScore(1));
    on("#tMinus", "click", () => changeScore(-1));
    on("#tVoice", "click", () => {
      S.profile.voice = S.profile.voice === false;
      save();
      if (S.profile.voice) say("Голос включён");
      render();
    });
    // log
    on("#addSession", "click", () => openSessionForm());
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
      $("#lvlDesc-" + id).textContent = v
        ? `${v}: ${s.levels[v - 1]}`
        : "Наведи на цифру, чтобы увидеть описание; кликни, чтобы выбрать.";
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
      $("#fQ").oninput = (e) => {
        fl.q = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const q = $("#fQ");
        q.focus();
        q.setSelectionRange(pos, pos);
      };
      ["Skill", "Mode", "Type"].forEach(
        (k) =>
          ($("#f" + k).onchange = (e) => {
            fl[k.toLowerCase()] = e.target.value;
            render();
          }),
      );
    }
    on("[data-score]", "click", (e) => {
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
    });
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
      file.text().then((t) => {
        try {
          S = Object.assign(blank(), JSON.parse(t));
          save();
          toast("Импортировано");
          render();
        } catch {
          alert("Не удалось прочитать файл");
        }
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

  // офлайн-режим и установка на телефон (нужен https или localhost)
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost")
  ) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  window.addEventListener("hashchange", render);
  render();
})();
