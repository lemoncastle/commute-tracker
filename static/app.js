import { $, $$, api, fillRouteInputs, routeInputValue, toast } from "./shared.js";
import { initTrack, refreshStatus, showTrack } from "./track.js";
import { initStats, loadStats } from "./stats.js";

let settingsBusy = false;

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
  } else {
    showTrack();
  }
}

function init() {
  initTrack();
  initStats();

  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $("#open-settings").addEventListener("click", () => showView("settings"));
  $("#close-settings").addEventListener("click", () => {
    showView("track");
    $("#open-settings").focus({ preventScroll: true });
  });
  $("#settings-form").addEventListener("submit", onSettingsSubmit);

  const view = location.hash.slice(1);
  showView(["stats", "settings"].includes(view) ? view : "track");
}

document.addEventListener("DOMContentLoaded", init);
