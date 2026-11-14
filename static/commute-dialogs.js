import {
  $, $$, LABEL, api, fillRouteInputs, formatDuration, guessDirection, routeInputValue, setPressed, toast,
} from "./shared.js";

let rateRating, editRating, editDirection;
let ratedId, originalEdit;
const originalStops = new WeakMap();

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

/* ---------- rate dialog (after ending a commute) ---------- */

export function openRateDialog(commute) {
  ratedId = commute.id;
  rateRating.set(null);
  $("#rate-notes").value = "";
  $("#rate-sub").textContent = `${LABEL[commute.direction]}, ${formatDuration(commute.duration_seconds)}`;
  $("#rate-dialog").showModal();
}

async function onRateSubmit(event, onSaved) {
  event.preventDefault();
  const rating = rateRating.get();
  const notes = $("#rate-notes").value.trim();
  $("#rate-dialog").close();
  if (rating == null && !notes) return;
  try {
    await api(`/api/commutes/${ratedId}`, {
      method: "PATCH",
      body: JSON.stringify({ rating, notes }),
    });
    toast("Saved");
    onSaved();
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

export function openEditDialog(row) {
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

async function onEditSubmit(event, onSaved) {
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
    } else {
      await api(`/api/commutes/${row.id}`, { method: "PATCH", body: JSON.stringify(payload) });
    }
    $("#edit-dialog").close();
    toast("Saved");
    onSaved(!row);
  } catch (err) {
    showError(err.message);
  }
}

async function onEditDelete(onSaved) {
  if (!confirm("Delete this commute?")) return;
  try {
    await api(`/api/commutes/${originalEdit.row.id}`, { method: "DELETE" });
    $("#edit-dialog").close();
    toast("Commute deleted");
    onSaved();
  } catch (err) {
    $("#edit-error").textContent = err.message;
    $("#edit-error").hidden = false;
  }
}

export function initCommuteDialogs(onSaved) {
  rateRating = makeRating($("#rate-rating"));
  editRating = makeRating($("#edit-rating"));

  $$("#edit-direction button").forEach((b) =>
    b.addEventListener("click", () => {
      editDirection = b.dataset.direction;
      setPressed($$("#edit-direction button"), (x) => x === b);
    })
  );

  $("#add-stop").addEventListener("click", () => addStopRow(null));

  $("#rate-form").addEventListener("submit", (event) => onRateSubmit(event, onSaved));
  $("#rate-skip").addEventListener("click", () => $("#rate-dialog").close());
  $("#edit-form").addEventListener("submit", (event) => onEditSubmit(event, onSaved));
  $("#edit-cancel").addEventListener("click", () => $("#edit-dialog").close());
  $("#edit-delete").addEventListener("click", () => onEditDelete(onSaved));
}
