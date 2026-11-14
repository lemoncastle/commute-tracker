/* Commute Tracker frontend. Plain JS, no build step. */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const LABEL = { to_work: "To work", to_home: "To home" };
const HEADING = { to_work: "to work", to_home: "home" };

// Before noon you are probably heading to work, after noon heading home.
const guessDirection = () => (new Date().getHours() < 12 ? "to_work" : "to_home");

const state = {
  active: null,             // the in-progress commute, or null
  direction: guessDirection(),
  directionChosen: false,   // true once you tap a direction yourself
  clockOffset: 0,           // server clock minus phone clock, in ms
  timeoutSeconds: 4 * 3600,
  lastTimeoutCheck: 0,
  busy: false,
  timer: null,
  page: 1,                  // page of Recent commutes (1-based)
  pages: 1,
  statsDirection: "all",
  statsPeriod: "month",
  ratedId: null,
};

const PER_PAGE = 10;
let rateRating, editRating, editDirection = "to_work";
let originalEdit;
let recentRequest = 0;
let statsRequest = 0;
let settingsBusy = false;
const originalStops = new WeakMap();

/* ---------- helpers ---------- */

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  if (!res.ok) {
    let message = "Something went wrong. Try again.";
    try {
      const body = await res.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail) && body.detail[0]?.msg) message = body.detail[0].msg;
    } catch (_) { /* keep default */ }
    throw new Error(message);
  }
  return res.status === 204 ? null : res.json();
}

