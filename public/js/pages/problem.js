import { getProblem, normalizeProblem, normalizeSubmission, submitCode } from "../api.js";
import { mountEditor, loadEditorAssets } from "../editor.js";
import { difficultyBadge, emptyState, errorState, escapeHtml, icon, loadingState, setPageTitle } from "../ui.js";

function safeStatement(statement) {
  return String(statement || "No statement has been added yet.")
    .split(/\n{2,}/)
    .map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function renderSamples(samples) {
  if (!samples.length) return emptyState("No examples available", "Sample input and output will appear here when provided.");
  return `<div class="table-wrap"><table><thead><tr><th scope="col">Input</th><th scope="col">Output</th></tr></thead><tbody>${samples.map(sample => `<tr><td><code class="example-code">${escapeHtml(sample.input ?? "")}</code></td><td><code class="example-code">${escapeHtml(sample.output ?? "")}</code></td></tr>`).join("")}</tbody></table></div>`;
}

export async function render(root) {
  const id = decodeURIComponent(location.pathname.match(/\/problems\/([^/]+)/)?.[1] || new URLSearchParams(location.search).get("id") || "1000");
  setPageTitle(`${id} · Problem`);
  root.innerHTML = loadingState("Loading problem");
  const editorAssetsReady = loadEditorAssets();
  try {
    const result = await getProblem(id);
    const problem = normalizeProblem(result.data);
    if (!problem.id) throw new Error(`Problem ${id} could not be found.`);
    root.innerHTML = `
      <section class="page-heading">
        <div><h1>${escapeHtml(problem.id)} · ${escapeHtml(problem.title)}</h1><p class="subtitle">${difficultyBadge(problem.difficulty)} <span>Problem statement and submission workspace</span></p></div>
        <a class="btn btn-secondary" href="/submissions">${icon("activity")}View submissions</a>
      </section>
      <div class="two-column">
        <section class="panel" aria-labelledby="statement-title">
          <div class="panel-head"><h2 id="statement-title">Statement</h2><span class="chip info">Problem ${escapeHtml(problem.id)}</span></div>
          <div class="panel-body"><article class="statement" id="problem-statement">${safeStatement(problem.statement || problem.description)}</article>
            <div class="grid-two"><div class="stat"><span class="stat-label">Time limit</span><span class="stat-value">${Number(problem.timeLimitMs) / 1000} s</span></div><div class="stat"><span class="stat-label">Memory limit</span><span class="stat-value">${escapeHtml(problem.memoryLimitMb)} MB</span></div></div>
          </div>
        </section>
        <aside class="panel" aria-labelledby="quick-info-title">
          <div class="panel-head"><h2 id="quick-info-title">At a glance</h2></div>
          <div class="panel-body"><div><span class="field-label">Difficulty</span><p>${difficultyBadge(problem.difficulty)}</p></div><div><span class="field-label">Languages</span><p class="subtitle">C++17 · Python 3</p></div><div><span class="field-label">Solved</span><p class="subtitle">${escapeHtml(problem.solvedCount)} accepted solutions</p></div></div>
        </aside>
      </div>
      ${Array.isArray(problem.samples) && problem.samples.length ? `<section class="panel" aria-labelledby="examples-title"><div class="panel-head"><h2 id="examples-title">Examples</h2></div>${renderSamples(problem.samples)}</section>` : ""}
      <section class="panel" aria-labelledby="submit-title">
        <div class="panel-head"><h2 id="submit-title">Submit code</h2><span class="chip">Problem ${escapeHtml(problem.id)}</span></div>
        <form class="panel-body" id="submit-form">
          <div class="field"><label for="language">Language</label><select class="select" id="language" name="language"><option value="cpp17">C++17</option><option value="python3">Python 3</option></select></div>
          <div class="field"><label for="source">Source code</label><div class="editor-host"><textarea id="source" name="source" spellcheck="false" aria-label="Source code editor"></textarea></div><span class="field-hint">C++17 and Python 3 are supported. CodeMirror enhances editing when its CDN is available.</span></div>
          <div id="submit-message" role="status" aria-live="polite"></div>
          <div class="actions"><button class="btn btn-primary" type="submit" id="submit-button">${icon("play")}Submit code</button></div>
        </form>
      </section>`;
    if (window.renderMathInElement) {
      window.renderMathInElement(root.querySelector("#problem-statement"), { delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }], throwOnError: false });
    } else {
      const katex = document.createElement("script");
      katex.src = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js";
      katex.onload = () => {
        const auto = document.createElement("script");
        auto.src = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js";
        auto.onload = () => window.renderMathInElement?.(root.querySelector("#problem-statement"), { delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }], throwOnError: false });
        document.head.append(auto);
      };
      document.head.append(katex);
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css";
      document.head.append(style);
    }

    const editor = mountEditor(root.querySelector("#source").parentElement, root.querySelector("#language"));
    editorAssetsReady.then(ready => {
      if (ready && root.isConnected) editor.upgrade();
    });
    root.querySelector("#submit-form").addEventListener("submit", async event => {
      event.preventDefault();
      const button = root.querySelector("#submit-button");
      const message = root.querySelector("#submit-message");
      const language = root.querySelector("#language").value;
      const source = editor.getValue().trim();
      if (!source) {
        message.innerHTML = `<div class="notice error" role="alert">Add source code before submitting.</div>`;
        editor.focus();
        return;
      }
      button.disabled = true;
      button.textContent = "Submitting…";
      message.innerHTML = "";
      try {
        const response = await submitCode({ problemId: String(problem.id), language, source });
        const submission = normalizeSubmission(response.data.submission || response.data);
        message.innerHTML = `<div class="notice success" role="status">${icon("check")}<span>Submission #${escapeHtml(submission.id)} queued as ${escapeHtml(submission.status)}. <a href="/submissions">Track its verdict</a>.</span></div>`;
      } catch (error) {
        message.innerHTML = `<div class="notice error" role="alert">${escapeHtml(error.message || "Submission could not be sent.")}</div>`;
      } finally {
        button.disabled = false;
        button.innerHTML = `${icon("play")}Submit code`;
      }
    });
  } catch (error) {
    root.innerHTML = errorState(error, "Reload problem");
    root.querySelector("[data-retry]")?.addEventListener("click", () => render(root));
  }
}
