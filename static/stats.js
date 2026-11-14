import { $, $$, LABEL, api, formatDuration, setPressed, toast } from "./shared.js";

let direction = "all";
let period = "month";
let profile = "active";
let statsRequest = 0;

const formatHour = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const shortDate = (iso) =>
  new Date(iso + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

export async function loadStats() {
  const request = ++statsRequest;
  const data = await api(`/api/stats?direction=${direction}&period=${period}&profile=${profile}`);
  if (request !== statsRequest) return;
  const picker = $("#stats-profile");
  const active = data.profiles.find((item) => item.active);
  picker.replaceChildren(
    new Option(active ? `${active.name} (active)` : "Active profile", "active"),
    ...data.profiles.filter((item) => !item.active || String(item.id) === profile).map(
      (item) => new Option(item.name, item.id)
    ),
    new Option("Unassigned", "unassigned"),
    new Option("All profiles", "all"),
  );
  picker.value = profile;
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

export function initStats() {
  $("#stats-profile").addEventListener("change", (event) => {
    profile = event.target.value;
    loadStats().catch((e) => toast(e.message));
  });

  $$("#period-filter button").forEach((b) =>
    b.addEventListener("click", () => {
      period = b.dataset.period;
      setPressed($$("#period-filter button"), (x) => x === b);
      loadStats().catch((e) => toast(e.message));
    })
  );

  $$("#stats-filter button").forEach((b) =>
    b.addEventListener("click", () => {
      direction = b.dataset.stats;
      setPressed($$("#stats-filter button"), (x) => x === b);
      loadStats().catch((e) => toast(e.message));
    })
  );
}
