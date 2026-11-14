import { $, $$, LABEL, api, formatDuration, guessDirection, setPressed, toast } from "./shared.js";
import { initCommuteDialogs, openEditDialog, openRateDialog } from "./commute-dialogs.js";

const HEADING = { to_work: "to work", to_home: "home" };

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
};

const PER_PAGE = 10;
let recentRequest = 0;

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? h + ":" : ""}${m}:${String(s % 60).padStart(2, "0")}`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });

const serverNow = () => Date.now() + state.clockOffset;

export async function refreshStatus() {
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

export function showTrack() {
  refreshTrack().catch((err) => { toast(err.message); renderTrack(); });
}

export function initTrack() {
  initCommuteDialogs((added) => {
    if (added) state.page = 1;
    loadRecent().catch((err) => toast(err.message));
  });

  $$("#direction-picker button").forEach((b) =>
    b.addEventListener("click", () => {
      state.direction = b.dataset.direction;
      state.directionChosen = true;
      renderTrack();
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

  // Re-sync when the app comes back to the foreground (e.g. phone unlocked).
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !$("#view-track").hidden) refreshTrack().catch(() => {});
  });
}
