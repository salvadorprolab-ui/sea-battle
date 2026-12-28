import { buildShipSVG } from "./ships.js";
import { x, y, line, fits } from "./rules.js";
const letters = "АБВГДЕЖЗИК";
export function draw(grid, marks, ships, { edit, fire, sink } = {}) {
  grid.classList.toggle("edit", !!edit);
  grid.replaceChildren();
  const cells = marks.map((mark, n) => {
    const c = document.createElement(
      grid.id === "enemyGrid" ? "button" : "div",
    );
    c.className = "cell " + mark;
    c.setAttribute(
      "aria-label",
      letters[x(n)] +
        (y(n) + 1) +
        " " +
        ({ hit: "ранен", miss: "мимо", sunk: "потоплен", water: "вода" }[
          mark
        ] || ""),
    );
    if (c.tagName === "BUTTON") {
      c.disabled = !fire || !!mark;
      if (!c.disabled) c.onclick = () => fire(n);
    }
    for (const num of [false, true]) {
      if (num ? x(n) : y(n)) continue;
      const label = document.createElement("span");
      label.textContent = num ? y(n) + 1 : letters[x(n)];
      if (num) label.className = "num";
      c.append(label);
    }
    grid.append(c);
    return c;
  });
  ships.forEach((s, i) => {
    const el = document.createElement("div"),
      n = s[0],
      horizontal = s.length === 1 || s[1] - n === 1;
    el.className = "ship";
    if (marks[n] === "sunk") el.classList.add("wreck");
    if (s.includes(sink)) el.classList.add("sinking");
    Object.assign(el.style, {
      left: x(n) * 10 + "%",
      top: y(n) * 10 + "%",
      width: (horizontal ? s.length : 1) * 10 + "%",
      height: (horizontal ? 1 : s.length) * 10 + "%",
    });
    const svg = new DOMParser().parseFromString(
      buildShipSVG(s.length, horizontal).trim(),
      "image/svg+xml",
    ).documentElement;
    el.append(svg);
    grid.append(el);
    if (!edit) return;
    el.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const r = grid.getBoundingClientRect(),
        unit = r.width / 10;
      const pos = (ev) => [
        Math.floor((ev.clientX - r.left) / unit),
        Math.floor((ev.clientY - r.top) / unit),
      ];
      const [col, row] = pos(e);
      const step = horizontal ? 1 : 10,
        offset = s.indexOf(row * 10 + col);
      if (offset < 0) return;
      let moved = false;
      function clear() {
        el.classList.remove("dragging");
        for (const c of cells) c.classList.remove("bad", "good");
      }
      function candidate(ev) {
        const [a, b] = pos(ev);
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 5)
          moved = true;
        if (a < 0 || a > 9 || b < 0 || b > 9) return [];
        const d = moved ? step : 11 - step;
        const start = (moved ? b * 10 + a : s[offset]) - offset * d;
        return line(start, s.length, d);
      }
      el.onpointermove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        clear();
        const next = candidate(ev);
        if (!moved) return;
        el.classList.add("dragging");
        const ok = fits(ships, i, next);
        for (const k of next) cells[k]?.classList.add(ok ? "good" : "bad");
      };
      el.onlostpointercapture = () => {
        clear();
        el.onpointermove = el.onpointerup = null;
      };
      el.onpointerup = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        clear();
        const next = candidate(ev);
        if (next.length) edit(i, fits(ships, i, next) ? next : null);
      };
    };
  });
}

export function impact(grid, n, mark) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const hot = mark !== "miss",
    heavy = mark === "sunk";
  function burst(color, size, dx, dy, duration, delay = 0, scale = 0.1) {
    const dot = document.createElement("i");
    dot.className = "fx";
    Object.assign(dot.style, {
      background: color,
      width: size + "%",
      height: size + "%",
      left: x(n) * 10 + 5 - size / 2 + "%",
      top: y(n) * 10 + 5 - size / 2 + "%",
      boxShadow: "0 0 8px " + color,
    });
    grid.append(dot);
    const a = dot.animate(
      [
        { opacity: 0, transform: "scale(.3)" },
        { opacity: 1, offset: 0.16 },
        {
          opacity: 0,
          transform:
            "translate(" + dx + "cqw," + dy + "cqw) scale(" + scale + ")",
        },
      ],
      { duration, delay, easing: "ease-out", fill: "both" },
    );
    a.onfinish = () => dot.remove();
  }
  burst(hot ? "#ffae29" : "#92eaff", 8, 0, 0, 450, 0, heavy ? 4 : 2);
  for (let i = 0; i < (heavy ? 36 : 18); i++) {
    const angle = Math.random() * Math.PI * 2,
      radius = 4 + Math.random() * (heavy ? 19 : 10);
    burst(
      hot ? (i % 2 ? "#ff651c" : "#ffe9ad") : "#c8f8ff",
      0.5 + Math.random() * 2,
      Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      450 + Math.random() * 450,
    );
  }
  if (hot)
    for (let i = 0; i < 8; i++)
      burst(
        "#39434cc9",
        4,
        Math.random() * 9,
        -8 - Math.random() * 12,
        1100,
        i * 65,
        3,
      );
  if (heavy)
    for (let i = 0; i < 12; i++)
      burst("#a5f4ff", 1, Math.random() * 10 - 5, -6, 650, 500 + i * 60, 1.8);
}
