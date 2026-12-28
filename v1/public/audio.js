let ctx, sea, moduleReady, active, playing;
const queue = [];
const $ = (id) => document.getElementById(id);
const enabled = (id) => $(id).ariaPressed === "true";
export function unlock() {
  if (!window.AudioContext) return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended")
    ctx
      .resume()
      .then(pump)
      .catch(() => {});
}
function noise(duration, level, cutoff, loop = false) {
  const src = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter(),
    gain = ctx.createGain();
  src.buffer = ctx.createBuffer(
    1,
    Math.round(ctx.sampleRate * duration),
    ctx.sampleRate,
  );
  const data = src.buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] =
      (Math.random() * 2 - 1) *
      (loop
        ? 0.65 + 0.35 * Math.sin((i / data.length) * Math.PI * 4)
        : 1 - i / data.length);
  filter.frequency.value = cutoff;
  gain.gain.value = level;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.loop = loop;
  src.start();
  return src;
}
export function sound(kind) {
  if (!ctx || !enabled("btnSfx") || document.hidden) return;
  if (kind !== "ping")
    noise(kind === "sunk" ? 1.25 : 0.55, 0.58, kind === "miss" ? 2200 : 390);
  const o = ctx.createOscillator(),
    g = ctx.createGain(),
    t = ctx.currentTime;
  o.frequency.value = kind === "ping" ? 820 : kind === "miss" ? 340 : 135;
  o.frequency.exponentialRampToValueAtTime(
    kind === "ping" ? 1200 : 38,
    t + 0.17,
  );
  g.gain.value = 0.12;
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(t + 0.28);
}
$("btnSfx").onclick = () => {
  $("btnSfx").ariaPressed = String(!enabled("btnSfx"));
  sound("ping");
};
$("btnSea").onclick = () => {
  if (!ctx) return;
  if (sea) {
    sea.stop();
    sea = null;
  } else sea = noise(9, 0.17, 750, true);
  $("btnSea").ariaPressed = String(!!sea);
};

