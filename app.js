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

  const ruNum = (n) => String(n).replace(".", ","); // 3.2 → 3,2
  const nCalls = (n) => `${n} ${plural(n, "команда", "команды", "команд")}`;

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
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const okDate = (d) =>
    typeof d === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    !isNaN(parseD(d));
  const isNum = (x) => x !== null && x !== "" && Number.isFinite(+x);
  const toNum = (x, def = 0) => (isNum(x) ? +x : def);
  const cleanId = (x) => String(x ?? "").replace(/[^\w-]/g, "") || uid();
  const strs = (a) =>
    Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
  const objs = (a) => (Array.isArray(a) ? a.filter(isObj) : []);
  const normPlan = (p) => {
    if (!isObj(p)) return null;
    const blocks = objs(p.blocks)
      .filter((b) => +b.min > 0)
      .map((b) => ({
        ...b,
        id: cleanId(b.id),
        kind: ["warm", "main", "game", "cool"].includes(b.kind)
          ? b.kind
          : "main",
        title: String(b.title ?? "Блок"),
        min: +b.min,
      }));
    if (!blocks.length) return null;
    return {
      ...p,
      blocks,
      minutes: toNum(
        p.minutes,
        blocks.reduce((sum, b) => sum + b.min, 0),
      ),
      mode: p.mode === "pair" ? "pair" : "solo",
      focus: strs(p.focus),
      cue: String(p.cue ?? ""),
      running: !!p.running,
    };
  };
  const normalize = (raw) => {
    const o = isObj(raw) ? raw : {};
    const S2 = Object.assign(blank(), o);
    const pr = isObj(o.profile) ? o.profile : {};
    S2.profile = {
      ...blank().profile,
      ...pr,
      name: String(pr.name ?? "").trim(),
      level: [1, 2, 3].includes(+pr.level) ? +pr.level : 1,
      weeklyTarget: Math.min(
        14,
        Math.max(1, Math.round(toNum(pr.weeklyTarget)) || 3),
      ),
    };
    S2.sessions = objs(o.sessions)
      .filter((x) => okDate(x.date))
      .map((x) => ({
        ...x,
        id: cleanId(x.id),
        type: String(x.type || "solo"),
        min: Math.max(0, toNum(x.min)),
        skills: strs(x.skills),
        notes: String(x.notes ?? ""),
        scores: objs(x.scores),
      }));
    S2.matches = objs(o.matches).filter((x) => okDate(x.date));
    S2.goals = objs(o.goals).map((g) => ({
      ...g,
      id: cleanId(g.id),
      title: String(g.title ?? "Цель"),
      unit: String(g.unit ?? ""),
      target: +g.target > 0 ? +g.target : null,
      current: Math.max(0, toNum(g.current)),
      deadline: okDate(g.deadline) ? g.deadline : "",
      done: !!g.done,
    }));
    const series = (src, ok) =>
      Object.fromEntries(
        Object.entries(isObj(src) ? src : {})
          .map(([k, h]) => [
            k,
            objs(h)
              .filter((x) => isNum(x.v) && ok(+x.v))
              .map((x) => ({ ...x, v: +x.v })),
          ])
          .filter(([, h]) => h.length),
      );
    S2.ratings = series(o.ratings, (v) => [1, 2, 3, 4, 5].includes(v));
    S2.scores = series(o.scores, () => true);
    S2.tech = isObj(o.tech) ? o.tech : {};
    S2.plan = normPlan(o.plan);
    const t = o.timer;
    S2.timer =
      S2.plan?.running &&
      isObj(t) &&
      S2.plan.blocks[t.i] &&
      isNum(t.running ? t.endsAt : t.leftMs)
        ? { ...t, scores: isObj(t.scores) ? t.scores : {} }
        : null;
    const r = o.ghostRun;
    S2.ghostRun =
      isObj(r) &&
      ["ready", "work", "rest", "done"].includes(r.phase) &&
      (r.phase === "done" || isNum(r.running ? r.endsAt : r.leftMs))
        ? {
            ...r,
            calls: toNum(r.calls),
            set: toNum(r.set),
            spentMs: toNum(r.spentMs),
          }
        : null;
    const c = o.ghostCfg;
    if (
      !isObj(c) ||
      !["sets", "work", "rest", "interval"].every((k) => +c[k] > 0)
    )
      delete S2.ghostCfg;
    S2.ghostLog = objs(o.ghostLog).filter((x) => okDate(x.date));
    return S2;
  };
  let S;
  try {
    S = normalize(JSON.parse(localStorage.getItem(KEY) || "{}"));
  } catch {
    S = blank();
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch {
      toast("Не удалось сохранить: в браузере нет места или закрыт доступ");
    }
  };

  const toast = (msg) => {
    const t = $("#toast");
    // открытое окно лежит поверх всей страницы — показываем сообщение внутри него
    const dlg = $("#modal");
    (dlg.open ? dlg : document.body).append(t);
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
    if (!dlg.open) dlg.showModal();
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
  // тренировка закончилась, пока открыто другое окно, — форма записи дождётся его закрытия
  const whenDialogFree = (fn) => {
    const dlg = $("#modal");
    if (!dlg.open) return fn();
    dlg.addEventListener(
      "close",
      () => setTimeout(() => whenDialogFree(fn), 60),
      { once: true },
    );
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
    // навык без оценки считаем средним (3): слабые идут раньше него, сильные — позже
    const rated = pool.map((s) => ({ s, v: curRating(s.id) || 3 }));
    return rated
      .sort((a, b) => a.v - b.v || (a.s.prio || 9) - (b.s.prio || 9))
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
    // норма 0 — «пока не ждём результата»: выполнить её нельзя (кроме счёта, который бывает отрицательным)
    return (
      b != null &&
      (b > 0 || !!d.metric.signed) &&
      l.length >= 2 &&
      l.every((x) => x.v >= b)
    );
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
    // линия цели тоже должна попасть в график
    const vals = pts.map((p) => p.v).concat(ref ?? []);
    const lo = min ?? Math.min(...vals),
      hi = max ?? Math.max(...vals);
    const rng = hi - lo || 1;
    const X = (i) => 20 + (i / (pts.length - 1)) * (w - 40);
    const Y = (v) => 10 + (1 - (v - lo) / rng) * (h - 20);
    const path = pts
      .map((p, i) => `${i ? "L" : "M"}${X(i)},${Y(p.v)}`)
      .join("");
    const refLine =
      ref != null
        ? `<line x1="20" x2="${w - 20}" y1="${Y(ref)}" y2="${Y(ref)}" stroke="var(--accent2)" stroke-dasharray="4 4"/>`
        : "";
    // подпись цели рисуем последней, с обводкой под цвет карточки, — линия графика её не перекрывает
    const refText =
      ref != null
        ? `<text class="ref" x="${w - 22}" y="${Y(ref) < 18 ? Y(ref) + 14 : Y(ref) - 4}" text-anchor="end">цель ${ref}</text>`
        : "";
    return `<svg viewBox="0 0 ${w} ${h + 18}" width="100%">${refLine}<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.v)}" r="3.5" fill="var(--accent)"><title>${esc(p.l)}: ${p.v}</title></circle>`).join("")}${refText}<text x="20" y="${h + 14}">${esc(pts[0].l)}</text><text x="${w - 20}" y="${h + 14}" text-anchor="end">${esc(pts[pts.length - 1].l)}</text></svg>`;
  };
  const radar = (items, max = 5, size = 300) => {
    const n = items.length,
      c = size / 2,
      r = c - 58;
    const pt = (i, v) => {
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      return [c + Math.cos(a) * r * (v / max), c + Math.sin(a) * r * (v / max)];
    };
    let g = "";
    for (let k = 1; k <= max; k++)
      g += `<polygon points="${items.map((_, i) => pt(i, k).join(",")).join(" ")}" fill="none" stroke="var(--line)"/>`;
    items.forEach((it, i) => {
      const [x, y] = pt(i, max);
      // подписи стоят снаружи сетки: слева прижаты вправо, справа — влево
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      const lx = c + Math.cos(a) * (r + 9);
      const ly = c + Math.sin(a) * (r + 13);
      const side = Math.abs(Math.cos(a)) < 0.2 ? "middle" : Math.cos(a) > 0 ? "start" : "end";
      g += `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="var(--line)"/><text x="${lx}" y="${ly}" text-anchor="${side}" dominant-baseline="middle">${esc(it.short || it.name)}</text>`;
    });
    const poly = items.map((it, i) => pt(i, it.v || 0).join(",")).join(" ");
    return `<svg viewBox="0 32 ${size} ${size - 64}" width="100%" style="max-width:${size + 60}px">${g}<polygon points="${poly}" class="radar-fill"/></svg>`;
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
        : D.SKILLS.filter((s) => s.id === focus);
    if (!focusSkills.length) focusSkills.push(...weakestSkills(2));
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
      const pairOk = (d) => d.mode !== "solo" && levelOk(d);
      const drillTypes = ["control", "touch", "power"];
      // игры берём первыми: иначе их разберут упражнения и время останется без занятия
      const pd =
        minutes >= 45
          ? take(D.DRILLS.filter((d) => d.type === "pressure" && pairOk(d)))
          : null;
      const games = D.DRILLS.filter((d) => d.type === "game" && pairOk(d));
      const cg =
        take(
          games.filter((d) => focusSkills.some((s) => d.skills.includes(s.id))),
        ) || take(games);
      const game = Math.round(left * 0.3),
        pres = pd ? Math.round(left * 0.15) : 0;
      let drillTime = left - game - pres;
      let i = 0;
      while (drillTime >= 6) {
        const sk = focusSkills[i % focusSkills.length];
        const d =
          take(drillsFor(sk.id, "pair", drillTypes)) ||
          take(drillsFor(sk.id, "pair")) ||
          take(
            D.DRILLS.filter((x) => drillTypes.includes(x.type) && pairOk(x)),
          );
        if (!d) break;
        const len = Math.min(drillTime, 10);
        addDrill(d, len);
        drillTime -= len;
        i++;
      }
      addDrill(cg, game + drillTime);
      addDrill(pd, pres);
    }
    push("cool", "Заминка и рефлексия", cool, {
      desc: "Спокойно походи, при желании потянись. Запиши одну вещь, которая получилась, и одну на следующий раз.",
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
      // на iPhone после звонка или блокировки состояние бывает "interrupted"
      if (audio.state !== "running") audio.resume().catch(() => {});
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
  const canSpeak = () =>
    S.profile.voice !== false && "speechSynthesis" in window;
  const hush = () => window.speechSynthesis?.cancel();
  const say = (text) => {
    if (!canSpeak()) return;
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
  let wantAwake = false;
  const keepAwake = async (on) => {
    // экран не гаснет, пока идёт тренировка (Screen Wake Lock API)
    wantAwake = on;
    try {
      if (on && "wakeLock" in navigator && !wakeLock) {
        const lock = await navigator.wakeLock.request("screen");
        // пока браузер отвечал, тренировку могли остановить
        if (!wantAwake || wakeLock) return await lock.release();
        wakeLock = lock;
        lock.addEventListener("release", () => {
          if (wakeLock === lock) wakeLock = null;
        });
      } else if (!on && wakeLock) {
        const lock = wakeLock;
        wakeLock = null;
        await lock.release();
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
    if (running) {
      startTicker();
      keepAwake(true);
    }
    save();
    say(`${b.title}. ${b.min} ${plural(b.min, "минута", "минуты", "минут")}.`);
  }
  function advance() {
    const t = S.timer;
    // время последнего блока считает finishSession — иначе повторное завершение прибавит его ещё раз
    if (t.i >= S.plan.blocks.length - 1) return finishSession(false);
    t.spent = (t.spent || 0) + blockSpent(); // фактически потраченные секунды
    startBlock(t.i + 1, true);
    renderFor("plan");
  }
  const blockSpent = () => curBlock().min * 60 - leftSec();
  const pauseTimer = () => {
    const t = S.timer;
    if (!t?.running) return false;
    t.leftMs = Math.max(0, t.endsAt - Date.now());
    t.running = false;
    keepAwake(false);
    return true;
  };
  function togglePause() {
    const t = S.timer;
    if (!pauseTimer()) {
      pauseGhost(); // одновременно идёт что-то одно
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
      startTicker();
      tick();
    }
    if (S.ghostRun?.running && ghostH) {
      keepAwake(true);
      ghostTick();
    }
    freshDay();
  });
  // приложение не закрывали с вечера — утром показываем новый день и новый план
  const isTyping = () =>
    !!document.activeElement?.closest?.("#app input, #app textarea, #app select");
  const freshDay = () => {
    if (
      render.day !== today() &&
      render.tab !== "settings" &&
      !$("#modal").open &&
      !isTyping()
    )
      render();
  };
  setInterval(freshDay, 60000);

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
  const ghostTotalText = (c) => {
    const n = Math.floor(c.work / c.interval) * c.sets;
    return `Всего ≈ ${Math.max(1, Math.round(ghostTotalSec(c) / 60))} мин · около ${n} ${plural(n, "команды", "команд", "команд")}`;
  };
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
    if (!canSpeak()) beep(1040, 0.12);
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
    // если телефон спал, считаем время только до конца подхода
    if (r.phase !== "ready")
      r.spentMs += Math.max(0, Math.min(now, r.endsAt) - (r.lastTs || now));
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
      return renderFor("ghost");
    }
    // следующая команда, если до конца подхода хватает времени добежать
    if (r.phase === "work" && now >= r.nextCallAt) {
      if (left > c.interval * 600) ghostCall();
      const step = c.interval * 1000;
      // после задержки не догоняем пропущенные команды, а продолжаем в обычном темпе
      r.nextCallAt = (now - r.nextCallAt > 300 ? now : r.nextCallAt) + step;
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
    if (pauseTimer()) toast("Тренировка по плану поставлена на паузу");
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
  const stopGhostTicker = () => {
    clearInterval(ghostH);
    ghostH = null;
  };
  const pauseGhost = () => {
    const r = S.ghostRun;
    if (!r?.running) return false;
    const now = Date.now();
    r.leftMs = Math.max(0, r.endsAt - now);
    r.callLeftMs = (r.nextCallAt || now) - now;
    r.running = false;
    stopGhostTicker();
    keepAwake(false);
    hush();
    return true;
  };
  function ghostPause() {
    const r = S.ghostRun;
    const now = Date.now();
    if (!pauseGhost()) {
      pauseTimer();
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
    stopGhostTicker();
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
    renderFor("ghost");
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
        : `Темп в следующий раз: команда каждые ${ruNum(c.interval)} с`,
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
      notes: `Гостинг: ${r.early ? r.set : c.sets}×${c.work} с / отдых ${c.rest} с, команда каждые ${ruNum(before)} с, ${c.points === 4 ? "4 угла" : "6 точек"}, ${nCalls(r.calls)}.`,
    });
  }

  function ghostCourtSvg(c, pt) {
    const act = ghostActive(c);
    const p = GHOST_PTS[pt];
    return `<svg class="gcourt" viewBox="0 0 200 260" aria-hidden="true">
      <rect x="2" y="2" width="196" height="256" class="gc-line"/><path d="M0 3H200" stroke="var(--red)" stroke-width="6"/>
      <line x1="2" y1="145" x2="198" y2="145" class="gc-line"/>
      <line x1="100" y1="145" x2="100" y2="258" class="gc-line"/>
      <rect x="2" y="145" width="50" height="43" class="gc-line"/>
      <rect x="148" y="145" width="50" height="43" class="gc-line"/>
      <text x="100" y="20" class="gc-wall">передняя стена</text>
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
        <div class="gstats"><div><b>${r.early ? r.set : c.sets}</b><span>${plural(r.early ? r.set : c.sets, "подход", "подхода", "подходов")}</span></div><div><b>${r.calls}</b><span>${plural(r.calls, "команда", "команды", "команд")}</span></div><div><b>${Math.max(1, Math.round(r.spentMs / 60000))}</b><span>мин</span></div></div>
        <p class="muted">Темп был: команда каждые <b>${ruNum(c.interval)} с</b>. Ты успевал вернуться на T до следующей команды?</p>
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
          <div class="muted">команд: <b id="gCalls">${r.calls}</b> · каждые ${ruNum(c.interval)} с</div>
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

  // ---------- «Сегодня»: что делать прямо сейчас ----------
  // План на день собирается один раз и хранится, чтобы не меняться при каждом открытии.
  const todayPlan = () => {
    if (S.plan?.running) return S.plan;
    if (!S.plan || S.plan.created !== today()) {
      // created === "" — тот же день, но изменились оценки или уровень: выбранный фокус сохраняем
      const sameDay = S.plan?.created === "";
      S.plan = generatePlan({
        minutes: S.plan?.minutes || 45,
        mode: S.plan?.mode || "solo",
        focus: (sameDay && S.plan.focusSel) || "auto",
      });
      save();
    }
    return S.plan;
  };

  // ---------- визуальные элементы ----------
  // Схема корта в реальных пропорциях (6,4 × 9,75 м) с траекторией удара: стена сверху.
  // Точки: откуда бьём → касания стен → куда мяч должен прийти.
  const SHOTS = {
    drive: [[58, 236], [24, 3], [17, 284]],
    cross: [[46, 232], [112, 3], [183, 272]],
    volley: [[70, 168], [30, 3], [17, 250]],
    drop: [[52, 104], [22, 3], [16, 34]],
    boast: [[34, 262], [3, 222], [150, 3], [183, 44]],
    lob: [[34, 58], [92, 3], [182, 288]],
    serve: [[30, 196], [104, 3], [180, 264]],
    return: [[30, 262], [20, 3], [16, 288]],
  };
  const courtMap = (focus) => {
    const mirror = (pts) => pts.map(([x, y]) => [200 - x, y]);
    let seen = 0;
    const shots = focus
      .slice(0, 2)
      .map((id) => {
        // без удара (передвижение, тактика…) — лучи от T к углам
        if (!SHOTS[id])
          return [[30, 40], [170, 40], [38, 262], [162, 262]]
            .map(([x, y]) => `<path class="ray" d="M100 172L${x} ${y}"/><circle class="hit" cx="${x}" cy="${y}" r="4.5"/>`)
            .join("") + `<circle class="hit" cx="100" cy="172" r="6"/>`;
        const pts = seen++ ? mirror(SHOTS[id]) : SHOTS[id];
        const [x0, y0] = pts[0],
          [x, y] = pts[pts.length - 1];
        const zx = Math.min(148, Math.max(2, x - 25)),
          zy = Math.min(253, Math.max(2, y - 25));
        return `<rect class="zone" x="${zx}" y="${zy}" width="50" height="50"/>
          <path class="shot" pathLength="1" d="M${pts.map((p) => p.join(" ")).join("L")}"/>
          <circle class="hit" cx="${x0}" cy="${y0}" r="6"/>
          <g class="land"><circle class="b" cx="${x}" cy="${y}" r="11"/><circle class="d" cx="${x - 2.8}" cy="${y + 2.6}" r="2.1"/><circle class="d" cx="${x + 2.8}" cy="${y - 2.6}" r="2.1"/></g>`;
      })
      .join("");
    return `<svg class="cmap" viewBox="-2 -4 204 312" role="img" aria-label="Схема корта: ${esc(focus.map((id) => skillName(id)).join(", "))}">
      <path class="ln" d="M1 0V304H199V0M1 172H199M100 172V304M1 222H51V172M199 222H149V172"/>
      ${shots}<path class="wall" d="M-2 0H202"/></svg>`;
  };
  // дни текущей недели: тренировался ли
  const weekDays = () => {
    const mon = monday(today());
    const done = new Set([...S.sessions, ...S.matches].map((s) => s.date));
    return ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
      .map((n, i) => {
        const d = addDays(mon, i);
        const cls = `${done.has(d) ? "on" : ""} ${d === today() ? "today" : ""}`;
        return `<div class="wd ${cls}"><i></i><span>${n}</span></div>`;
      })
      .join("");
  };
  const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>`;
  const link = (title, sub, attrs) => {
    const tag = attrs.startsWith("href") ? "a" : "button";
    return `<${tag} class="link" ${attrs}><span><b>${title}</b><span>${sub}</span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></${tag}>`;
  };
  const weekHead = (count, target) =>
    `<div class="week-head"><h2>Неделя</h2><span class="muted">${count >= target ? `Цель выполнена: ${count} из ${target}` : `${count} из ${target} ${plural(target, "тренировки", "тренировок", "тренировок")}`}</span></div>`;

  V.today = () => {
    const wk = weeklyLoads(1)[0];
    const streak = weekStreak();
    const rated = D.SKILLS.filter((s) => curRating(s.id)).length;
    const p = todayPlan();
    const goal = S.goals
      .filter((g) => !g.done)
      .sort((a, b) => (a.deadline || "9").localeCompare(b.deadline || "9"))[0];
    const tip = D.TIPS[daysBetween("2024-01-01", today()) % D.TIPS.length];
    const target = S.profile.weeklyTarget;
    const doneToday = S.sessions.some((x) => x.date === today());
    const date = new Date().toLocaleDateString("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    return `
      <div class="today-grid">
        <section class="floor">
          <div class="floor-text">
            <p class="floor-date">${S.profile.name ? esc(S.profile.name) + ", " + date : date[0].toUpperCase() + date.slice(1)}</p>
            <h1><b>${p.minutes}</b>${plural(p.minutes, "минута", "минуты", "минут")} ${p.mode === "solo" ? "соло" : "в паре"}</h1>
            <p class="floor-focus">${p.focus.map((id) => `<span>${esc(skillName(id))}</span>`).join("")}</p>
            ${p.note ? `<p class="floor-note">${esc(p.note)}</p>` : doneToday && !p.running ? `<p class="floor-note">Сегодня тренировка уже была</p>` : ""}
          </div>
          ${courtMap(p.focus)}
          ${
            p.running
              ? `<a class="btn big-cta" href="#plan">Вернуться к тренировке</a>`
              : `<button class="btn big-cta" id="pStart">${PLAY} Начать тренировку</button>`
          }
        </section>
        <div>
          ${weekHead(wk.count, target)}
          <div class="week">${weekDays()}</div>
          ${streak > 1 ? `<p class="muted small mt">${streak} ${plural(streak, "неделя", "недели", "недель")} подряд с тренировками</p>` : ""}
          <section class="plan-list">
            <h2>План</h2>
            <div class="strip" aria-hidden="true">${p.blocks.map((b) => `<i class="k-${b.kind}" style="flex-grow:${b.min}"></i>`).join("")}</div>
            <ol>${p.blocks.map((b) => `<li><b>${b.min}′</b><span>${esc(b.title)}</span></li>`).join("")}</ol>
            ${p.running ? "" : `<div class="plan-alt"><button class="btn ghost sm" id="pRegen">Другой вариант</button><a class="btn ghost sm" href="#plan">Настроить</a></div>`}
          </section>
        </div>
      </div>
      <div class="links">
        ${rated < 4 ? link("Оцени навыки", "План подстроится под слабые места", 'href="#progress"') : ""}
        ${link("Гостинг с голосом", "Передвижение, 5–10 минут", 'href="#ghost"')}
        ${link("Записать тренировку", "Если занимался без таймера", 'id="dashLog"')}
      </div>
      ${goal ? `<h2 class="sec">Цель</h2><div class="card">${goalRow(goal)}</div>` : ""}
      <p class="tip small" style="margin-top:32px"><b>Совет дня.</b> ${esc(tip)}</p>`;
  };
  V.ghost = () => {
    if (S.ghostRun) return ghostRunView();
    const c = ghostCfg();
    const log = (S.ghostLog || []).slice(-6).reverse();
    const vName = { hard: "не успевал", ok: "в самый раз", easy: "легко" };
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
        <div class="spread gfoot mt"><span class="muted small" id="gTotal">${ghostTotalText(c)}</span>
          <div class="row"><button class="btn" id="gTest">Тест голоса</button><button class="btn green" id="gGo">▶ Начать</button></div></div>
      </div>
      <div class="grid g2 mt">
        <div class="card"><h3>Схема точек</h3>${ghostCourtSvg(c, null)}<p class="muted small">1–2 — передние углы, 3–4 — боковые у линии подачи (воллеи), 5–6 — задние углы. Лево и право — когда смотришь на переднюю стену.</p></div>
        <div class="card"><h3>Как прогрессировать</h3>
          <ul class="small"><li>Положи телефон у передней стены экраном к себе.</li><li>Качество важнее скорости: сплит-степ на T перед каждой командой, выпад правильной ногой, полный замах-имитация.</li>
          <li>После тренировки отметь, успевал ли. «Не успевал» — команды станут реже, «Легко» — чаще. Так темп остаётся трудным, но посильным.</li>
          <li>Отдых, равный работе, легче выдержать с хорошей техникой. Короткий отдых похож на длинный розыгрыш — добавляй его позже.</li>
          <li>1–2 раза в неделю достаточно, не в день перед матчем.</li></ul>
          <h3 class="mt">Последние</h3>${
            log.length
              ? log
                  .map(
                    (g) =>
                      `<div class="list-item small"><b>${fmt(g.date)}</b> · ${g.sets}×${g.work}/${g.rest} с · каждые ${ruNum(g.interval)} с · ${nCalls(g.calls)} · <span class="muted">${vName[g.verdict]}</span></div>`,
                  )
                  .join("")
              : `<div class="empty small">Пока нет записей</div>`
          }</div>
      </div>`;
  };

  V.plan = () => {
    if (S.plan && S.plan.running) return timerView();
    const p = todayPlan();
    return `
      <div class="page-head"><div><h1>Тренировка</h1><p class="muted">План под твои слабые навыки</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Длительность, мин<input id="pMin" type="number" min="20" max="120" step="5" value="${p?.minutes || 45}"></label>
        <label>Формат<select id="pMode"><option value="solo">Соло</option><option value="pair" ${p?.mode === "pair" ? "selected" : ""}>С партнёром</option></select></label>
        <label>Фокус<select id="pFocus"><option value="auto">Слабые навыки</option>${D.SKILLS.filter(
          (s) => s.trainable !== false,
        )
          .map(
            (s) =>
              `<option value="${s.id}" ${p?.focusSel === s.id ? "selected" : ""}>${esc(s.name)}</option>`,
          )
          .join("")}</select></label>
        <label>&nbsp;<button class="btn primary" id="pGen" style="width:100%">Сгенерировать</button></label>
      </div></div>
      <div class="card mt"><div class="spread planhead"><div><h2>План на ${p.minutes} мин · ${p.mode === "solo" ? "соло" : "в паре"}</h2><p class="muted small">Фокус: ${esc(p.focus.map(skillName).join(", "))} · Подсказка-внимание: «${esc(p.cue)}»</p>${p.note ? `<p class="small" style="color:var(--accent)">${esc(p.note)}</p>` : ""}</div>
        <div class="row"><button class="btn" id="pRegen">Другой вариант</button><button class="btn green" id="pStart">▶ Начать</button></div></div>
        <div class="mt">${p.blocks.map(blockRow).join("")}</div></div>`;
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
    return `<div class="court k-${b.kind}">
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
      ${b.desc ? `<details class="court-how" data-i="${t.i}"><summary>Как выполнять</summary><div>${esc(b.desc)}</div></details>` : ""}
      <div class="court-next">${next ? `Далее: <b>${esc(next.title)}</b> · ${next.min}′` : "Последний блок"}</div>
      <div class="court-ctrl">
        <button class="btn big" id="tStop">■ Стоп</button>
        <button class="btn big primary" id="tPause">${t.running ? "❚❚ Пауза" : "▶ Старт"}</button>
        <button class="btn big" id="tNext">${next ? "Далее ⏭" : "Готово ✓"}</button>
      </div></div>`;
  }
  function finishSession(early) {
    const p = S.plan;
    const t = S.timer;
    pauseTimer();
    clearInterval(tickH);
    const done = early ? p.blocks.slice(0, t.i + 1) : p.blocks;
    // минуты — по фактически прошедшему времени, пропущенные блоки не засчитываются
    const spent = (t.spent || 0) + blockSpent();
    const min = Math.max(1, Math.round(spent / 60));
    if (!early) say("Тренировка завершена. Отличная работа!");
    save();
    renderFor("plan");
    // закрываем тренировку; если данные за это время заменили (импорт, сброс) — не трогаем
    const close = () => {
      if (S.plan?.id === p.id) S.plan.running = false;
      S.timer = null;
      save();
    };
    const form = [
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
          // ноль на счётчике — это «не считал», а не результат
          .filter((x) => x.drill && x.v > 0),
      },
      close,
      () => {
        close();
        toast("Тренировка не записана");
        ["plan", "today"].includes(render.tab) ? render() : updateLivebar();
      },
    ];
    whenDialogFree(() => {
      if (S.timer && S.plan?.id === p.id) openSessionForm(...form);
    });
  }
  // ---------- запись тренировки: только то, что реально нужно ----------
  const LOG_TYPES = {
    solo: "Соло",
    pair: "С партнёром",
    coach: "С тренером",
    match: "Игра",
    fitness: "Физподготовка",
  };
  // after — что сделать после сохранения, onDrop — если тренировку решили не записывать
  function openSessionForm(pre = {}, after, onDrop) {
    const s = Object.assign(
      { date: today(), type: "solo", min: 45, skills: [], notes: "" },
      pre,
    );
    const types = { ...LOG_TYPES };
    if (!types[s.type]) types[s.type] = D.SESSION_TYPES[s.type] || s.type; // старые записи
    modal(
      `<h2>${pre.id ? "Изменить" : "Записать"} тренировку</h2>
      <div class="grid g3 tight"><label>Дата<input name="date" type="date" max="${today()}" value="${s.date}"></label>
      <label>Минут<input name="min" type="number" min="1" max="600" value="${s.min}"></label>
      <label>Формат<select name="type">${Object.entries(types)
        .map(
          ([k, v]) =>
            `<option value="${k}" ${s.type === k ? "selected" : ""}>${esc(v)}</option>`,
        )
        .join("")}</select></label></div>
      <label>Над чем работал</label><div class="chips-select" id="skChips">${D.SKILLS.map((k) => `<button type="button" class="chip ${s.skills.includes(k.id) ? "on" : ""}" aria-pressed="${s.skills.includes(k.id)}" data-id="${k.id}">${esc(k.name)}</button>`).join("")}</div>
      ${s.scores?.length ? `<p class="small mt">Результаты: ${s.scores.map((x) => `${esc(drillById(x.drill)?.name)} — <b>${x.v}</b>`).join("; ")}</p>` : ""}
      <label class="mt">Заметка<textarea name="notes" placeholder="Что получилось, что исправить в следующий раз">${esc(s.notes)}</textarea></label>
      <div class="row dlg-foot"><button class="btn primary" id="sSave">Сохранить</button><button class="btn" data-close>${onDrop ? "Вернуться" : "Отмена"}</button>${onDrop ? `<button class="btn ghost danger" id="sDrop">Не записывать</button>` : ""}</div>`,
      (dlg) => {
        $$("#skChips .chip", dlg).forEach(
          (c) =>
            (c.onclick = () =>
              c.setAttribute("aria-pressed", c.classList.toggle("on"))),
        );
        const drop = $("#sDrop", dlg);
        if (drop)
          drop.onclick = () => {
            if (!confirm("Завершить без записи? Время и счёт пропадут.")) return;
            dlg.close();
            onDrop();
          };
        $("#sSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("date")) return toast("Укажи дату");
          if (f("date") > today()) return toast("Эта дата ещё не наступила");
          const min = Math.round(+f("min"));
          if (!(min > 0))
            return toast("Укажи, сколько минут длилась тренировка");
          if (min > 600) return toast("Проверь минуты: получилось больше 10 часов");
          const rec = {
            ...s,
            id: s.id || uid(),
            date: f("date"),
            type: f("type"),
            min,
            notes: f("notes"),
            skills: $$("#skChips .chip.on", dlg).map((c) => c.dataset.id),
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
          if (location.hash !== "#progress") location.hash = "#progress";
          else render();
        };
      },
    );
  }

  // ---------- «Прогресс»: всё о росте на одной странице ----------
  const sessionRow = (s) =>
    `<div class="list-item"><div class="spread"><div><b>${fmt(s.date)}</b> · ${esc(LOG_TYPES[s.type] || D.SESSION_TYPES[s.type] || "")} · ${s.min} мин</div>
      <div class="row"><button class="btn sm ghost" data-edit-s="${s.id}" aria-label="Изменить">✎</button><button class="btn sm ghost danger" data-del-s="${s.id}" aria-label="Удалить">✕</button></div></div>
      ${s.skills?.length ? `<div>${s.skills.map((k) => `<span class="chip">${esc(skillName(k))}</span>`).join("")}</div>` : ""}
      ${s.notes ? `<div class="small muted">${esc(s.notes)}</div>` : ""}</div>`;

  const recordsHtml = () => {
    const rows = D.DRILLS.filter((d) => (S.scores[d.id] || []).length).map(
      (d) => {
        const h = S.scores[d.id];
        const last = h[h.length - 1].v,
          prev = h.length > 1 ? h[h.length - 2].v : null,
          bench = benchFor(d);
        const trend =
          prev == null ? "" : last > prev ? "↑" : last < prev ? "↓" : "→";
        return `<div class="list-item rec"><div><b>${esc(d.name)}</b><div class="small muted">${esc(d.metric?.label || "")}</div></div>
          <div class="rec-v"><b>${last}</b> <span class="muted">${trend}</span><div class="small muted">рекорд ${bestScore(d.id)}${bench != null ? ` · норма ${bench}` : ""}</div>
          ${masteryReached(d) ? `<div class="small" style="color:var(--accent2)">пора усложнять</div>` : ""}</div></div>`;
      },
    );
    return rows.length
      ? rows.join("")
      : `<div class="empty small">Результаты появятся, когда запишешь счёт в упражнении — на корте (кнопка +1) или в разделе «Упражнения».</div>`;
  };

  const ratedCount = () => D.SKILLS.filter((s) => curRating(s.id)).length;
  const ratedText = () =>
    ratedCount()
      ? `Оценено ${ratedCount()} из ${D.SKILLS.length} — изменить`
      : "Оценить навыки";
  V.progress = () => {
    const wk = weeklyLoads(1)[0];
    const streak = weekStreak();
    const items = D.SKILLS.map((s) => ({ ...s, v: curRating(s.id) }));
    const rated = ratedCount();
    const list = [...S.sessions].reverse();
    const shown = V.progress.all ? list : list.slice(0, 8);
    return `<div class="page-head"><div><h1>Прогресс</h1></div><button class="btn primary" id="addSession">+ Записать тренировку</button></div>
      <div class="card stats">
        <div class="stats-list">
          <div><b>${wk.min}</b><span>${plural(wk.min, "минута", "минуты", "минут")} на этой неделе</span></div>
          <div><b>${streak}</b><span>${plural(streak, "неделя", "недели", "недель")} подряд</span></div>
          <div><b>${S.sessions.length}</b><span>${plural(S.sessions.length, "тренировка", "тренировки", "тренировок")} всего</span></div>
        </div>
        <div>${weekHead(wk.count, S.profile.weeklyTarget)}<div class="week">${weekDays()}</div></div>
      </div>

      <h2 class="sec">Навыки</h2>
      <div class="grid g2">
        <div class="card" id="skRadar" style="display:grid;place-items:center">${radar(items)}</div>
        <details class="card rubric-card" ${rated < 4 ? "open" : ""}><summary id="ratedSum">${ratedText()}</summary>
          <p class="small muted">Выбери уровень, который показываешь стабильно. Переоценивай раз в 4–6 недель.</p>
          <table class="rubric">${D.SKILLS.map(
            (s) => `<tr><td>${esc(s.name)}</td><td>
            <div>${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="lvl ${curRating(s.id) === n ? "on" : ""}" aria-label="${esc(s.name)}: ${n} из 5" aria-pressed="${curRating(s.id) === n}" data-rate="${s.id}" data-v="${n}">${n}</button>`).join("")}</div>
            <div class="small muted mt lvl-desc" id="lvlDesc-${s.id}">${curRating(s.id) ? `${curRating(s.id)}: ${esc(s.levels[curRating(s.id) - 1])}` : ""}</div></td></tr>`,
          ).join("")}</table></details>
      </div>

      <h2 class="sec">Результаты в упражнениях</h2>
      <div class="card">${recordsHtml()}</div>

      <div class="spread sec"><h2>Цели</h2><button class="btn sm" id="addGoal">+ Цель</button></div>
      <div class="card">${S.goals.length ? S.goals.map(goalRow).join("") : `<div class="empty small">Например: «${esc(pick(D.GOAL_EXAMPLES))}»</div>`}</div>

      <h2 class="sec">История</h2>
      <div class="card">${list.length ? shown.map(sessionRow).join("") + (list.length > shown.length ? `<button class="btn ghost mt" id="showAll">Показать все (${list.length})</button>` : "") : `<div class="empty small">Пока пусто. После тренировки с таймером запись появится здесь.</div>`}</div>`;
  };
  V.drills = () => {
    const f =
      V.drills.f || (V.drills.f = { skill: "", mode: "", type: "", q: "" });
    return `<div class="page-head"><div><h1>Упражнения</h1><p class="muted">${D.DRILLS.length} упражнений с нормами. Дважды выполнил норму — усложняй.</p></div></div>
      <div class="card"><div class="grid g4">
        <label>Поиск<input id="fQ" value="${esc(f.q)}" placeholder="драйв, боаст"></label>
        <label>Навык<select id="fSkill"><option value="">все</option>${D.SKILLS.map((s) => `<option value="${s.id}" ${f.skill === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label>Формат<select id="fMode"><option value="">все</option><option value="solo" ${f.mode === "solo" ? "selected" : ""}>соло</option><option value="pair" ${f.mode === "pair" ? "selected" : ""}>в паре</option></select></label>
        <label>Тип<select id="fType"><option value="">все</option>${["power", "control", "touch", "move", "game", "pressure"].map((t) => `<option value="${t}" ${f.type === t ? "selected" : ""}>${typeName(t)}</option>`).join("")}</select></label>
      </div></div>
      <div class="grid g2 mt" id="drillList">${drillListHtml()}</div>`;
  };
  // «лета» находит «лёта», лишние пробелы не мешают, порядок слов не важен
  const plain = (s) =>
    String(s ?? "")
      .toLowerCase()
      .replace(/ё/g, "е");
  const drillListHtml = () => {
    const f = V.drills.f;
    const words = plain(f.q).split(/\s+/).filter(Boolean);
    const list = D.DRILLS.filter(
      (d) =>
        (!f.skill || d.skills.includes(f.skill)) &&
        (!f.mode || d.mode === f.mode || d.mode === "both") &&
        (!f.type || d.type === f.type) &&
        words.every((x) =>
          plain(`${d.name} ${d.en ?? ""} ${d.desc}`).includes(x),
        ),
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
              { w: 340, h: 80, ref: bench },
            )
          : ""
      }
      <div class="spread mt"><span class="small muted">${best != null ? `Рекорд: <b style="color:var(--text)">${best}</b> · записей ${hist.length}` : "Нет результатов"}</span>
      ${d.metric ? `<span class="row score-in"><input type="number" placeholder="рез." id="sc-${d.id}"><button class="btn sm" data-score="${d.id}">Записать</button></span>` : ""}</div></div>`;
  };

  // ---------- goals ----------
  const goalRow = (g) => {
    const pct = g.target
      ? Math.min(100, Math.round(((+g.current || 0) / g.target) * 100))
      : g.done
        ? 100
        : 0;
    const daysLeft = g.deadline ? daysBetween(today(), g.deadline) : null;
    const when =
      g.done || daysLeft == null
        ? ""
        : daysLeft === 0
          ? "последний день — сегодня"
          : daysLeft > 0
            ? `ещё ${daysLeft} ${plural(daysLeft, "день", "дня", "дней")}`
            : "срок прошёл";
    return `<div class="list-item goal ${g.done ? "done" : ""}"><div class="spread"><div><b>${esc(g.title)}</b>${when ? ` <span class="small muted">· ${when}</span>` : ""}</div>
      <div class="row">${g.target && !g.done ? `<button class="btn sm" data-gplus="${g.id}">+1</button>` : ""}<button class="btn sm ${g.done ? "green" : ""}" data-gdone="${g.id}">${g.done ? "✓" : "Готово"}</button><button class="btn sm ghost danger" data-gdel="${g.id}" aria-label="Удалить">✕</button></div></div>
      ${g.target ? `<div class="bar mt"><i style="width:${pct}%"></i></div><div class="small muted">${g.current || 0} из ${g.target} ${esc(g.unit || "")}</div>` : ""}</div>`;
  };

  function openGoalForm() {
    modal(
      `<h2>Новая цель</h2><label>Что хочешь сделать<input name="title" placeholder="${esc(pick(D.GOAL_EXAMPLES))}"></label>
      <div class="grid g3 tight"><label>Сколько раз<input type="number" name="target" min="1" placeholder="12"></label><label>Чего<input name="unit" placeholder="тренировок"></label>
      <label>До какого числа<input type="date" name="deadline" value="${addDays(today(), 42)}"></label></div>
      <p class="small muted">Лучше всего работают цели на действия, которые ты контролируешь: «3 тренировки в неделю», а не «выиграть турнир».</p>
      <div class="row dlg-foot"><button class="btn primary" id="gSave">Сохранить</button><button class="btn" data-close>Отмена</button></div>`,
      (dlg) => {
        $("#gSave", dlg).onclick = () => {
          const f = (n) => $(`[name=${n}]`, dlg).value;
          if (!f("title").trim()) return toast("Сформулируй цель");
          S.goals.push({
            id: uid(),
            title: f("title").trim(),
            kind: "process",
            target: +f("target") > 0 ? +f("target") : null,
            unit: f("unit"),
            current: 0,
            deadline: f("deadline"),
            done: false,
          });
          save();
          dlg.close();
          render();
        };
      },
    );
  }

  // ---------- принципы: что делать, на чём основано, источники ----------
  const srcLinks = (keys) =>
    keys
      .map((k) => D.SRC[k])
      .map(
        ([t, u]) =>
          `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`,
      )
      .join("; ");
  const guideHtml = () => `
    <div class="card guide-top"><h3>Главное</h3><ol>${D.GUIDE_TOP.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>
    ${D.GUIDE.map(
      (
        s,
      ) => `<details class="guide"><summary>${esc(s.title)}</summary><p class="lead">${esc(s.lead)}</p>
      ${s.html || ""}
      ${s.do ? `<ul class="do">${s.do.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}
      ${s.myths ? s.myths.map(([m, a, k]) => `<div class="myth"><b>«${esc(m)}»</b><p>${esc(a)}</p><p class="src">${srcLinks(k)}</p></div>`).join("") : ""}
      ${
        s.why
          ? `<details class="more"><summary>На чём это основано</summary>${s.why.map(([l, x, k]) => `<div class="why"><span class="ev ev-${l}">${D.EVIDENCE[l]}</span><p>${esc(x)}</p>${k.length ? `<p class="src">${srcLinks(k)}</p>` : ""}</div>`).join("")}</details>`
          : ""
      }</details>`,
    ).join("")}
    <p class="small muted guide-note">Исследований на любителях сквоша очень мало. Многое здесь перенесено из тенниса, бега и других видов спорта, поэтому у каждого вывода указана надёжность. Это не медицинская консультация. Проверено в декабре 2026 года.</p>
    <details><summary>Все источники (${Object.keys(D.SRC).length})</summary><ul class="small">${Object.keys(D.SRC).map((k) => `<li>${srcLinks([k])}</li>`).join("")}</ul></details>`;

  // ---------- «Настройки»: профиль, приложение, данные, принципы ----------
  V.settings = () => `<div class="page-head"><h1>Настройки</h1></div>
    <div class="grid g2"><div class="card"><h3>Профиль</h3><label>Имя<input id="prName" value="${esc(S.profile.name)}"></label>
      <div class="grid g2 tight"><label>Уровень игры<select id="prLevel"><option value="1">Новичок</option><option value="2" ${S.profile.level === 2 ? "selected" : ""}>Средний</option><option value="3" ${S.profile.level === 3 ? "selected" : ""}>Продвинутый</option></select></label>
      <label>Тренировок в неделю<input id="prWeek" type="number" min="1" max="14" value="${S.profile.weeklyTarget}"></label></div>
      <button class="btn primary" id="prSave">Сохранить</button></div>
    <div class="card"><h3>Приложение на телефоне</h3>${
      standalone()
        ? `<p>Уже установлено.</p>`
        : `<button class="btn primary install ${installEvt ? "show" : ""}" id="installBtn">Установить приложение</button>
      <p class="small"><b>iPhone (Safari):</b> «Поделиться» → «На экран „Домой“».<br><b>Android (Chrome):</b> меню ⋮ → «Установить приложение».</p>`
    }<p class="muted small">Работает на корте без интернета, экран не гаснет во время тренировки.</p></div></div>
    <div class="card mt"><h3>Данные</h3><p class="muted small">Хранятся только в этом браузере. Сохрани копию, чтобы не потерять или перенести на другое устройство.</p>
      <div class="row"><button class="btn" id="exp">Сохранить копию</button><label class="btn" style="margin:0">Загрузить копию<input type="file" id="imp" accept=".json,application/json" hidden></label><button class="btn ghost danger" id="reset">Удалить всё</button></div></div>
    <h2 class="sec" id="guide">Принципы тренировок</h2>
    ${guideHtml()}`;
  // ---------- router & events ----------
  // 3 экрана + настройки; старые адреса ведут на новые места
  const GROUPS = {
    today: [["today", "Сегодня"]],
    train: [
      ["plan", "План"],
      ["ghost", "Гостинг"],
      ["drills", "Упражнения"],
    ],
    progress: [["progress", "Прогресс"]],
    settings: [["settings", "Настройки"]],
  };
  const ALIAS = {
    dashboard: "today",
    log: "progress",
    skills: "progress",
    goals: "progress",
    matches: "progress",
    guide: "settings",
    data: "settings",
  };
  const groupOf = (tab) =>
    Object.keys(GROUPS).find((g) => GROUPS[g].some(([t]) => t === tab));
  const lastInGroup = {};

  // ушли с экрана корта (например, жестом «назад») — тренировка не должна идти невидимо
  const liveHtml = (tab) =>
    S.plan?.running && tab !== "plan"
      ? `<a class="livebar" href="#plan"><span><b>${S.timer?.running ? "Идёт тренировка" : "Тренировка на паузе"}</b> · ${esc(S.timer ? curBlock()?.title || "" : "")}</span><span>Вернуться →</span></a>`
      : S.ghostRun && tab !== "ghost"
        ? `<a class="livebar" href="#ghost"><span><b>${S.ghostRun.running ? "Идёт гостинг" : S.ghostRun.phase === "done" ? "Гостинг завершён" : "Гостинг на паузе"}</b></span><span>Вернуться →</span></a>`
        : "";
  const updateLivebar = () => {
    $(".livebar")?.remove();
    $("#app").insertAdjacentHTML("afterbegin", liveHtml(render.tab));
  };
  // таймер идёт и на других экранах: там меняем только плашку, чтобы не стереть то, что сейчас вводят
  const renderFor = (tab) => (render.tab === tab ? render() : updateLivebar());

  function render() {
    let tab = (location.hash || "#today").slice(1).split("?")[0];
    if (ALIAS[tab]) {
      tab = ALIAS[tab];
      history.replaceState(null, "", "#" + tab);
    }
    if (!V[tab]) tab = "today";
    const g = groupOf(tab);
    lastInGroup[g] = tab;
    const items = GROUPS[g];
    const sub =
      items.length > 1
        ? `<div class="subnav">${items.map(([t, l]) => `<a href="#${t}" class="${t === tab ? "on" : ""}">${l}</a>`).join("")}</div>`
        : "";
    // пауза и голос перерисовывают экран корта — раскрытое описание не закрываем
    const how = $(".court-how[open]")?.dataset.i;
    $("#app").dataset.tab = tab;
    $("#app").innerHTML = liveHtml(tab) + sub + V[tab]();
    const howNow = how != null && $(`.court-how[data-i="${how}"]`);
    if (howNow) howNow.open = true;
    render.day = today();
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
    const planForm = () => {
      const raw = +($("#pMin")?.value || S.plan?.minutes || 45);
      const minutes = Math.min(120, Math.max(20, Math.round(raw) || 45));
      if (minutes !== raw)
        toast(`Длительность: от 20 до 120 минут — взял ${minutes}`);
      return {
        minutes,
        mode: $("#pMode")?.value || S.plan.mode,
        focus: $("#pFocus")?.value || S.plan?.focusSel || "auto",
      };
    };
    on("#pGen, #pRegen", "click", () => {
      S.plan = generatePlan(planForm());
      save();
      render();
    });
    on("#pStart", "click", () => {
      // параметры поменяли, но не нажали «Сгенерировать» — начинаем то, что выбрано
      const f = planForm();
      if (
        f.minutes !== S.plan.minutes ||
        f.mode !== S.plan.mode ||
        f.focus !== (S.plan.focusSel || "auto")
      )
        S.plan = generatePlan(f);
      pauseGhost();
      S.plan.running = true;
      S.timer = { i: 0, scores: {}, running: true };
      beep(); // первый звук по жесту пользователя «разблокирует» аудио на iOS
      startBlock(0, true);
      if (location.hash !== "#plan") location.hash = "#plan";
      else render();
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
        el.textContent = ghostTotalText(c);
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
      else hush();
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
      // слабые места изменились — автоматический план на сегодня соберётся заново
      if (S.plan && !S.plan.running && S.plan.focusSel === "auto")
        S.plan.created = "";
      save();
      // обновляем на месте, без перерисовки страницы — ничего не скачет
      $$(`[data-rate="${id}"]`).forEach((el) =>
        el.setAttribute(
          "aria-pressed",
          el.classList.toggle("on", +el.dataset.v === v),
        ),
      );
      $("#ratedSum").textContent = ratedText();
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
      const d = drillById(id);
      const v = parseFloat($("#sc-" + id).value);
      if (!Number.isFinite(v)) return toast("Введи результат числом");
      if (v < 0 && !d.metric.signed)
        return toast("Результат не может быть меньше нуля");
      (S.scores[id] = S.scores[id] || []).push({ date: today(), v });
      save();
      toast(
        masteryReached(d)
          ? "Норма выполнена 2 раза подряд — пора усложнять!"
          : "Результат записан",
      );
      render();
    }
    bindScores();
    on("#showAll", "click", () => {
      V.progress.all = true;
      render();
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
      S.profile.name = $("#prName").value.trim();
      S.profile.level = +$("#prLevel").value;
      S.profile.weeklyTarget = Math.min(
        14,
        Math.max(1, +$("#prWeek").value || 3),
      );
      // уровень влияет на подбор упражнений — план на сегодня пересоберётся
      if (S.plan && !S.plan.running) S.plan.created = "";
      save();
      toast("Профиль сохранён");
    });
    on("#exp", "click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(S, null, 2)], { type: "application/json" }),
      );
      a.download = `squash-progress-${today()}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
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
        stopEverything(); // копию могли снять посреди тренировки
        save();
        toast("Импортировано");
        render();
      })
        .catch(() => alert("Не удалось прочитать файл"));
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
        stopEverything();
        save();
        render();
      }
    });
  }
  function stopEverything() {
    clearInterval(tickH);
    stopGhostTicker();
    hush();
    keepAwake(false);
    S.timer = null;
    S.ghostRun = null;
    if (S.plan) S.plan.running = false;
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
      if (!last) {
        S.timer.spent = (S.timer.spent || 0) + curBlock().min * 60;
        S.timer.i++;
      }
      S.timer.running = false;
      S.timer.leftMs = last ? 0 : S.plan.blocks[S.timer.i].min * 60000;
    }
    if (S.timer.running) {
      startTicker();
      keepAwake(true);
    }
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

  // сайт открыт в двух вкладках: подхватываем чужие изменения, чтобы не затереть их своими
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    try {
      S = normalize(JSON.parse(e.newValue || "{}"));
    } catch {
      return;
    }
    if (!S.timer?.running) clearInterval(tickH);
    if (!S.ghostRun?.running) stopGhostTicker();
    if (!$("#modal").open && !isTyping() && render.tab !== "settings") render();
  });
  window.addEventListener("hashchange", () => {
    if ($("#modal").open) $("#modal").close();
    render();
  });
  render();
})();
