const $ = selector => document.querySelector(selector);
const periods = document.querySelectorAll("[data-days]");
const metrics = document.querySelectorAll("[data-mode]");
const toggle = $("input[role=switch]");
const states = ["active", "idle", "locked"];
const colors = ["var(--accent)", "var(--idle)", "var(--locked)"];
const hour = 3600000;
let days = 1, offset = 0, mode = "foreground", request = 0;
let data, sites = [];

function node(parent, tag, text) {
  const child = document.createElement(tag);
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

function duration(ms) {
  if (!ms) return "0m";
  if (ms < 1000) return "<1s";
  if (ms < 60000) return Math.floor(ms / 1000) + "s";
  const minutes = Math.floor(ms / 60000);
  return [minutes >= 60 ? Math.floor(minutes / 60) + "h" : "", minutes % 60 ? minutes % 60 + "m" : ""]
    .filter(Boolean).join(" ");
}

function dateLabel(time, options = { month: "short", day: "numeric" }) {
  return new Date(time).toLocaleDateString("en-US", options);
}

function range() {
  const now = new Date();
  const day = delta => new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta).getTime();
  const start = day(1 - offset - days), end = day(1 - offset);
  const label = days === 1 ? (offset === 0 ? "Today, " : "") + dateLabel(start, {
    month: "short", day: "numeric", year: "numeric"
  }) : dateLabel(start) + " – " + dateLabel(end - 1, { month: "short", day: "numeric", year: "numeric" });
  // Use calendar boundaries for days and elapsed hours for DST transitions.
  const bins = [];
  if (days === 1) {
    for (let time = Math.ceil(start / hour) * hour; time < end; time += hour) {
      bins.push({ time, label: new Date(time).toLocaleTimeString("en-US", {
        hour: "numeric", minute: new Date(time).getMinutes() ? "2-digit" : undefined
      }) });
    }
  } else {
    for (let i = 0; i < days; i++) {
      const time = day(1 - offset - days + i);
      bins.push({ time, label: dateLabel(time) });
    }
  }
  return { start, end, label, bins };
}

async function read({ start, end, bins }) {
  const db = await openScreentime();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("totals");
      const store = transaction.objectStore("totals");
      const bounds = IDBKeyRange.bound([start], [end], false, true);
      const keys = store.getAllKeys(bounds);
      const values = store.getAll(bounds);
      transaction.onabort = () => reject(transaction.error);
      transaction.oncomplete = () => {
        const result = new Map();
        for (const button of metrics) {
          result.set(button.dataset.mode, {
            total: [0, 0, 0], series: bins.map(() => [0, 0, 0]), hosts: new Map()
          });
        }
        let index = 0;
        keys.result.forEach(([time, host, type, state], i) => {
          while (bins[index + 1]?.time <= time) index++;
          const group = result.get(type);
          const slot = states.indexOf(state);
          if (!group || slot < 0) return;
          if (!group.hosts.has(host)) group.hosts.set(host, [0, 0, 0]);
          const ms = values.result[i];
          group.total[slot] += ms;
          group.series[index][slot] += ms;
          group.hosts.get(host)[slot] += ms;
        });
        resolve(result);
      };
    });
  } finally {
    db.close();
  }
}

const sum = values => values.reduce((total, value) => total + value, 0);

function stack(parent, values, max, axis) {
  const total = sum(values);
  const bar = node(parent, "div");
  bar.className = "stack";
  bar.style[axis] = 100 * total / max + "%";
  values.forEach((value, i) => {
    const part = node(bar, "div");
    part.style.flex = value + " 0 0";
    part.style.background = colors[i];
  });
}