function pump() {
  if (
    !ctx ||
    ctx.state !== "running" ||
    active ||
    playing ||
    !queue.length ||
    document.hidden
  )
    return;
  const data = queue.shift();
  const buffer = ctx.createBuffer(1, data.byteLength / 2, 16000);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++)
    samples[i] = data.getInt16(i * 2, true) / 32768;
  playing = ctx.createBufferSource();
  playing.buffer = buffer;
  playing.connect(ctx.destination);
  playing.onended = () => {
    playing = null;
    pump();
  };
  playing.start();
}
function enqueue(data) {
  if (queue.length < 6) queue.push(data);
  pump();
}
const codec = "pcm16le-16000-mono";
function decode(m) {
  if (m.codec !== codec || m.body.length > 426668) return;
  const s = atob(m.body);
  if (s.length < 3200 || s.length > 320000 || s.length % 2) return;
  return new DataView(Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer);
}
function stopTracks(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}
function cancel() {
  const a = active;
  if (!a) return;
  active = null;
  clearInterval(a.interval);
  clearTimeout(a.stop);
  clearTimeout(a.watchdog);
  stopTracks(a.stream);
  a.source?.disconnect();
  a.node?.disconnect();
  a.node?.port.close();
  $("timer").textContent = "Записать · 10 с";
  $("record").classList.remove("active");
  $("cancel").hidden = true;
  pump();
}
function finish() {
  const a = active;
  if (!a?.node || a.finishing) return;
  a.finishing = true;
  a.node.port.postMessage("finish");
  stopTracks(a.stream);
  a.watchdog = setTimeout(cancel, 2000);
}
export function radioControls(send, notify) {
  $("cancel").onclick = cancel;
  $("radio").onclose = cancel;
  $("chat").onsubmit = (e) => {
    e.preventDefault();
    const body = $("message").value.trim();
    if (
      /[\x00-\x1f\x7f-\x9f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(body)
    ) {
      notify("Удалите управляющие символы из сообщения");
      return;
    }
    if (body && send("text", { body })) $("message").value = "";
  };
  $("record").onclick = async () => {
    if (active) {
      finish();
      return;
    }
    if (!ctx?.audioWorklet || !navigator.mediaDevices?.getUserMedia)
      return notify("Микрофон требует HTTPS и поддержки Web Audio");
    const a = (active = {});
    $("cancel").hidden = false;
    $("timer").textContent = "Доступ к микрофону…";
    try {
      moduleReady ??= ctx.audioWorklet
        .addModule("/public/capture.js")
        .catch((e) => {
          moduleReady = null;
          throw e;
        });
      await moduleReady;
      if (active !== a) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (active !== a) {
        stopTracks(stream);
        return;
      }
      a.stream = stream;
      stream.getAudioTracks()[0].onended = () => {
        if (active === a) {
          cancel();
          notify("Микрофон отключён");
        }
      };
      if (playing) {
        playing.onended = null;
        playing.stop();
        playing = null;
      }
      a.source = ctx.createMediaStreamSource(stream);
      a.node = new AudioWorkletNode(ctx, "radio-capture", {
        channelCount: 1,
        channelCountMode: "explicit",
      });
      a.node.onprocessorerror = () => {
        if (active === a) {
          cancel();
          notify("Ошибка записи");
        }
      };
      a.node.port.onmessage = ({ data }) => {
        if (active !== a) return;
        cancel();
        if (
          !(data instanceof ArrayBuffer) ||
          data.byteLength < 3200 ||
          data.byteLength > 320000 ||
          data.byteLength % 2
        )
          return notify("Запись слишком короткая или повреждена");
        let raw = "";
        const bytes = new Uint8Array(data);
        for (let i = 0; i < bytes.length; i += 8192)
          raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
        send("voice", { codec, body: btoa(raw) });
      };
      a.source.connect(a.node).connect(ctx.destination);
      const start = performance.now();
      const tick = () => {
        $("timer").textContent =
          "Отправить · " +
          Math.max(0, 10 - (performance.now() - start) / 1000).toFixed(1) +
          " с";
      };
      tick();
      $("record").classList.add("active");
      a.interval = setInterval(tick, 100);
      a.stop = setTimeout(finish, 10000);
    } catch {
      if (active === a) {
        cancel();
        notify("Проверьте разрешение на микрофон");
      }
    }
  };
}
let lastId = 0;
export function incoming(m, p, notify) {
  if (
    !Number.isSafeInteger(m.id) ||
    m.id <= lastId ||
    ![0, 1].includes(m.p) ||
    typeof m.body !== "string"
  )
    return;
  const mine = m.p === p,
    box = document.createElement("div"),
    label = document.createElement("small");
  label.textContent = mine ? "Вы" : "Соперник";
  box.append(label);
  if (m.type === "voice") {
    const data = decode(m);
    if (!data) return;
    const play = document.createElement("button");
    play.textContent =
      "▶ Голос · " + (data.byteLength / 32000).toFixed(1) + " с";
    play.onclick = () => enqueue(data);
    box.append(play);
    if (!mine) enqueue(data);
  } else {
    if (!m.body.length || [...m.body].length > 240) return;
    box.append(document.createTextNode(m.body));
  }
  lastId = m.id;
  if (mine) box.className = "mine";
  const log = $("history");
  log.append(box);
  if (log.childElementCount > 50) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (!mine && !$("radio").open) {
    const badge = $("badge");
    badge.textContent = String(Math.min(99, Number(badge.textContent) + 1));
    badge.hidden = false;
    sound("ping");
    notify(
      m.type === "voice"
        ? "Рация · Голосовое сообщение"
        : "Рация · " + m.body.slice(0, 55),
      true,
    );
  }
}
$("btnChat").onclick = () => {
  $("radio").showModal();
  $("badge").hidden = true;
  $("badge").textContent = "";
  $("history").scrollTop = $("history").scrollHeight;
};
export function resetRadio() {
  cancel();
  $("radio").close();
  queue.length = 0;
  if (playing) {
    playing.onended = null;
    playing.stop();
    playing = null;
  }
  lastId = 0;
  $("message").value = $("badge").textContent = "";
  $("badge").hidden = true;
  $("history").replaceChildren();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancel();
    ctx?.suspend().catch(() => {});
  } else if (ctx) unlock();
});
window.addEventListener("pagehide", () => {
  resetRadio();
  sea?.stop();
  sea = null;
  $("btnSea").ariaPressed = "false";
  ctx?.close().catch(() => {});
  ctx = moduleReady = null;
});
