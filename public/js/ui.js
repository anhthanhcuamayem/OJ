export const icons = {
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-13-4 16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  list: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h5M8 17h7"/>',
  file: '<path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h6M9 13h6m-6 4h6"/>',
  activity: '<path d="M4 19V9m6 10V5m6 14v-7m6 7H2"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5v2a4 4 0 0 0 4 4m7-6h3v2a4 4 0 0 1-4 4m-3 1v4m-4 2h8m-7-2h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.6V20a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L7.6 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H6v-2.6h.4a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L7.6 8l1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2H15V5a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 8l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2V14H21a1.7 1.7 0 0 0-1.6 1Z"/>',
  moon: '<path d="M20.9 13A8.5 8.5 0 0 1 11 3.1 8.5 8.5 0 1 0 20.9 13Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  refresh: '<path d="M20 6v5h-5M4 18v-5h5"/><path d="M6.1 9A7 7 0 0 1 18 6l2 5m-2.1 4A7 7 0 0 1 6 18l-2-5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  upload: '<path d="M12 3v12m-5-7 5-5 5 5M5 20h14"/>',
  play: '<path d="m7 4 13 8-13 8V4Z"/>',
  shield: '<path d="M12 3 19 6v5c0 4.5-2.8 7.8-7 10-4.2-2.2-7-5.5-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
  warning: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4v.01"/>'
};

export function icon(name, extraClass = "") {
  return `<svg ${extraClass ? `class="${extraClass}"` : ""} viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.file}</svg>`;
}

export function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function panel(title, body, options = {}) {
  return `<section class="panel"${options.label ? ` aria-label="${escapeHtml(options.label)}"` : ""}>
    <div class="panel-head"><h2>${title}</h2>${options.trailing || ""}</div>${body}
  </section>`;
}

export function loadingState(label = "Loading data") {
  return `<div class="loading" role="status" aria-label="${escapeHtml(label)}" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
}

export function errorState(error, retry = "Try again") {
  return `<div class="error-state" role="alert"><strong>Could not load this view.</strong><p>${escapeHtml(error?.message || "The service is temporarily unavailable.")}</p>${retry ? `<button class="btn btn-secondary" data-retry type="button">${escapeHtml(retry)}</button>` : ""}</div>`;
}

export function emptyState(title, message) {
  return `<div class="empty-state"><span class="empty-icon">${icon("file")}</span><strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span></div>`;
}

export function verdictBadge(value) {
  const original = String(value || "Pending");
  const normalized = original.toUpperCase();
  const classes = {
    AC: "verdict-ac", WA: "verdict-wa", TLE: "verdict-tle", MLE: "verdict-mle",
    RTE: "verdict-rte", CE: "verdict-ce", PENDING: "verdict-pending",
    RUNNING: "verdict-running", PASSED: "verdict-passed", ERROR: "verdict-error"
  };
  return `<span class="chip ${classes[normalized] || "verdict-pending"}">${escapeHtml(original)}</span>`;
}

export function difficultyBadge(value) {
  const level = String(value || "Easy");
  const slug = level.toLowerCase();
  return `<span class="chip ${["easy", "medium", "hard"].includes(slug) ? slug : ""}">${escapeHtml(level)}</span>`;
}

export function setPageTitle(title) {
  document.title = `${title} · OJ Mini`;
}