function showChart(group) {
  const chart = $("#chart");
  const legend = $("#legend");
  chart.replaceChildren();
  legend.replaceChildren();
  group.total.forEach((value, i) => {
    const label = node(legend, "div", ["Active", "Idle", "Locked"][i]);
    label.style.setProperty("--color", colors[i]);
    node(label, "b", duration(value));
  });
  const max = Math.max(...group.series.map(sum));
  chart.hidden = !max;
  $("#empty").hidden = Boolean(max);
  $("#empty").textContent = !toggle.checked
    ? "Collection is off. Turn it on above to start saving activity."
    : "No activity of this type in this period.";
  const hint = "Idle starts after 60 seconds without input, including while watching video.";
  $("#detail").textContent = hint;
  if (!max) return;
  const step = [1000, 5000, 15000, 30000, 60000, 300000, 600000, 900000, 1800000, hour, 2 * hour, 4 * hour, 6 * hour]
    .find(value => value * 4 >= max) ?? Math.ceil(max / (4 * hour)) * hour;
  for (let i = 0; i <= 4; i++) {
    const line = node(chart, "div");
    line.className = "grid";
    line.style.bottom = 25 * i + "%";
    node(line, "span", i ? duration(step * i) : "0");
  }
  const skip = days === 1 ? 3 : days === 7 ? 1 : 5;
  chart.className = days === 7 ? "daily" : "";
  group.series.forEach((values, i) => {
    const label = data.bins[i].label;
    const description = [label, duration(sum(values)) + " total",
      ...values.map((value, j) => duration(value) + " " + states[j])].join(" · ");
    const column = node(chart, "div");
    column.className = "column";
    column.tabIndex = 0;
    column.setAttribute("role", "img");
    column.setAttribute("aria-label", description);
    column.onmouseenter = column.onfocus = () => $("#detail").textContent = description;
    column.onmouseleave = column.onblur = () => $("#detail").textContent = hint;
    stack(column, values, step * 4, "height");
    if (i % skip === 0) node(column, "span", label);
  });
}

function showSites() {
  const body = $("tbody");
  const query = $("input[type=search]").value.trim().toLowerCase();
  body.replaceChildren();
  for (const [host, values] of sites) {
    if (!host.includes(query)) continue;
    const row = node(body, "tr");
    const name = node(row, "td", host);
    stack(name, values, sum(sites[0][1]), "width");
    for (const time of [...values, sum(values)]) node(row, "td", duration(time));
  }
  $("#no-sites").hidden = Boolean(body.children.length);
  $("#no-sites").textContent = query ? "No matching websites." : "No websites recorded for this selection.";
}

function render() {
  if (!data) return;
  for (const button of metrics) {
    const selected = button.dataset.mode === mode;
    button.setAttribute("aria-pressed", selected);
    button.querySelector("strong").textContent = duration(sum(data.groups.get(button.dataset.mode).total));
    if (selected) $("#title").textContent = button.querySelector("span").textContent +
      (days === 1 ? " by hour" : " by day");
  }
  const group = data.groups.get(mode);
  showChart(group);
  sites = [...group.hosts].sort((a, b) => sum(b[1]) - sum(a[1]) || a[0].localeCompare(b[0]));
  showSites();
}

async function refresh() {
  const id = ++request;
  const period = range();
  try {
    const groups = await read(period);
    if (id !== request) return;
    data = { ...period, groups };
    $("#error").hidden = true;
    $("#date").textContent = period.label;
    $("#next").disabled = offset === 0;
    $("#today").hidden = offset === 0;
    for (const button of periods) button.setAttribute("aria-pressed", Number(button.dataset.days) === days);
    render();
  } catch (error) {
    console.error(error);
    $("#error").hidden = false;
    $("#error").textContent = "Couldn’t load screentime. Reload this page to try again.";
  }
}

for (const button of periods) button.onclick = () => {
  days = Number(button.dataset.days);
  offset = 0;
  refresh();
};
for (const button of metrics) button.onclick = () => {
  mode = button.dataset.mode;
  render();
};
$("#prev").onclick = () => { offset += days; refresh(); };
$("#next").onclick = () => { offset = Math.max(0, offset - days); refresh(); };
$("#today").onclick = () => { offset = 0; refresh(); };
$("input[type=search]").oninput = showSites;
toggle.onchange = async () => {
  try {
    await ttweaks.storage.local.set({ "screentime.enabled": toggle.checked });
  } catch {
    toggle.checked = !toggle.checked;
    $("#error").hidden = false;
    $("#error").textContent = "Couldn’t save the collection setting.";
  }
};
ttweaks.observe("screentime", ({ enabled }) => {
  toggle.checked = enabled;
  toggle.disabled = false;
  refresh();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 60000);
