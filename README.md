# OJ Mini

OJ Mini is a small Express online judge for a **trusted, local audience**. It uses Node.js 24 and the built-in `node:sqlite` API, stores its database and testcases on the local persistent filesystem, and runs exactly one FIFO judge worker per server process.

## Linux host prerequisites

- Node.js 24.x and npm
- GNU `g++` 10.2.1 (C++17) and Python 3.9.2, available as `g++` and `python3`
- GNU `timeout` and Bash
- A rootless Linux host with roughly 2 GB RAM, 200% CPU, and 10 GB persistent disk

Confirm these tool versions on the target host before starting. The application does not provision infrastructure, install compilers, or deploy itself. Keep only one server process pointed at a given database; the FIFO queue is in-process.

## Local run

1. Copy `.env.example` to `.env`; set a strong `ADMIN_PASSWORD` (at least 16 characters) and a random `ADMIN_SESSION_SECRET` (at least 32 bytes). Do not commit `.env`.
2. Install dependencies with `npm install`.
3. Apply the schema with `npm run migrate` (also applied idempotently at database open), then run `npm run check`, `npm test`, and `npm --prefix public run build`.
4. Start with `npm start`. The default bind is `127.0.0.1:3000`; `HOST` and `PORT` can override it.

The database defaults to `data/oj.db`. Problem archives and test files live in `data/testcases/`. The bundled A+B problem (1000) includes three input/output pairs in `data/testcases/1000/`; the database creates that starter record on first start.
Only the built-in A+B examples are exposed by the public problem-detail API. Uploaded judge testcases for other problems remain private.

The static frontend is served by Express in the normal run. `npm --prefix public run dev` starts a local frontend development server (default port 5173) that proxies same-origin `/api` requests to `API_ORIGIN` (default `http://127.0.0.1:3000`). Run the backend alongside it; there is no offline/mock data fallback.

## Rootless Compose profile

`docker-compose.yml` provides the requested local rootless-container profile: a non-root UID, dropped capabilities, no-new-privileges, read-only application filesystem, a writable `/tmp` workspace (execution requires it not be `noexec`), a persistent `./data` mount, loopback-only host binding, and 2 GiB / 2 CPU / 128-process caps. Use a rootless Docker/Compose runtime with cgroup v2 resource delegation; the host must provide the 10 GB persistent-disk budget/quota. Make sure `./data` is writable by container UID/GID 1000, set both admin secrets in `.env`, then run `docker compose up --build`. The image build and application startup verify the required Node/compiler/interpreter versions; if the base image repository no longer provides them, the build/start fails rather than silently changing the toolchain.

## Judge behavior and limits

Only `cpp17` (compiled with the fixed argument vector `g++ -O2 -std=c++17`) and `python3` (run with `python3 -I`) are accepted. Submission text is written to a private per-submission working directory; it is **never interpolated into a shell command**. Testcases run sequentially. The worker applies GNU `timeout`, Bash `ulimit -v` for virtual address space, and an output-file cap. It terminates the process group and removes each temporary work directory on completion. Verdicts are `Pending`, `Running`, `AC`, `WA`, `TLE`, `MLE`, `RTE`, and `CE`; compile diagnostics and elapsed test times are persisted.

**Important security boundary:** `timeout` and `ulimit` are resource controls, not a strong sandbox. They do not prevent all kernel attacks, filesystem/network access, process tricks, or resource-accounting gaps. This configuration is not safe for deliberately hostile submissions or public multi-tenant use. Restrict access to a trusted audience; before accepting untrusted public code, replace the execution layer with a hardened sandbox (for example, isolated namespaces/container policy plus syscall filtering and dedicated resource enforcement) and have it reviewed. Do not treat the current memory/time verdict heuristics as a security guarantee.

**Execution safety gate:** code execution is disabled by default. Submission requests return HTTP 503 and are not persisted or queued unless the operator deliberately sets `ALLOW_UNSANDBOXED_JUDGE=true`. Enabling this flag is only appropriate for explicitly trusted users: submitted programs execute as the server's Linux uid and can access resources available to that uid, including the database and testcase files. The judge child receives a minimal environment that omits application secrets, but this does not isolate its uid or protect filesystem resources and is not sufficient for public/untrusted submissions. Never describe or treat this runner as a sandbox.

## Testcase ZIP format

The admin upload accepts a single ZIP containing only root-level files named `1.in`, `1.out`, `2.in`, `2.out`, and so on. It rejects traversal/subdirectories, symlinks, encrypted or duplicate entries, missing pairs, nonconsecutive numbering, archives over the configured compressed/uncompressed/per-file/file-count caps, and malformed ZIP contents. Extraction occurs in a staging directory and replaces the problem's testcase folder only after validation succeeds.

## API routes

| Method | Path |
|---|---|
| GET | `/api/health` |
| GET | `/api/problems` |
| GET | `/api/problems/:id` |
| POST | `/api/submissions` |
| GET | `/api/submissions` |
| GET | `/api/submissions/:id` |
| GET | `/api/ranklist` |
| POST / DELETE | `/api/admin/login` |
| GET / POST | `/api/admin/problems` |
| PUT / DELETE | `/api/admin/problems/:id` |
| POST | `/api/admin/problems/:id/testcases` |
| GET | `/api/openapi.json` |

Admin mutation routes require the HttpOnly, SameSite=Strict admin session cookie issued by `/api/admin/login`.
