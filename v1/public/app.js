import { sizes, validShip, validFleet, shuffle } from "./rules.js";
import { draw, impact } from "./board.js";
import { unlock, sound, radioControls, resetRadio, incoming } from "./audio.js";

const $ = (id) => document.getElementById(id);
let tg,
  ws,
  session,
  state,
  fleet,
  seq,
  pending,
  retry,
  deadline,
  attempt = 0,
  toast;
function telegram() {
  tg = window.Telegram?.WebApp;
  tg?.ready();
  tg?.expand();
  tg?.disableVerticalSwipes?.();
}
if (window.Telegram) telegram();
else if (location.hash.includes("tgWebApp")) {
  const sdk = document.createElement("script");
  sdk.src = "https://telegram.org/js/telegram-web-app.js";
  sdk.onload = telegram;
  document.head.append(sdk);
}
function vibrate(style = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred(style);
  } catch {}
}
document.addEventListener("click", unlock, true);
function hideNotice() {
  const el = $("notice");
  if (el.hidePopover) el.hidePopover();
  else el.hidden = true;
}
if (!$("notice").showPopover) hideNotice();
function notify(text, radio = false) {
  clearTimeout(toast);
  const el = $("notice");
  el.textContent = text;
  el.onclick = () => {
    hideNotice();
    if (radio && !$("btnChat").hidden) $("btnChat").click();
  };
  if (el.showPopover) el.showPopover();
  else el.hidden = false;
  toast = setTimeout(hideNotice, 3500);
}
function screen(id) {
  for (const key of ["menu", "game", "lobby"]) $(key).hidden = id !== key;
  document.body.classList.toggle("play", id === "game");
  $("btnHome").hidden = id !== "game";
  $("btnChat").hidden = id !== "game" || !!session?.solo;
}
function home() {
  clearTimeout(retry);
  clearTimeout(deadline);
  clearTimeout(toast);
  hideNotice();
  $("exit").close();
  if (ws?.readyState === 1 && session) send("leave");
  ws?.close();
  ws = session = state = fleet = null;
  attempt = 0;
  resetRadio();
  $("entry").hidden = false;
  $("invite").hidden = true;
  $("connection").textContent = $("code").value = "";
  screen("menu");
}
function send(type, data = {}) {
  if (ws?.readyState !== 1 || ws.bufferedAmount > 500000) {
    notify("Нет связи. Повторите отправку");
    return false;
  }
  ws.send(JSON.stringify({ type, seq: ++seq, ...data }));
  return true;
}
function action(type, data = {}) {
  if (
    !pending &&
    state?.connected &&
    send(type, { round: state.round, ...data })
  )
    pending = true;
}
function connect(type, params = {}) {
  if (ws || (session && type !== "resume")) return;
  if (!["http:", "https:"].includes(location.protocol)) {
    notify("Запустите игру через server.py");
    return;
  }
  const url = new URL("/ws", location.href);
  url.searchParams.set("mode", type);
  if (params.code) url.searchParams.set("room", params.code);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = (ws = new WebSocket(url));
  seq = 0;
  $("connection").textContent = session ? "Связь…" : "Вход…";
  deadline = setTimeout(() => socket.close(), 8000);
  socket.onopen = () => {
    if (ws === socket) send(type, params);
  };
  socket.onmessage = (e) => {
    if (ws !== socket) return;
    try {
      if (typeof e.data !== "string" || e.data.length > 430000) throw Error();
      const m = JSON.parse(e.data);
      if (!m || typeof m !== "object") throw Error();
      if (
        m.type === "error" &&
        typeof m.body === "string" &&
        m.body.length <= 120
      ) {
        if (!session || !state || attempt) home();
        pending = false;
        notify(m.body);
        return;
      }
      if (m.type === "session") {
        if (
          !/^[A-Z0-9]{4}$/.test(m.code) ||
          typeof m.code !== "string" ||
          typeof m.token !== "string" ||
          !/^[a-f0-9]{64}$/.test(m.token) ||
          ![0, 1].includes(m.p) ||
          typeof m.solo !== "boolean" ||
          (session && session.token !== m.token)
        )
          throw Error();
        session = m;
        clearTimeout(deadline);
        attempt = 0;
        return;
      }
      if (!session) throw Error();
      if (m.type === "closed") {
        home();
        notify("Комната закрыта");
        return;
      }
      if (m.type === "state" && validState(m)) {
        if (
          state &&
          (m.round < state.round ||
            (m.round === state.round && m.move < state.move))
        )
          return;
        pending = false;
        render(m);
        return;
      }
      if (!session.solo && ["text", "voice"].includes(m.type)) {
        incoming(m, session.p, notify);
        return;
      }
      throw Error();
    } catch (err) {
      console.error(err);
      home();
      notify("Ошибка данных игры");
    }
  };
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    clearTimeout(deadline);
    $("radio").close();
    if (state) state.connected = false;
    $("btnChat").disabled = true;
    if (!session || ++attempt > 7) {
      home();
      notify("Не удалось подключиться к серверу");
      return;
    }
    $("connection").textContent = "Связь…";
    retry = setTimeout(
      () => connect("resume", { code: session.code, token: session.token }),
      Math.min(5000, 500 * 2 ** attempt),
    );
  };
}
function validState(m) {
  const marks = (a) =>
    Array.isArray(a) &&
    a.length === 100 &&
    a.every((v) => ["", "hit", "miss", "water", "sunk"].includes(v));
  return (
    ["connected", "paired", "ready", "turn", "won", "voted", "asked"].every(
      (k) => typeof m[k] === "boolean",
    ) &&
    ["battle", "setup", "end"].includes(m.phase) &&
    Number.isSafeInteger(m.round) &&
    m.round > 0 &&
    Number.isInteger(m.move) &&
    m.move >= 0 &&
    m.move <= 200 &&
    marks(m.own) &&
    marks(m.enemy) &&
    validFleet(m.fleet) &&
    (m.phase === "setup" || m.fleet !== null) &&
    Array.isArray(m.sunk) &&
    m.sunk.length <= 10 &&
    m.sunk.every(
      (s) => validShip(s) && s.every((n) => m.enemy[n] === "sunk"),
    ) &&
    (m.move === 0
      ? m.last === null
      : Array.isArray(m.last) &&
        m.last.length === 2 &&
        [0, 1].includes(m.last[0]) &&
        Number.isInteger(m.last[1]) &&
        m.last[1] >= 0 &&
        m.last[1] < 100)
  );
}
function edit(i, next) {
  if (!next) {
    notify("Корабли не должны касаться или выходить за поле");
    return;
  }
  fleet[i] = next;
  vibrate();
  draw($("myGrid"), state.own, fleet, { edit });
}
function render(m) {
  const old = state;
  state = m;
  const { code, solo, p } = session;
  $("connection").textContent = solo ? "Соло" : code;
  if (!solo && !m.paired) {
    screen("lobby");
    $("entry").hidden = true;
    $("invite").hidden = false;
    $("room").textContent = code;
    return;
  }
  screen("game");
  if (!old || old.round !== m.round || !fleet) fleet = shuffle();
  if (m.fleet) fleet = m.fleet;
  const setup = m.phase === "setup",
    end = m.phase === "end",
    editable = setup && !m.fleet;
  $("setup").hidden = !editable;
  $("enemyCard").hidden = setup;
  $("again").hidden = !end;
  $("again").disabled = m.voted || !m.connected;
  $("again").textContent = m.voted
    ? "Ждём соперника…"
    : m.asked && !solo
      ? "Принять реванш"
      : "Реванш";
  $("counter").textContent =
    "Раунд " + m.round + (setup ? "" : " · Выстрелов " + m.move);
  $("status").textContent = !m.connected
    ? "Ждём восстановления связи…"
    : setup
      ? editable
        ? "Расстановка"
        : "Ждём соперника…"
      : end
        ? m.won
          ? "Победа!"
          : "Поражение"
        : m.turn
          ? "Ваш ход"
          : solo
            ? "Ход бота"
            : "Ход соперника";
  $("left").textContent =
    10 - fleet.filter((s) => m.own[s[0]] === "sunk").length + " / 10";
  const sunk = m.sunk.map((s) => s.length);
  $("fleet").replaceChildren(
    ...sizes.map((size) => {
      const icon = document.createElement("i"),
        idx = sunk.indexOf(size);
      icon.style.setProperty("--n", size);
      if (idx >= 0) {
        sunk.splice(idx, 1);
        icon.className = "dead";
      }
      icon.title = size + " пал. · " + (idx >= 0 ? "потоплен" : "на плаву");
      return icon;
    }),
  );
  const fresh = old && m.round === old.round && m.move > old.move;
  const mine = fresh && p === m.last[0],
    n = fresh ? m.last[1] : -1;
  const mark = (mine ? m.enemy : m.own)[n];
  const sink = mark === "sunk" ? n : -1;
  draw($("myGrid"), m.own, fleet, {
    edit: editable ? edit : null,
    sink: mine ? -1 : sink,
  });
  if (!setup)
    draw($("enemyGrid"), m.enemy, m.sunk, {
      fire:
        m.turn && !end && m.connected
          ? (k) => action("fire", { n: k, move: m.move })
          : null,
      sink: mine ? sink : -1,
    });
  if (fresh) {
    impact($(mine ? "enemyGrid" : "myGrid"), n, mark);
    vibrate(mark === "miss" ? "light" : mark === "sunk" ? "heavy" : "medium");
    sound(mark);
  }
  if (!m.connected) $("radio").close();
  $("btnChat").disabled = !m.connected;
}
$("btnModeSolo").onclick = () => connect("solo");
$("btnModeDuo").onclick = () => screen("lobby");
$("btnHostCreate").onclick = () => connect("create");
$("join").onsubmit = (e) => {
  e.preventDefault();
  const code = $("code").value.trim().toUpperCase();
  if (/^[A-Z0-9]{4}$/.test(code)) connect("join", { code });
  else notify("Нужны 4 латинские буквы или цифры");
};
$("back").onclick = $("leave").onclick = home;
$("btnHome").onclick = () =>
  state?.phase === "end" ? home() : $("exit").showModal();
