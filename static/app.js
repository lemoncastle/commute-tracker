import { $, $$, api, toast } from "./shared.js";
import { openEditDialog } from "./commute-dialogs.js";
import { initTrack, refreshStatus, showTrack } from "./track.js";
import { initStats, loadStats } from "./stats.js";
import { initSettings, showSettings } from "./settings.js";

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
    showSettings();
  } else {
    showTrack();
  }
}

async function init() {
  initTrack();
  initStats();
  initSettings();

  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $("#open-settings").addEventListener("click", () => showView("settings"));
  $("#close-settings").addEventListener("click", () => {
    showView("track");
    $("#open-settings").focus({ preventScroll: true });
  });

  const commuteId = new URLSearchParams(location.search).get("commute");
  const view = commuteId !== null ? "track" : location.hash.slice(1);
  showView(["stats", "settings"].includes(view) ? view : "track");
  if (commuteId === null) return;
  try {
    if (!/^[1-9]\d*$/.test(commuteId) || !Number.isSafeInteger(Number(commuteId))) {
      throw new Error("Invalid commute link.");
    }
    const commute = await api(`/api/commutes/${commuteId}`);
    openEditDialog(commute);
  } catch (err) {
    toast(err.message);
  }
}

document.addEventListener("DOMContentLoaded", init);