function formatDuration(seconds) {
  if (seconds == null) return "—";
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? h + ":" : ""}${m}:${String(s % 60).padStart(2, "0")}`;
}

const formatHour = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const shortDate = (iso) =>
  new Date(iso + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

// <input type="datetime-local"> wants "YYYY-MM-DDTHH:mm" in local time.
function toLocalInput(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

const toTimeInput = (date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

// "HH:MM" -> the first moment at or after `ref` with that clock time (handles crossing midnight).
function atOrAfter(ref, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(ref);
  d.setHours(h, m, 0, 0);
  if (d < ref) d.setDate(d.getDate() + 1);
  return d;
}

let toastTimeout;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { el.hidden = true; }, 3000 + message.length * 40);
}

const serverNow = () => Date.now() + state.clockOffset;

function setPressed(buttons, test) {
  buttons.forEach((b) => b.setAttribute("aria-pressed", String(test(b))));
}

function fillRouteInputs(container, values) {
  for (const input of $$("input[name]", container)) {
    input.value = values?.[input.name] ?? "";
  }
}

function routeInputValue(input) {
  if (input.type === "number") return input.value === "" ? null : input.valueAsNumber;
  return input.value.trim() || null;
}

/* ---------- 1 to 5 rating widget ---------- */

function makeRating(root) {
  let value = null;
  const text = document.createElement("span");
  text.className = "rating-text";
  const buttons = [1, 2, 3, 4, 5].map((n) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "★";
    b.setAttribute("aria-label", `${n} out of 5`);
    b.addEventListener("click", () => set(value === n ? null : n));  // tap again to clear
    return b;
  });
  root.replaceChildren(...buttons, text);

  function set(v) {
    value = v;
    buttons.forEach((b, i) => {
      b.dataset.on = String(v != null && i < v);
      b.setAttribute("aria-pressed", String(v === i + 1));
    });
    text.textContent = v == null ? "Not rated" : `${v} of 5`;
  }
  set(null);
  return { get: () => value, set };
}

/* ---------- track view ---------- */

async function refreshStatus() {
  const data = await api("/api/status");
  state.active = data.active;
  state.clockOffset = Date.parse(data.now) - Date.now();
  state.timeoutSeconds = data.timeout_seconds;
  if (state.active) state.direction = state.active.direction;
  else if (!state.directionChosen) state.direction = guessDirection();
  renderTrack();
  if (data.just_timed_out) {
    toast(`Your commute timed out after ${state.timeoutSeconds / 3600} hours. Tap it in Recent commutes to set the real end time.`);
  }
}

async function refreshTrack() {
  await refreshStatus();
  await loadRecent();
}

function renderTrack() {
  const active = state.active;
  document.body.dataset.state = active ? "active" : "idle";

  const picker = $$("#direction-picker button");
  setPressed(picker, (b) => b.dataset.direction === state.direction);
  picker.forEach((b) => { b.disabled = Boolean(active); });

  $("#main-button").disabled = state.busy;
  $("#discard").hidden = !active;
  $("#btn-time").hidden = !active;

  clearInterval(state.timer);
  if (active) {
    const started = Date.parse(active.started_at);
    $("#status").textContent = `Heading ${HEADING[active.direction]} since ${timeFmt.format(started)}`;
    $("#btn-label").textContent = "Tap to end";
    const tick = () => {
      const elapsed = (serverNow() - started) / 1000;
      $("#btn-time").textContent = formatClock(elapsed);
      // Past the timeout: ask the server to close it (at most every 5 seconds).
      if (elapsed > state.timeoutSeconds && Date.now() - state.lastTimeoutCheck > 5000) {
        state.lastTimeoutCheck = Date.now();
        refreshTrack().catch(() => {});
      }
    };
    tick();
    state.timer = setInterval(tick, 1000);
  } else {
    $("#status").textContent = "No commute in progress";
    $("#btn-label").textContent = "Start commute";
  }
}

async function onMainButton() {
  if (state.busy) return;
  state.busy = true;
  renderTrack();
  let finished = null;
  try {
    if (state.active) {
      finished = await api("/api/commutes/end", { method: "POST" });
      state.active = null;
      state.directionChosen = false;
      state.direction = guessDirection();
    } else {
      state.active = await api("/api/commutes/start", {
        method: "POST",
        body: JSON.stringify({ direction: state.direction }),
      });
    }
  } catch (err) {
    toast(err.message);
    await refreshStatus().catch(() => {});   // resync if our view was stale
  } finally {
    state.busy = false;
    renderTrack();
    loadRecent().catch(() => {});
  }
  if (finished) openRateDialog(finished);
}

async function onDiscard() {
  if (!state.active || !confirm("Discard this commute? It won't be saved.")) return;
  try {
    await api(`/api/commutes/${state.active.id}`, { method: "DELETE" });
    state.active = null;
    toast("Commute discarded");
  } catch (err) {
    toast(err.message);
  }
  renderTrack();
}

/* ---------- recent list ---------- */

async function loadRecent() {
  const request = ++recentRequest;
  const data = await api(`/api/commutes?limit=${PER_PAGE}&offset=${(state.page - 1) * PER_PAGE}`);
  if (request !== recentRequest) return;
  state.pages = Math.max(1, Math.ceil(data.total / PER_PAGE));
  if (state.page > state.pages) {        // e.g. you deleted the last item on the last page
    state.page = state.pages;
    return loadRecent();
  }
  const rows = data.items;
  const list = $("#recent");
  list.replaceChildren();
  list.hidden = rows.length === 0;
  $("#recent-empty").hidden = rows.length > 0;
  $("#pager").hidden = state.pages <= 1;
  $("#page-label").textContent = `Page ${state.page} of ${state.pages}`;
  $("#prev-page").disabled = state.page <= 1;
  $("#next-page").disabled = state.page >= state.pages;

  for (const row of rows) {
    const started = new Date(row.started_at);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "row";
    btn.setAttribute("aria-label", `Edit commute on ${dayFmt.format(started)}`);

    const when = document.createElement("span");
    when.className = "when";
    const day = document.createElement("strong");
    day.textContent = dayFmt.format(started);
    const meta = document.createElement("span");
    meta.textContent = `${LABEL[row.direction]}, ${timeFmt.format(started)}`;
    when.append(day, meta);
    if (row.stops.length) {
      const n = row.stops.length;
      const stops = document.createElement("span");
      stops.className = "stops-note";
      stops.textContent = `${n} stop${n === 1 ? "" : "s"}, ${formatDuration(row.stop_seconds)}`;
      when.append(stops);
    }
    if (row.timed_out) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Timed out. Tap to fix";
      when.append(badge);
    }

    const side = document.createElement("span");
    side.className = "side";
    const dur = document.createElement("span");
    dur.className = "dur";
    dur.textContent = formatDuration(row.duration_seconds);
    side.append(dur);
    if (row.rating) {
      const stars = document.createElement("span");
      stars.className = "stars";
      stars.textContent = `★ ${row.rating}`;
      side.append(stars);
    }

    btn.append(when, side);
    if (row.notes) {
      const note = document.createElement("span");
      note.className = "note";
      note.textContent = row.notes;
      btn.append(note);
    }
    btn.addEventListener("click", () => openEditDialog(row));
    li.append(btn);
    list.append(li);
  }
}

/* ---------- rate dialog (after ending a commute) ---------- */

function openRateDialog(commute) {
  state.ratedId = commute.id;
  rateRating.set(null);
  $("#rate-notes").value = "";
  $("#rate-sub").textContent = `${LABEL[commute.direction]}, ${formatDuration(commute.duration_seconds)}`;
  $("#rate-dialog").showModal();
}

async function onRateSubmit(event) {
  event.preventDefault();
  const rating = rateRating.get();
  const notes = $("#rate-notes").value.trim();
  $("#rate-dialog").close();
  if (rating == null && !notes) return;
  try {
    await api(`/api/commutes/${state.ratedId}`, {
      method: "PATCH",
      body: JSON.stringify({ rating, notes }),
    });
    toast("Saved");
    loadRecent().catch((err) => toast(err.message));
  } catch (err) {
    toast(err.message);
  }
}

/* ---------- edit / add dialog ---------- */

function addStopRow(stop) {
  const li = document.createElement("li");
  const field = (label, value) => {
    const wrap = document.createElement("label");
    wrap.className = "stop-field";
    const text = document.createElement("span");
    text.textContent = label;
    const input = document.createElement("input");
    input.type = "time";
    input.value = value || "";
    wrap.append(text, input);
    return wrap;
  };
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "del";
  remove.textContent = "Remove";
  remove.setAttribute("aria-label", "Remove stop");
  remove.addEventListener("click", () => li.remove());
  li.append(
    field("Stopped", stop ? toTimeInput(new Date(stop.started_at)) : ""),
    field("Continued", stop ? toTimeInput(new Date(stop.ended_at)) : ""),
    remove
  );
  if (stop) originalStops.set(li, stop);
  $("#stops-list").append(li);
}

function openEditDialog(row) {
  const adding = !row;
  $("#edit-title").textContent = adding ? "Add commute" : "Edit commute";
  $("#edit-delete").hidden = adding;
  $("#edit-error").hidden = true;

  const info = $("#edit-info");
  info.hidden = adding || !row.timed_out;
  const confirmation = $("#confirm-end");
  confirmation.checked = false;
  confirmation.parentElement.hidden = info.hidden;

  editDirection = adding ? guessDirection() : row.direction;
  setPressed($$("#edit-direction button"), (b) => b.dataset.direction === editDirection);

  const end = adding ? new Date() : new Date(row.ended_at);
  const start = adding ? new Date(end.getTime() - 30 * 60000) : new Date(row.started_at);
  $("#edit-start").value = toLocalInput(start);
  $("#edit-end").value = toLocalInput(end);
  editRating.set(adding ? null : row.rating);
  $("#stops-list").replaceChildren();
  if (!adding) row.stops.forEach(addStopRow);
  $("#edit-notes").value = adding ? "" : row.notes || "";
  const route = $("#edit-route");
  route.hidden = adding;
  route.open = false;
  fillRouteInputs(route, row);
  originalEdit = adding ? null : {
    row,
    start: $("#edit-start").value,
    end: $("#edit-end").value,
  };
  $("#edit-dialog").showModal();
}

async function onEditSubmit(event) {
  event.preventDefault();
  const showError = (msg) => {
    const el = $("#edit-error");
    el.textContent = msg;
    el.hidden = false;
  };

  const startInput = $("#edit-start").value;
  const endInput = $("#edit-end").value;
  const row = originalEdit?.row;
  const startChanged = startInput !== originalEdit?.start;
  const endChanged = endInput !== originalEdit?.end;
  const start = new Date(startChanged ? startInput : row.started_at);
  const end = new Date(endChanged ? endInput : row.ended_at);
  if (startChanged || endChanged) {
    if (isNaN(start) || isNaN(end)) return showError("Enter both a start and an end time.");
    if (end <= start) return showError("The end time must be after the start time.");
  }

  // Stops are entered as clock times; work out their dates from the start time.
  const stops = [];
  for (const li of $$("#stops-list li")) {
    const [from, to] = $$("input", li).map((i) => i.value);
    if (!from || !to) return showError("Fill in both times for each stop, or remove it.");
    const previous = originalStops.get(li);
    if (previous &&
        from === toTimeInput(new Date(previous.started_at)) &&
        to === toTimeInput(new Date(previous.ended_at))) {
      stops.push({ started_at: previous.started_at, ended_at: previous.ended_at });
      continue;
    }
    const stopStart = atOrAfter(start, from);
    const stopEnd = atOrAfter(stopStart, to);
    stops.push({ started_at: stopStart.toISOString(), ended_at: stopEnd.toISOString() });
  }

  const rating = editRating.get();
  const notes = $("#edit-notes").value.trim();
  const payload = {};
  if (startChanged) payload.started_at = start.toISOString();
  if (endChanged || (row?.timed_out && $("#confirm-end").checked)) {
    payload.ended_at = end.toISOString();
  }
  if (!row || editDirection !== row.direction) payload.direction = editDirection;
  if (!row || rating !== row.rating) payload.rating = rating;
  if (!row || notes !== (row.notes || "")) payload.notes = notes;
  if (!row || stops.length !== row.stops.length || stops.some((stop, i) =>
    stop.started_at !== row.stops[i].started_at || stop.ended_at !== row.stops[i].ended_at
  )) payload.stops = stops;

  if (row) {
    const route = $("#edit-route");
    for (const input of $$("input[name]", route)) {
      if (!input.validity.valid) {
        route.open = true;
        input.reportValidity();
        return;
      }
      const value = routeInputValue(input);
      if (value !== (row[input.name] ?? null)) payload[input.name] = value;
    }
  }

  if (Object.keys(payload).length === 0) {
    $("#edit-dialog").close();
    return;
  }
  try {
    if (!row) {
      await api("/api/commutes", { method: "POST", body: JSON.stringify(payload) });
      state.page = 1;
    } else {
      await api(`/api/commutes/${row.id}`, { method: "PATCH", body: JSON.stringify(payload) });
    }
    $("#edit-dialog").close();
    toast("Saved");
    loadRecent().catch((err) => toast(err.message));
  } catch (err) {
    showError(err.message);
  }
}

async function onEditDelete() {
  if (!confirm("Delete this commute?")) return;
  try {
    await api(`/api/commutes/${originalEdit.row.id}`, { method: "DELETE" });
    $("#edit-dialog").close();
    toast("Commute deleted");
    loadRecent().catch((err) => toast(err.message));
  } catch (err) {
    $("#edit-error").textContent = err.message;
    $("#edit-error").hidden = false;
  }
}

/* ---------- stats view ---------- */

async function loadStats() {
  const request = ++statsRequest;
  const data = await api(`/api/stats?direction=${state.statsDirection}&period=${state.statsPeriod}`);
  if (request !== statsRequest) return;
  $("#tz").textContent = data.timezone;

  const excluded = $("#excluded");
  excluded.hidden = !data.excluded_timed_out;
  excluded.textContent = `${data.excluded_timed_out} timed-out commute${data.excluded_timed_out === 1 ? " is" : "s are"} left out until you fix ${data.excluded_timed_out === 1 ? "its" : "their"} end time.`;

  const s = data.summary;
  $("#stats-empty").hidden = Boolean(s);
  $("#stats-body").hidden = !s;
  $("#stats-range").hidden = !s;
  if (!s) return;

  $("#stats-range").textContent = data.period === "all"
    ? `All time, since ${shortDate(data.range.start)}`
    : `${shortDate(data.range.start)} to ${shortDate(data.range.end)}`;

  $("#s-avg").textContent = formatDuration(s.avg);
  $("#s-median").textContent = formatDuration(s.median);
  $("#s-min").textContent = formatDuration(s.min);
  $("#s-max").textContent = formatDuration(s.max);
  $("#s-count").textContent = s.count;

  $("#s-rating-cell").hidden = s.rating_avg == null;
  if (s.rating_avg != null) {
    $("#s-rating").textContent = `★ ${s.rating_avg.toFixed(1)} `;
    const small = document.createElement("small");
    small.textContent = `of 5, from ${s.rating_count} rated`;
    $("#s-rating").append(small);
  }

  renderBars($("#by-weekday"), data.by_weekday);
  renderBars($("#by-hour"), data.by_hour.map((d) => ({ ...d, label: formatHour(d.hour) })));
  renderRouteStats(data.route, data.range, s.count);
  renderTotals($("#totals"), data.totals);
}

function renderBars(list, rows) {
  const max = Math.max(...rows.map((r) => r.avg || 0), 1);
  list.replaceChildren();
  for (const r of rows) {
    const li = document.createElement("li");
    if (r.avg == null) li.className = "none";

    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = r.label;

    const track = document.createElement("span");
    track.className = "bar-track";
    const fill = document.createElement("span");
    fill.className = "bar-fill";
    fill.style.width = r.avg ? `${(r.avg / max) * 100}%` : "0";
    track.append(fill);

    const value = document.createElement("span");
    value.className = "bar-value";
    value.textContent = r.avg == null ? "No data" : formatDuration(r.avg);
    if (r.avg != null) {
      const n = document.createElement("small");
      n.textContent = r.count === 1 ? "1 commute" : `${r.count} commutes`;
      value.append(n);
    }
    li.append(label, track, value);
    list.append(li);
  }
}

const signedMinutes = new Intl.NumberFormat(undefined, {
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
});
const routeMiles = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function renderRouteStats(route, range, count) {
  const targets = route.target_points.length;
  $("#target-median").textContent = targets
    ? `${signedMinutes.format(route.median_difference_seconds / 60)} min` : "—";
  $("#target-within").textContent = targets
    ? `${Math.round(100 * route.within_five_minutes / targets)}%` : "—";
  $("#target-count").textContent = targets ? `${route.within_five_minutes} of ${targets} trips` : "";
  $("#route-miles").textContent = route.distance_count ? routeMiles.format(route.distance_miles) : "—";
  $("#route-mile-count").textContent = route.distance_count ? `From ${route.distance_count} of ${count} trips` : "";
  $("#target-empty").hidden = targets > 0;
  $("#target-figure").hidden = targets === 0;
  $("#target-chart").replaceChildren();
  if (targets) renderTargetChart($("#target-chart"), route.target_points, range);
}

function renderTargetChart(el, points, range) {
  const NS = "http://www.w3.org/2000/svg";
  const W = 320, H = 160, pad = { l: 42, r: 12, t: 12, b: 24 };
  const from = Date.parse(range.start);
  const lastTrip = points[points.length - 1].start.slice(0, 10);
  const endDate = lastTrip > range.end ? lastTrip : range.end;
  const until = Date.parse(endDate) + 86400000;
  const x = (time) => pad.l + ((time - from) / (until - from)) * (W - pad.l - pad.r);

  let lo = -5, hi = 5;
  for (const point of points) {
    const minutes = point.difference_seconds / 60;
    lo = Math.min(lo, Math.floor(minutes / 5) * 5);
    hi = Math.max(hi, Math.ceil(minutes / 5) * 5);
  }
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Minutes above or below target by commute date");
  const add = (tag, attrs, text) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    svg.append(node);
    return node;
  };

  for (const v of [lo, 0, hi]) {
    add("line", { class: v === 0 ? "target-line" : "grid", x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) });
    add("text", { x: pad.l - 6, y: y(v) + 3, "text-anchor": "end" }, `${signedMinutes.format(v)}m`);
  }
  if (range.start === endDate) {
    add("text", { x: x((from + until) / 2), y: H - 6, "text-anchor": "middle" }, shortDate(endDate));
  } else {
    add("text", { x: pad.l, y: H - 6, "text-anchor": "start" }, shortDate(range.start));
    add("text", { x: W - pad.r, y: H - 6, "text-anchor": "end" }, shortDate(endDate));
  }

  const radius = points.length > 120 ? 2 : 3.5;
  for (const point of points) {
    // Plot the server's local clock time against the server's calendar date labels.
    const time = Date.parse(point.start.slice(0, 19) + "Z");
    const minutes = point.difference_seconds / 60;
    const dot = add("circle", { class: "dot", cx: x(time), cy: y(minutes), r: radius });
    const title = document.createElementNS(NS, "title");
    title.textContent = `${shortDate(point.start.slice(0, 10))}, ${LABEL[point.direction]}: ${signedMinutes.format(minutes)} min`;
    dot.append(title);
  }
  el.append(svg);
}

function renderTotals(el, totals) {
  el.replaceChildren();
  for (const [key, label] of [["week", "This week"], ["month", "This month"], ["year", "This year"]]) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = formatDuration(totals[key].seconds);
    const small = document.createElement("small");
    small.textContent = totals[key].count === 1 ? "1 commute" : `${totals[key].count} commutes`;
    dd.append(small);
    row.append(dt, dd);
    el.append(row);
  }
}

/* ---------- route settings ---------- */

async function updateRouteSettings(options) {
  if (settingsBusy) return;
  settingsBusy = true;
  const fields = $("#settings-fields");
  const error = $("#settings-error");
  error.hidden = true;
  fields.disabled = true;
  try {
    const settings = await api("/api/settings", options);
    fillRouteInputs(fields, settings);
    fields.disabled = false;
    if (options) toast("Settings saved");
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    fields.disabled = !options;
  } finally {
    settingsBusy = false;
  }
}

function onSettingsSubmit(event) {
  event.preventDefault();
  const values = Object.fromEntries(
    $$("input[name]", event.currentTarget).map((input) => [input.name, routeInputValue(input)])
  );
  updateRouteSettings({ method: "PUT", body: JSON.stringify(values) });
}

/* ---------- navigation + wiring ---------- */

function showView(name) {
  $("#view-track").hidden = name !== "track";
  $("#view-stats").hidden = name !== "stats";
  $("#view-settings").hidden = name !== "settings";
  $(".tabs").hidden = name === "settings";
  $$(".tabs button").forEach((b) => {
    if (b.dataset.view === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  history.replaceState(null, "", name === "track" ? "#" : `#${name}`);
  window.scrollTo(0, 0);
  if (name === "stats") refreshStatus().then(loadStats).catch((e) => toast(e.message));
  else if (name === "settings") {
    $("#settings-title").focus({ preventScroll: true });
    updateRouteSettings();
  }
  else refreshTrack().catch((e) => { toast(e.message); renderTrack(); });
}

