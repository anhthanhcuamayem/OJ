import { adminLogin, deleteProblem, getAdminProblems, saveProblem, uploadTestArchive } from "../api.js";
import { difficultyBadge, emptyState, errorState, escapeHtml, icon, loadingState, setPageTitle } from "../ui.js";

let records = [];

export async function render(root) {
  setPageTitle("Admin");
  root.innerHTML = `
    <section class="page-heading"><div><h1>${icon("settings")}Admin panel</h1><p class="subtitle">Manage problem records and zipped test pairs.</p></div></section>
    <div id="admin-content"></div>`;
  showSignIn();

  function showSignIn(message = "") {
    root.querySelector("#admin-content").innerHTML = `<section class="panel" aria-labelledby="admin-signin-heading">
      <div class="panel-head"><h2 id="admin-signin-heading">Administrator sign-in</h2><span class="chip info">${icon("shield")}Password protected</span></div>
      <form class="panel-body" id="admin-login-form">
        <p class="subtitle">Enter the admin password configured by the service operator. The password is sent only to the same-origin API and is not stored in this page.</p>
        <div class="field"><label for="admin-password">Admin password</label><input class="input" type="password" id="admin-password" name="password" autocomplete="current-password" required></div>
        <div id="admin-login-message" role="status" aria-live="polite">${message ? `<div class="notice error" role="alert">${escapeHtml(message)}</div>` : ""}</div>
        <div class="actions"><button class="btn btn-primary" id="admin-login-button" type="submit">${icon("shield")}Sign in</button></div>
      </form></section>`;
    root.querySelector("#admin-login-form").addEventListener("submit", async event => {
      event.preventDefault();
      const button = root.querySelector("#admin-login-button");
      const password = root.querySelector("#admin-password").value;
      button.disabled = true;
      button.textContent = "Checking password…";
      try {
        const result = await adminLogin(password);
        await showDashboard();
      } catch (error) {
        showSignIn(error.status === 401 || error.status === 403 ? "That password was not accepted." : error.message || "Sign-in failed.");
        root.querySelector("#admin-password")?.focus();
      }
    });
  }

  async function showDashboard() {
    const target = root.querySelector("#admin-content");
    target.innerHTML = loadingState("Loading admin records");
    try {
      const result = await getAdminProblems();
      records = result.data;
      drawDashboard();
    } catch (error) {
      target.innerHTML = errorState(error, "Try again");
      target.querySelector("[data-retry]")?.addEventListener("click", showDashboard);
    }
  }

  function drawDashboard(message = "") {
    const selected = records.find(item => String(item.id) === String(root.querySelector("#problem-code")?.value)) || records[0] || {};
    const target = root.querySelector("#admin-content");
    target.innerHTML = `
      ${message ? `<div class="notice ${message.startsWith("Error:") ? "error" : "success"}" role="status">${escapeHtml(message.replace(/^Error:\s*/, ""))}</div>` : ""}
      <div class="two-column">
        <section class="panel" aria-labelledby="admin-records-heading">
          <div class="panel-head"><h2 id="admin-records-heading">Problem records</h2><span class="chip">${records.length} problems</span></div>
          <div id="admin-records">${records.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Code</th><th scope="col">Problem</th><th scope="col">Tests</th><th scope="col">Difficulty</th><th scope="col">State</th><th scope="col">Action</th></tr></thead><tbody>${records.map(record => `<tr><td><strong>${escapeHtml(record.id)}</strong></td><td>${escapeHtml(record.title)}</td><td>${escapeHtml(record.testCount ?? record.testsCount ?? "—")}</td><td>${difficultyBadge(record.difficulty)}</td><td><span class="chip ${record.published ? "published" : "draft"}">${record.published ? "Published" : "Draft"}</span></td><td><div class="actions"><button class="btn btn-secondary" type="button" data-edit="${escapeHtml(record.id)}">Edit</button><button class="btn btn-danger" type="button" data-delete="${escapeHtml(record.id)}" aria-label="Delete problem ${escapeHtml(record.id)}">Delete</button></div></td></tr>`).join("")}</tbody></table></div>` : emptyState("No problems found", "Create a problem to start a challenge set.")}</div>
        </section>
        <section class="panel" aria-labelledby="problem-editor-heading">
          <div class="panel-head"><h2 id="problem-editor-heading">Problem editor</h2><span class="chip info" id="edit-mode-label">New problem</span></div>
          <form class="panel-body" id="problem-form">
            <div class="grid-two">
              <div class="field"><label for="problem-code">Problem code</label><input class="input" id="problem-code" name="id" inputmode="numeric" value="${escapeHtml(selected.id || "")}" required></div>
              <div class="field"><label for="problem-title">Problem title</label><input class="input" id="problem-title" name="title" value="${escapeHtml(selected.title || "")}" required></div>
            </div>
            <div class="grid-two">
              <div class="field"><label for="time-limit">Time limit (ms)</label><input class="input" id="time-limit" name="timeLimitMs" type="number" min="50" max="10000" value="${escapeHtml(selected.timeLimitMs ?? 1000)}" required></div>
              <div class="field"><label for="memory-limit">Memory limit (MB)</label><input class="input" id="memory-limit" name="memoryLimitMb" type="number" min="16" max="1024" value="${escapeHtml(selected.memoryLimitMb ?? 256)}" required></div>
            </div>
            <div class="field"><label for="difficulty">Difficulty</label><select class="select" id="difficulty" name="difficulty">${["Easy", "Medium", "Hard"].map(level => `<option ${String(selected.difficulty || "Easy").toLowerCase() === level.toLowerCase() ? "selected" : ""}>${level}</option>`).join("")}</select></div>
            <div class="field"><label for="statement">Problem statement</label><textarea class="textarea" id="statement" name="statement" required>${escapeHtml(selected.statement || "")}</textarea></div>
            <div class="actions"><button class="btn btn-secondary" id="new-problem" type="button">${icon("file")}New problem</button><button class="btn btn-primary" type="submit">${icon("check")}Save problem</button></div>
          </form>
        </section>
      </div>
      <section class="panel" aria-labelledby="archive-title">
        <div class="panel-head"><h2 id="archive-title">Test archive</h2><span class="chip">Problem ${escapeHtml(selected.id || "—")}</span></div>
        <form class="panel-body" id="archive-form">
          <div class="field"><label for="test-archive">ZIP test archive</label><input class="input" type="file" id="test-archive" name="archive" accept=".zip,application/zip" required><span class="field-hint">Include paired numbered files, for example 1.in / 1.out through 3.in / 3.out.</span></div>
          <p class="subtitle">Selected problem: <strong id="archive-problem">${escapeHtml(selected.id || "Choose or create a problem")}</strong></p>
          <div class="actions"><button class="btn btn-primary" type="submit">${icon("upload")}Upload test archive</button></div>
        </form>
      </section>
      <div id="admin-feedback" role="status" aria-live="polite"></div>`;

    target.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => {
      const record = records.find(item => String(item.id) === button.dataset.edit);
      if (!record) return;
      const form = target.querySelector("#problem-form");
      for (const [key, value] of Object.entries({ id: record.id, title: record.title, timeLimitMs: record.timeLimitMs ?? 1000, memoryLimitMb: record.memoryLimitMb ?? 256, difficulty: record.difficulty || "Easy", statement: record.statement || "" })) {
        const input = form.elements.namedItem(key);
        if (input) input.value = value;
      }
      target.querySelector("#edit-mode-label").textContent = `Editing ${record.id}`;
      target.querySelector("#archive-problem").textContent = record.id;
      target.querySelector("#archive-title").nextElementSibling?.querySelector(".chip")?.replaceChildren(`Problem ${record.id}`);
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    }));

    target.querySelectorAll("[data-delete]").forEach(button => button.addEventListener("click", async () => {
      const record = records.find(item => String(item.id) === button.dataset.delete);
      if (!record || !confirm(`Delete problem ${record.id} · ${record.title}? Its test files will also be removed.`)) return;
      try {
        await deleteProblem(record.id);
        records = records.filter(item => String(item.id) !== String(record.id));
        drawDashboard("Problem deleted.");
      } catch (error) {
        drawDashboard(`Error: ${error.message || "Could not delete this problem."}`);
      }
    }));

    target.querySelector("#new-problem").addEventListener("click", () => {
      target.querySelector("#problem-form").reset();
      target.querySelector("#problem-form").elements.id.value = "";
      target.querySelector("#edit-mode-label").textContent = "New problem";
      target.querySelector("#archive-problem").textContent = "Choose or create a problem";
    });

    target.querySelector("#problem-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const payload = {
        id: String(form.get("id")).trim(),
        title: String(form.get("title")).trim(),
        statement: String(form.get("statement")).trim(),
        difficulty: form.get("difficulty"),
        timeLimitMs: Number(form.get("timeLimitMs")),
        memoryLimitMb: Number(form.get("memoryLimitMb"))
      };
      const editing = records.some(record => String(record.id) === String(payload.id));
      try {
        const result = await saveProblem(editing ? payload.id : null, payload);
        if (!editing) records.push(result.data);
        else records = records.map(record => String(record.id) === String(payload.id) ? { ...record, ...result.data } : record);
        drawDashboard("Problem saved.");
      } catch (error) {
        drawDashboard(`Error: ${error.message || "Could not save this problem."}`);
      }
    });

    target.querySelector("#archive-form").addEventListener("submit", async event => {
      event.preventDefault();
      const problemId = target.querySelector("#archive-problem").textContent;
      const file = target.querySelector("#test-archive").files[0];
      if (!records.some(record => String(record.id) === String(problemId))) {
        target.querySelector("#admin-feedback").innerHTML = `<div class="notice error" role="alert">Save or select a problem before uploading test cases.</div>`;
        return;
      }
      if (!file || !/\.zip$/i.test(file.name)) {
        target.querySelector("#admin-feedback").innerHTML = `<div class="notice error" role="alert">Choose a ZIP archive of paired .in and .out test files.</div>`;
        return;
      }
      try {
        const result = await uploadTestArchive(problemId, file);
        const count = result.data.testCount ?? "validated";
        records = records.map(record => String(record.id) === String(problemId) ? { ...record, testCount: count } : record);
        drawDashboard(`Uploaded ${count} test pairs.`);
      } catch (error) {
        target.querySelector("#admin-feedback").innerHTML = `<div class="notice error" role="alert">${escapeHtml(error.message || "Archive upload failed.")}</div>`;
      }
    });
  }
}
