import { escapeHtml, icon } from "./ui.js";

const app = document.querySelector("#app");
const routes = [
  { key: "problems", label: "Problems", href: "/", glyph: "list" },
  { key: "problem", label: "Problem 1000", href: "/problems/1000", glyph: "file" },
  { key: "submissions", label: "Submissions", href: "/submissions", glyph: "activity" },
  { key: "ranklist", label: "Ranklist", href: "/ranklist", glyph: "trophy" },
  { key: "admin", label: "Admin", href: "/admin", glyph: "settings" }
];

function routeForLocation() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (/^\/problems\/\d+$/.test(path) || path === "/problem.html") return "problem";
  if (path === "/submissions" || path === "/submissions.html") return "submissions";
  if (path === "/ranklist" || path === "/ranklist.html") return "ranklist";
  if (path === "/admin" || path === "/admin.html") return "admin";
  return "problems";
}

function renderShell(active) {
  app.innerHTML = `
    <div class="app-shell">
      <header class="site-header">
        <a class="brand" href="/" aria-label="OJ Mini home">
          <span class="brand-mark" aria-hidden="true">${icon("code")}</span><span>OJ Mini</span>
        </a>
        <div class="header-right">
          <span class="header-note">${icon("clock")} Contest console</span>
          <button class="theme-toggle" id="theme-toggle" type="button" aria-label="Switch to dark theme">${icon("moon")}<span>Theme</span></button>
        </div>
      </header>
      <nav class="nav-bar" aria-label="Primary navigation">
        ${routes.map(route => `<a class="nav-link" href="${route.href}" ${route.key === active || (active === "problem" && route.key === "problem") ? 'aria-current="page"' : ""}>${icon(route.glyph)}<span>${route.label}</span></a>`).join("")}
      </nav>
      <main class="main" id="page-content" tabindex="-1" aria-live="polite">
        <div class="loading" role="status" aria-label="Loading page"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
      </main>
      <footer class="site-footer"><span>OJ Mini · Compact contest console</span><span>Sequential FIFO judge</span></footer>
    </div>`;
  const root = document.documentElement;
  let stored = null;
  try { stored = localStorage.getItem("oj-mini-theme"); } catch { /* Storage may be disabled. */ }
  const theme = stored || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.dataset.theme = theme;
  const themeButton = document.querySelector("#theme-toggle");
  const updateThemeButton = () => {
    const dark = root.dataset.theme === "dark";
    themeButton.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    themeButton.innerHTML = `${icon(dark ? "sun" : "moon")}<span>${dark ? "Light" : "Dark"}</span>`;
  };
  updateThemeButton();
  themeButton.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("oj-mini-theme", root.dataset.theme); } catch { /* Keep the toggle usable without storage. */ }
    updateThemeButton();
  });
}

const page = routeForLocation();
renderShell(page);
document.title = `${page === "problem" ? "Problem" : page === "problems" ? "Problems" : page[0].toUpperCase() + page.slice(1)} · OJ Mini`;
const pageModules = {
  problems: () => import("./pages/problems.js"),
  problem: () => import("./pages/problem.js"),
  submissions: () => import("./pages/submissions.js"),
  ranklist: () => import("./pages/ranklist.js"),
  admin: () => import("./pages/admin.js")
};

try {
  const module = await pageModules[page]();
  await module.render(document.querySelector("#page-content"));
} catch (error) {
  document.querySelector("#page-content").innerHTML = `<section class="error-state" role="alert"><strong>Page unavailable.</strong><p>${escapeHtml(error.message || "An unexpected error occurred.")}</p><button class="btn btn-secondary" type="button" onclick="location.reload()">Reload page</button></section>`;
}
