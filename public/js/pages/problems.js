import { getProblems, normalizeProblem } from "../api.js";
import { difficultyBadge, emptyState, errorState, escapeHtml, icon, loadingState, setPageTitle } from "../ui.js";

export async function render(root) {
  setPageTitle("Problems");
  root.innerHTML = `
    <section class="page-heading">
      <div><h1>${icon("list")}Problems</h1><p class="subtitle">Browse the available challenge set and jump into a problem.</p></div>
      <a class="btn btn-primary" href="/problems/1000">${icon("arrow")}Open problem</a>
    </section>
    <section class="panel" aria-labelledby="problem-list-heading">
      <div class="panel-head"><h2 id="problem-list-heading">Problem set</h2><span class="chip" id="problem-count">Loading</span></div>
      <div id="problem-table">${loadingState("Loading problems")}</div>
    </section>`;

  async function load() {
    const target = root.querySelector("#problem-table");
    target.innerHTML = loadingState("Loading problems");
    try {
      const result = await getProblems();
      const problems = result.data.map(normalizeProblem);
      root.querySelector("#problem-count").textContent = `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`;
      if (!problems.length) {
        target.innerHTML = emptyState("No problems yet", "New challenges will appear here when they are published.");
        return;
      }
      target.innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Code</th><th scope="col">Problem</th><th scope="col">Difficulty</th><th scope="col">Limits</th><th scope="col">Solved</th><th scope="col">Action</th></tr></thead><tbody>
        ${problems.map(problem => `<tr><td><strong>${escapeHtml(problem.id)}</strong></td><td><a class="subtle-link" href="/problems/${encodeURIComponent(problem.id)}">${escapeHtml(problem.title)}</a></td><td>${difficultyBadge(problem.difficulty)}</td><td>${Number(problem.timeLimitMs) / 1000} s / ${escapeHtml(problem.memoryLimitMb)} MB</td><td>${escapeHtml(problem.solvedCount)} solved</td><td><a class="btn btn-secondary" href="/problems/${encodeURIComponent(problem.id)}">${icon("arrow")}Open</a></td></tr>`).join("")}
      </tbody></table></div>`;
    } catch (error) {
      target.innerHTML = errorState(error);
      target.querySelector("[data-retry]")?.addEventListener("click", load);
      root.querySelector("#problem-count").textContent = "Unavailable";
    }
  }
  await load();
}
