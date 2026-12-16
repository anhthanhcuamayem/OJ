import { getRanklist } from "../api.js";
import { emptyState, errorState, escapeHtml, icon, loadingState, setPageTitle } from "../ui.js";

export async function render(root) {
  setPageTitle("Ranklist");
  root.innerHTML = `
    <section class="page-heading"><div><h1>${icon("trophy")}Ranklist</h1><p class="subtitle">A snapshot of the top problem solvers, ranked by points and total runtime.</p></div><span class="chip info">All-time</span></section>
    <section class="panel" aria-labelledby="ranklist-heading"><div class="panel-head"><h2 id="ranklist-heading">All-time leaderboard</h2><span class="chip" id="ranklist-count">Loading</span></div><div id="ranklist-table">${loadingState("Loading ranklist")}</div></section>`;

  async function load() {
    const target = root.querySelector("#ranklist-table");
    target.innerHTML = loadingState("Loading ranklist");
    try {
      const result = await getRanklist();
      const entries = result.data;
      root.querySelector("#ranklist-count").textContent = `${entries.length} ${entries.length === 1 ? "participant" : "participants"}`;
      if (!entries.length) {
        target.innerHTML = emptyState("The leaderboard is waiting", "Solve a problem to be included in the all-time standings.");
        return;
      }
      target.innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">Rank</th><th scope="col">Handle</th><th scope="col">Solved</th><th scope="col">Points</th><th scope="col">Total runtime</th></tr></thead><tbody>${entries.map((entry, index) => {
        const rank = entry.rank ?? index + 1;
        const runtime = entry.totalRuntimeMs ?? entry.totalRuntime ?? entry.runtimeMs ?? 0;
        return `<tr><td><span class="chip ${Number(rank) === 1 ? "medium" : ""}">${escapeHtml(rank)}</span></td><td><strong>${escapeHtml(entry.handle || entry.username || "Anonymous")}</strong></td><td>${escapeHtml(entry.solved ?? entry.solvedCount ?? 0)}</td><td><strong>${escapeHtml(entry.points ?? entry.score ?? 0)}</strong></td><td>${escapeHtml(runtime)} ms</td></tr>`;
      }).join("")}</tbody></table></div>`;
    } catch (error) {
      target.innerHTML = errorState(error);
      target.querySelector("[data-retry]")?.addEventListener("click", load);
      root.querySelector("#ranklist-count").textContent = "Unavailable";
    }
  }
  await load();
}
