"use strict";

const login = "Shubham142856";
const account = "https://github.com/" + login;
const timelineProjects = new Map([
  ["vigil-rover-x-neuroai", "Connectome-informed rover navigation"],
  ["knowledge-intelligence-assistant", "Neural memory and hybrid retrieval"],
  ["multimodal-adaptive-voice-agent", "Adaptive voice agents"],
  ["Neural-behavior-predictor", "Reward-guided behavior prediction"],
  ["macro-strategy-pipeline", "ML for macro strategy selection"]
]);
const get = id => document.getElementById(id);
const fmt = new Intl.NumberFormat("en");
const dateFormat = new Intl.DateTimeFormat("en", {day:"numeric", month:"short", year:"numeric", timeZone:"UTC"});
const monthFormat = new Intl.DateTimeFormat("en", {month:"short", year:"numeric", timeZone:"UTC"});
let repos = [];
let limit = 6;
let snapshotDate;
let lastLive;

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function repoLink(repo) {
  const link = element("a");
  link.href = account + "/" + encodeURIComponent(repo.name);
  return link;
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const next = theme === "dark" ? "light" : "dark";
  get("theme").title = "Switch to " + next + " mode";
  get("theme").setAttribute("aria-label", get("theme").title);
  get("theme").querySelector("use").setAttribute("href", next === "light" ? "#i-sun" : "#i-moon");
}
try { setTheme(localStorage.getItem("research-theme") === "light" ? "light" : "dark"); } catch { setTheme("dark"); }
get("theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(next);
  try { localStorage.setItem("research-theme", next); } catch { /* Theme still applies for this visit. */ }
});

