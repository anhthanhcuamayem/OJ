import { getSubmission, getSubmissions, normalizeSubmission } from "../api.js";
import { emptyState, errorState, escapeHtml, icon, loadingState, setPageTitle, verdictBadge } from "../ui.js";

function progressText(item) {
  if (String(item.status).toLowerCase() !== "running") return "";
  const current = item.currentTest ?? item.testNumber;
  const total = item.totalTests ?? item.testCount;
  return current && total ? ` · test ${current}/${total}` : "";
}

export async function render(root) {
  setPageTitle("Submissions");
  root.innerHTML = `
    <section class="page-heading"><div><h1>${icon("activity")}Submissions</h1><p class="subtitle">Recent judge activity, live progress, and per-test timings.</p></div><button class="btn btn-secondary" id="refresh-list" type="button">${icon("refresh")}Refresh</button></section>
    <div class="tabs" role="tablist" aria-label="Submission filters"><button class="tab" type="button" role="tab" aria-selected="true" data-filter="all">All submissions</button><button class="tab" type="button" role="tab" aria-selected="false" data-filter="running">Running</button><button class="tab" type="button" role="tab" aria-selected="false" data-filter="completed">Completed</button></div>
    <div class="two-column">
      <section class="panel" aria-labelledby="submission-table-heading"><div class="panel-head"><h2 id="submission-table-heading">Recent submissions</h2><span class="chip" id="submission-count">Loading</span></div><div id="submission-table">${loadingState("Loading submissions")}</div></section>
      <aside class="panel" aria-labelledby="test-progress-heading"><div class="panel-head"><h2 id="test-progress-heading">Test progress</h2><span class="chip info" id="detail-state">Select a row</span></div><div class="panel-body" id="submission-detail">${emptyState("No submission selected", "Choose a submission to inspect its test results.")}</div></aside>
    </div>`;
  let submissions = [];
  let filter = "all";
  let selectedId = null;
  let pollTimer = null;
  const table = root.querySelector("#submission-table");

  async function load() {
    table.innerHTML = loadingState("Loading submissions");
    try {
      const result = await getSubmissions({ limit: 50 });
      submissions = result.data.map(normalizeSubmission);
      drawTable();
      if (selectedId) await selectSubmission(selectedId, false);
    } catch (error) {
      table.innerHTML = errorState(error);
      table.querySelector("[data-retry]")?.addEventListener("click", load);
      root.querySelector("#submission-count").textContent = "Unavailable";
    }
  }

  function drawTable() {
    const shown = submissions.filter(item => filter === "all" || (filter === "running" ? String(item.status).toLowerCase() === "running" : !["running", "pending"].includes(String(item.status).toLowerCase())));
    root.querySelector("#submission-count").textContent = `${shown.length} ${shown.length === 1 ? "record" : "records"}`;
    if (!shown.length) {
      table.innerHTML = emptyState(filter === "all" ? "No submissions yet" : `No ${filter} submissions`, "New submissions will appear here once sent to the judge.");
      return;
    }
    table.innerHTML = `<div class="table-wrap"><table><thead><tr><th scope="col">ID</th><th scope="col">Problem</th><th scope="col">Language</th><th scope="col">Verdict / progress</th><th scope="col">Runtime</th></tr></thead><tbody>${shown.map(item => `<tr><td><button class="subtle-link code" data-submission-id="${escapeHtml(item.id)}" type="button">#${escapeHtml(item.id)}</button></td><td>${escapeHtml(item.problemId)} · ${escapeHtml(item.problemTitle || "Problem")}</td><td>${escapeHtml(item.language)}</td><td>${verdictBadge(item.verdict)}${escapeHtml(progressText(item))}</td><td>${item.runtimeMs == null ? "—" : `${escapeHtml(item.runtimeMs)} ms`}</td></tr>`).join("")}</tbody></table></div>`;
    table.querySelectorAll("[data-submission-id]").forEach(button => button.addEventListener("click", () => selectSubmission(button.dataset.submissionId)));
  }

  async function selectSubmission(id, updateSelection = true) {
    if (updateSelection) selectedId = id;
    const detail = root.querySelector("#submission-detail");
    root.querySelector("#detail-state").textContent = "Loading";
    detail.innerHTML = loadingState("Loading test results");
    try {
      const response = await getSubmission(id);
      const submission = normalizeSubmission(response.data.submission);
      const tests = response.data.tests || submission.tests || [];
      const rowIndex = submissions.findIndex(item => String(item.id) === String(id));
      if (rowIndex >= 0) {
        submissions[rowIndex] = { ...submissions[rowIndex], ...submission };
        drawTable();
      }
      root.querySelector("#detail-state").textContent = submission.verdict;
      const passed = tests.filter(test => String(test.verdict || test.status).toUpperCase() === "AC").length;
      const running = tests.filter(test => String(test.verdict || test.status).toLowerCase() === "running").length;
      const total = submission.totalTests ?? submission.testCount ?? tests.length;
      detail.innerHTML = `<p class="subtitle">Submission #${escapeHtml(submission.id)} · ${escapeHtml(submission.problemTitle || `Problem ${submission.problemId}`)}</p>
        <div class="grid-three"><div class="stat"><span class="stat-label">Passed</span><span class="stat-value">${passed}</span></div><div class="stat"><span class="stat-label">Running</span><span class="stat-value">${running}</span></div><div class="stat"><span class="stat-label">Pending</span><span class="stat-value">${Math.max(0, Number(total) - passed - running)}</span></div></div>
        ${tests.length ? `<div class="test-list" aria-label="Per-test results">${tests.map((test, index) => `<div class="test-result"><span>Test ${escapeHtml(test.testIndex ?? index + 1)}</span><span>${verdictBadge(test.verdict || "Pending")} <span class="chip">${escapeHtml(test.elapsedMs ?? "—")} ms</span></span></div>`).join("")}</div>` : emptyState("Waiting for judge", "Test timings will appear as the FIFO worker processes this submission.")}
        ${submission.compileOutput ? `<details><summary>Compiler diagnostics</summary><pre class="code">${escapeHtml(submission.compileOutput)}</pre></details>` : ""}`;
      if (["pending", "running"].includes(String(submission.status).toLowerCase())) {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(() => selectSubmission(id, false), 1800);
      }
    } catch (error) {
      root.querySelector("#detail-state").textContent = "Unavailable";
      detail.innerHTML = errorState(error, null);
    }
  }

  root.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
    filter = button.dataset.filter;
    root.querySelectorAll("[data-filter]").forEach(tab => tab.setAttribute("aria-selected", String(tab === button)));
    drawTable();
  }));
  root.querySelector("#refresh-list").addEventListener("click", load);
  await load();
}
