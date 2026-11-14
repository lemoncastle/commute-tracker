export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const LABEL = { to_work: "To work", to_home: "To home" };

// Before noon you are probably heading to work, after noon heading home.
export const guessDirection = () => (new Date().getHours() < 12 ? "to_work" : "to_home");

export async function api(path, options = {}) {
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

export function formatDuration(seconds) {
  if (seconds == null) return "—";
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

let toastTimeout;
export function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { el.hidden = true; }, 3000 + message.length * 40);
}

export function setPressed(buttons, test) {
  buttons.forEach((b) => b.setAttribute("aria-pressed", String(test(b))));
}

export function fillRouteInputs(container, values) {
  for (const input of $$("input[name]", container)) {
    input.value = values?.[input.name] ?? "";
  }
}

export function routeInputValue(input) {
  if (input.type === "number") return input.value === "" ? null : input.valueAsNumber;
  return input.value.trim() || null;
}