function frequencies(items) {
  const result = new Map();
  for (const item of items) result.set(item, (result.get(item) || 0) + 1);
  return [...result.entries()].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function renderAnalytics() {
  const originals = repos.filter(repo => !repo.fork);
  const namedLanguages = repos.map(repo => repo.language).filter(Boolean);
  get("metric-repos").textContent = fmt.format(repos.length);
  get("metric-original").textContent = fmt.format(originals.length);
  get("metric-stars").textContent = fmt.format(repos.reduce((total,r) => total + r.stargazers_count, 0));
  get("metric-languages").textContent = fmt.format(new Set(namedLanguages).size);

  const distribution = get("distribution");
  distribution.replaceChildren();
  for (const [language, n] of frequencies(originals.map(repo => repo.language || "Unspecified"))) {
    const row = element("div", "dist");
    const label = element("div", "dist-label");
    label.append(element("span", "", language), element("span", "dist-value", n + " / " + originals.length));
    const track = element("div", "track");
    const bar = element("span");
    bar.style.width = (100 * n / originals.length) + "%";
    track.append(bar);
    row.append(label, track);
    distribution.append(row);
  }
  const timeline = get("timeline");
  timeline.replaceChildren();
  for (const repo of originals.filter(r => timelineProjects.has(r.name)).sort((a,b) => b.created_at.localeCompare(a.created_at))) {
    const item = element("li");
    const date = element("time", "", dateFormat.format(new Date(repo.created_at)));
    date.dateTime = repo.created_at;
    const link = repoLink(repo);
    link.textContent = timelineProjects.get(repo.name);
    item.append(date, link);
    timeline.append(item);
  }
}

function renderMonths(days) {
  const totals = new Map();
  for (const day of days) {
    const month = day.date.slice(0,7);
    totals.set(month, (totals.get(month) || 0) + day.count);
  }
  get("months").replaceChildren(...[...totals].map(([month,total]) =>
    element("span", "", monthFormat.format(new Date(month + "-01T00:00:00Z")) + " · " + fmt.format(total))
  ));
}

function renderExplorer() {
  const query = get("search").value.trim().toLowerCase();
  const kind = get("kind").value;
  const lang = get("lang").value;
  const sort = get("sort").value;
  const filtered = repos.filter(repo => {
    const text = [repo.name, repo.description, repo.language, ...(repo.topics || [])].join(" ").toLowerCase();
    return text.includes(query) && (kind === "all" || repo.fork === (kind === "fork")) &&
      (!lang || (repo.language || "Unspecified") === lang);
  });
  const byName = (a,b) => a.name.localeCompare(b.name);
  filtered.sort((a,b) => {
    if (sort === "stars") return b.stargazers_count - a.stargazers_count || byName(a,b);
    if (sort === "recent") return (b.pushed_at || "").localeCompare(a.pushed_at || "") || byName(a,b);
    return byName(a,b);
  });
  const shown = filtered.slice(0,limit);
  get("count").textContent = "Showing " + shown.length + " of " + filtered.length + " matching repositories";
  get("reset").hidden = !(query || lang || kind !== "all" || sort !== "recent");
  get("more").hidden = shown.length >= filtered.length;
  const nodes = shown.map(repo => {
    const link = repoLink(repo);
    link.className = "repo";
    link.append(element("h3", "repo-title", repo.name));
    link.append(element("p", "", repo.description || "No description provided on GitHub."));
    const meta = [repo.fork ? "Fork" : "Original", repo.language || "Unspecified language",
      "★ " + fmt.format(repo.stargazers_count), fmt.format(repo.forks_count) + (repo.forks_count === 1 ? " fork" : " forks")];
    if (repo.archived) meta.push("Archived");
    link.append(element("div", "repo-meta", meta.join(" · ")));
    return link;
  });
  if (!shown.length) nodes.push(element("p", "", "No repositories match these filters."));
  get("results").replaceChildren(...nodes);
}

function setRepositories(items) {
  repos = items;
  const select = get("lang");
  const previous = select.value;
  const languages = [...new Set(repos.map(r => r.language || "Unspecified"))].sort();
  select.replaceChildren(new Option("All languages", ""), ...languages.map(l => new Option(l,l)));
  select.value = languages.includes(previous) ? previous : "";
  renderExplorer();
  renderAnalytics();
}

for (const id of ["search","kind","lang","sort"]) {
  get(id).addEventListener(id === "search" ? "input" : "change", () => { limit = 6; renderExplorer(); });
}
get("reset").addEventListener("click", () => {
  get("search").value = "";
  get("kind").value = "all";
  get("lang").value = "";
  get("sort").value = "recent";
  limit = 6;
  renderExplorer();
  get("search").focus();
});
get("more").addEventListener("click", () => {
  const firstNew = limit;
  limit += 6;
  renderExplorer();
  get("results").children[firstNew]?.focus();
});

async function fetchJSON(url) {
  const response = await fetch(url, {signal:AbortSignal.timeout(12000), cache:"no-cache"});
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

async function refresh() {
  get("refresh").disabled = true;
  const api = "https://api.github.com/users/" + login;
  try {
    const [profile, first] = await Promise.all([fetchJSON(api), fetchJSON(api + "/repos?type=owner&per_page=100&page=1")]);
    let batch = first;
    let page = 1;
    const all = [...first];
    while (batch.length === 100) {
      batch = await fetchJSON(api + "/repos?type=owner&per_page=100&page=" + (++page));
      all.push(...batch);
    }
    if (all.length !== profile.public_repos || new Set(all.map(r => r.name)).size !== all.length ||
        all.some(r => r.private !== false || r.owner.login !== login)) throw new Error("Incomplete response");
    setRepositories(all);
    lastLive = new Date();
    get("source").textContent = "Repositories synced with GitHub · " + lastLive.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
  } catch {
    const saved = lastLive || snapshotDate;
    get("source").textContent = saved
      ? "Live refresh unavailable. Showing repository data from " + dateFormat.format(saved) + "."
      : "GitHub data unavailable. Use Refresh to retry.";
    if (!saved) get("count").textContent = "Repository list unavailable.";
  } finally {
    get("refresh").disabled = false;
  }
}

async function start() {
  get("refresh").disabled = true;
  try {
    const snapshot = await fetchJSON("data/github.json");
    setRepositories(snapshot.repos);
    renderMonths(snapshot.contributions.days);
    snapshotDate = new Date(snapshot.updated_at);
    get("source").textContent = "Saved repository data · " + dateFormat.format(snapshotDate);
  } catch {
    get("months").textContent = "Monthly breakdown unavailable.";
  }
  await refresh();
}
get("refresh").addEventListener("click", refresh);
function highlightNav() {
  let anchor = "overview";
  for (const id of ["projects","activity"]) {
    if (get(id).getBoundingClientRect().top < innerHeight * 0.45) anchor = id;
  }
  document.querySelectorAll("nav a").forEach(a => {
    if (a.hash === "#" + anchor) a.setAttribute("aria-current", "location");
    else a.removeAttribute("aria-current");
  });
}
addEventListener("scroll", highlightNav, {passive:true});
highlightNav();
start();
