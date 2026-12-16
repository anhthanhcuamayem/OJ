async function request(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.error === "string"
      ? data.error
      : data.error?.message || data.message || `Request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.code = data.error?.code;
    throw error;
  }
  return data;
}

export async function getProblems() {
  const data = await request("/api/problems");
  return { data: data.problems };
}

export async function getProblem(id) {
  const data = await request(`/api/problems/${encodeURIComponent(id)}`);
  return { data: data.problem };
}

export async function submitCode(payload) {
  const data = await request("/api/submissions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return { data };
}

export async function getSubmissions({ limit = 50, problemId = "" } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (problemId) query.set("problemId", problemId);
  const data = await request(`/api/submissions?${query}`);
  return { data: data.submissions };
}

export async function getSubmission(id) {
  const data = await request(`/api/submissions/${encodeURIComponent(id)}`);
  return { data };
}

export async function getRanklist() {
  const data = await request("/api/ranklist");
  return { data: data.entries };
}

export async function adminLogin(password) {
  const data = await request("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  return { data };
}

export async function getAdminProblems() {
  const data = await request("/api/admin/problems");
  return { data: data.problems };
}

export async function saveProblem(id, payload) {
  const data = await request(id
    ? `/api/admin/problems/${encodeURIComponent(id)}`
    : "/api/admin/problems", {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return { data: data.problem };
}

export async function deleteProblem(id) {
  const data = await request(`/api/admin/problems/${encodeURIComponent(id)}`, { method: "DELETE" });
  return { data };
}

export async function uploadTestArchive(id, file) {
  const body = new FormData();
  body.append("file", file);
  const data = await request(`/api/admin/problems/${encodeURIComponent(id)}/testcases`, {
    method: "POST",
    body
  });
  return { data };
}

export function normalizeProblem(problem = {}) {
  return {
    ...problem,
    id: problem.id ?? "",
    title: problem.title || "Untitled problem",
    difficulty: problem.difficulty || "Easy",
    timeLimitMs: problem.timeLimitMs ?? 1000,
    memoryLimitMb: problem.memoryLimitMb ?? 256,
    solvedCount: problem.solvedCount ?? problem.solved ?? 0,
    samples: problem.samples || []
  };
}

export function normalizeSubmission(submission = {}) {
  return {
    ...submission,
    id: submission.id ?? "",
    problemId: submission.problemId ?? "",
    language: submission.language || "Unknown",
    verdict: submission.verdict || submission.status || "Pending",
    status: submission.status || submission.verdict || "Pending",
    runtimeMs: submission.runtimeMs ?? null
  };
}