$("rules").onclick = () => $("helpDialog").showModal();
document
  .querySelectorAll(".close")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
const invite = () => location.origin + "/?room=" + session.code;
$("copy").onclick = async () => {
  const link = invite();
  try {
    await navigator.clipboard.writeText(link);
    notify("Ссылка скопирована");
  } catch {
    prompt("Скопируйте ссылку", link);
  }
};
$("share").onclick = () => {
  const link = "https://t.me/share/url?url=" + encodeURIComponent(invite());
  if (tg?.openTelegramLink) tg.openTelegramLink(link);
  else window.open(link, "_blank", "noopener,noreferrer");
};
$("shuffle").onclick = () => {
  fleet = shuffle();
  draw($("myGrid"), state.own, fleet, { edit });
  vibrate();
};
$("btnStartBattle").onclick = () => {
  action("ready", { fleet });
  vibrate("medium");
};
$("again").onclick = () => action("again");
radioControls((type, data) => state?.connected && send(type, data), notify);
window.addEventListener("pagehide", home);
const code = new URLSearchParams(location.search).get("room")?.toUpperCase();
if (code && /^[A-Z0-9]{4}$/.test(code)) {
  history.replaceState(null, "", location.pathname + location.hash);
  screen("lobby");
  connect("join", { code });
}
