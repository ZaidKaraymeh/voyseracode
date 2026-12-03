# Voysera Code end-to-end test, 3 Dec 2026

Hands-on run of the Windows build as a customer would use it: Plan mode on `qwen3.8-flash`,
Agent mode on `deepseek-v4.1-flash`, building a Vite + React task board in a sandbox folder,
the Files/Browser pane, MCP servers (Context7, LiveKit docs, Apollo, Figma), persistence and
failure paths. Regression tests: `tests/test_vc_e2e_fixes.py`, `tests/test_vc_mcp_and_effect_log.py`.

## Findings and fixes

| # | What happened | Cause | Fix |
|---|---|---|---|
| 1 | Plan mode refused "plan a task board app" ("unavailable: manage_tasks"). | The keyword router read "task"/"todo"/"notes"/"docs" as the personal Tasks/Notes/Documents stores. | With a project open and coding words present, those requests route to the workspace tools (`requested_capabilities` override, `vc_reconcile_selected`, no owed personal-store read). |
| 2 | "Start the dev server on port 5173" got Cookbook (model serving) tools and no shell. | "server", "port", "serve" matched Cookbook. | Same override, unless the message is about models (vllm, ollama, gguf, ...). |
| 3 | Every approved command failed: "Producer operation has no request admission or exact claim". | The tool executor re-binds a restricted copy of the request's authority; binding marked it inherited, which voids exact approvals. | `bind_request_authority(..., narrows_active=True)` keeps the flag for a narrowing of the same authority (`src/agent_runtime/authority.py`, `src/tool_execution.py`). |
| 4 | Then: "bash: containment unavailable; command not executed" for every command. | Windows has no namespace sandbox and enforcing mode refuses all uncontained commands. | Report-only containment only in the Windows desktop app (`VOYSERACODE_SIDECAR=1`); approvals still gate commands and each grant is logged (`src/containment.py`). |
| 5 | Background jobs (`npm run dev`) died: "Detached producer ownership changed" (dev runs). | A Windows venv `python.exe` is a launcher; the worker's PID is its child. | Accept the parent PID inside a Windows venv (`src/containment_worker.py`). The packaged app was unaffected. |
| 6 | Coding turns ended on raw `wc -l` output plus "Artifact readback verified. No passing executable test result was recorded." | Cheap model + jargon from the completion checker. | Coding close rule in the agent prompt; plain wording for checker notes (`src/agent_runtime/completion.py`). |
| 7 | "Use the Context7 MCP ..." never offered Context7 tools; then "External backend is outside sealed resources". | Generic MCP tools are not in any routing family; added grants lacked backend resources. | Naming an installed server (or saying "MCP") offers and grants its tools with sealed backends (`_vc_named_mcp_tools` in `routes/chat_routes.py`). |
| 8 | Read-only MCP lookups ended with "External operation ... reported success; any external change it made was not independently verified." | Disclosure applied to every MCP call. | Skipped for read-only MCP tools (`mcp_full_tool_is_readonly`). |
| 9 | Adding Figma returned HTTP 500, and Figma's failure aborted MCP startup. | The MCP client's cancel scope leaks a cancellation when OAuth client registration gets 403. | Treated as a failed connect with a plain message ("only lets approved apps ..."); startup continues (`src/mcp_manager.py`, `routes/mcp/mcp_routes.py`). |
| 10 | Typing a folder that doesn't exist in the project picker silently showed the home folder, and "Use this folder" bound all of `C:\Users\PC`. | `/api/workspace/browse` falls back to home. | The endpoint reports `missing`; the picker shows "Folder not found" and stays put. |
| 11 | First message after the backend restarted: "Connection lost. The existing run could not be resumed." | The POST died on a stale keep-alive socket before reaching the server. | One quick retry of an instant network failure (`static/js/chat.js`). |
| 12 | A new chat reset the model to the default instead of the one just picked. | Picks were session-scoped. | The last picked model becomes the new-chat default (`static/js/modelPicker.js`). |
| 13 | The assistant bubble repeated "Allow this task to continue?" above the identical approval card. | Upstream echoes the card question as text. | The echo collapses (`static/js/vc-pane.js`, `vc-brand.css`). |
| 14 | A new project took ~2 s to appear in the sidebar. | The list polled every 1.5 s. | `odysseus:workspace-changed` event refreshes the sidebar and Files pane immediately. |
| 15 | Port chips in the Browser pane wrapped to two rows. | Layout. | Single compact scrolling row; the pane slides in. |
| 16 | Windows: effect log CRLF corruption broke the second tool call of each turn (found the day before). | `os.open` without `O_BINARY`. | Already fixed (`src/agent_runtime/effect_log.py`). |

## Measurements (dev server, Cursor browser)

- Model picker opens in 38 ms; switching model is instant.
- Files tree 60 ms; file preview with highlighting 65 ms; `node_modules` expands in 66 ms.
- Browser pane loads `localhost:5173` in ~120 ms.
- Stop reacts in 62 ms; the next message works.
- First visible output ~0.5 s after send; model first token 2-3 s (provider).
- Plan (qwen3.8-flash): first output 3.1 s, full plan 32 s, no approval prompts, nothing written.
- Build (deepseek-v4.1-flash): 16 files, `npm install`, `npm run build` in ~3 min, one approval.
- A CSS change to the running app: 6 model rounds in ~62 s; Vite hot-reloaded it.
- First paint in the embedded browser varied 0.2-2.2 s between identical reloads; checked again in the installed app.

## Not covered

- Model/provider error: every listed model responded.
- Quota exhausted: does not apply to the built-in key.
- Figma's hosted MCP only allows approved apps; use the Figma desktop MCP at `http://127.0.0.1:3845/mcp`.