function init() {
  rateRating = makeRating($("#rate-rating"));
  editRating = makeRating($("#edit-rating"));

  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $("#open-settings").addEventListener("click", () => showView("settings"));
  $("#close-settings").addEventListener("click", () => {
    showView("track");
    $("#open-settings").focus({ preventScroll: true });
  });

  $$("#direction-picker button").forEach((b) =>
    b.addEventListener("click", () => {
      state.direction = b.dataset.direction;
      state.directionChosen = true;
      renderTrack();
    })
  );

  $$("#edit-direction button").forEach((b) =>
    b.addEventListener("click", () => {
      editDirection = b.dataset.direction;
      setPressed($$("#edit-direction button"), (x) => x === b);
    })
  );

  $$("#period-filter button").forEach((b) =>
    b.addEventListener("click", () => {
      state.statsPeriod = b.dataset.period;
      setPressed($$("#period-filter button"), (x) => x === b);
      loadStats().catch((e) => toast(e.message));
    })
  );

  $$("#stats-filter button").forEach((b) =>
    b.addEventListener("click", () => {
      state.statsDirection = b.dataset.stats;
      setPressed($$("#stats-filter button"), (x) => x === b);
      loadStats().catch((e) => toast(e.message));
    })
  );

  $("#main-button").addEventListener("click", onMainButton);
  $("#discard").addEventListener("click", onDiscard);
  $("#add-commute").addEventListener("click", () => openEditDialog(null));
  $("#prev-page").addEventListener("click", () => {
    state.page = Math.max(1, state.page - 1);
    loadRecent().catch((e) => toast(e.message));
  });
  $("#next-page").addEventListener("click", () => {
    state.page = Math.min(state.pages, state.page + 1);
    loadRecent().catch((e) => toast(e.message));
  });
  $("#add-stop").addEventListener("click", () => addStopRow(null));

  $("#rate-form").addEventListener("submit", onRateSubmit);
  $("#rate-skip").addEventListener("click", () => $("#rate-dialog").close());
  $("#edit-form").addEventListener("submit", onEditSubmit);
  $("#edit-cancel").addEventListener("click", () => $("#edit-dialog").close());
  $("#edit-delete").addEventListener("click", onEditDelete);
  $("#settings-form").addEventListener("submit", onSettingsSubmit);

  // Re-sync when the app comes back to the foreground (e.g. phone unlocked).
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !$("#view-track").hidden) refreshTrack().catch(() => {});
  });

  const view = location.hash.slice(1);
  showView(["stats", "settings"].includes(view) ? view : "track");
}

document.addEventListener("DOMContentLoaded", init);
