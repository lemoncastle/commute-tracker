import { $, $$, api, fillRouteInputs, routeInputValue, toast } from "./shared.js";

let profiles = [];
let selectedId = null;
let busy = false;

function renderProfiles() {
  const picker = $("#settings-profile");
  picker.replaceChildren(...profiles.map((profile) =>
    new Option(profile.active ? `${profile.name} (active)` : profile.name, profile.id)
  ));
  if (selectedId === null) picker.add(new Option("New profile", ""));
  picker.value = selectedId ?? "";

  const active = profiles.find((profile) => profile.active);
  $("#profile-status").textContent = active
    ? `Active: ${active.name}${selectedId === null ? "" : ` · Profile ID: ${selectedId}`}`
    : "";
  updateControls();
}

function updateControls() {
  const disabled = busy || profiles.length === 0;
  $("#settings-profile").disabled = disabled;
  $("#settings-fields").disabled = disabled;
  $("#new-profile").disabled = disabled;
  $("#activate-profile").disabled = disabled ||
    !profiles.some((profile) => profile.id === selectedId && !profile.active);
}

function selectProfile(id) {
  selectedId = id;
  $("#settings-error").hidden = true;
  fillRouteInputs($("#settings-fields"), profiles.find((profile) => profile.id === id));
  renderProfiles();
}

async function runSettings(action) {
  if (busy) return;
  busy = true;
  const error = $("#settings-error");
  error.hidden = true;
  updateControls();
  try {
    await action();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    busy = false;
    updateControls();
  }
}

export function showSettings() {
  return runSettings(async () => {
    profiles = await api("/api/profiles");
    selectProfile(profiles.find((profile) => profile.active)?.id ?? null);
  });
}

function saveProfile(event) {
  event.preventDefault();
  const values = Object.fromEntries(
    $$("input[name]", event.currentTarget).map((input) => [input.name, routeInputValue(input)])
  );
  const adding = selectedId === null;
  return runSettings(async () => {
    const profile = await api(adding ? "/api/profiles" : `/api/profiles/${selectedId}`, {
      method: adding ? "POST" : "PUT", body: JSON.stringify(values),
    });
    if (adding) profiles.push(profile);
    else profiles = profiles.map((item) => item.id === profile.id ? profile : item);
    selectProfile(profile.id);
    toast(adding ? "Profile created" : "Profile saved");
  });
}

function activateProfile() {
  return runSettings(async () => {
    const active = await api(`/api/profiles/${selectedId}/activate`, { method: "POST" });
    profiles = profiles.map((item) => ({ ...item, active: item.id === active.id }));
    renderProfiles();
    toast(`${active.name} is active`);
  });
}

export function initSettings() {
  $("#settings-profile").addEventListener("change", (event) => {
    selectProfile(event.target.value === "" ? null : Number(event.target.value));
  });
  $("#new-profile").addEventListener("click", () => {
    selectProfile(null);
    $('#settings-form input[name="name"]').focus();
  });
  $("#activate-profile").addEventListener("click", activateProfile);
  $("#settings-form").addEventListener("submit", saveProfile);
}
