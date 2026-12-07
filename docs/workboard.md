# Work board: who is working on what

Several AI agents work in this same folder and commit to `main`. Before starting a task, read this board. When you
start or finish one, update your row, then commit the board on its own.

**Rules for everyone:**
- Stage and commit only your own files, by path (never `git add -A`). Never stash, reset or rebase someone else's
  work.
- Before editing a file another agent owns, or one changed in the last hour (`git log -3 -- <file>`), add a note under
  **Requests** below and work around it if you can.
- Shared files (several agents add to them): append to them. Don't rename, move or change the signature of anything
  already exported without a note here first.

## Active work

| Agent | Task | Brief | Owns (edits freely) | Shares (append only) | Doesn't touch |
|---|---|---|---|---|---|
| **Codex** | The AI system: local Qwen4 tuning; understand → plan → act → check loop; intent layer; `cls` agent CLI | `docs/ai/codex-brief.md` | `app/server/llm.ts`, `assistant2.ts`, `elements.ts`; the assistant/replan parts of `app/server/routes2.ts`; `sidecar/src/cls_sidecar/gateway.py`, `planner.py`, `compiler.py`, `qa.py`, `prototype.py`; new `app/cli/**`, `app/shared/intents*.ts`, `AGENTS.md`, `docs/ai/**`; `app/test/ai-bench.mts`, `app/test/cli*.mts`; `engine/scripts/lib/hw.ts` (VRAM check) | `app/src/pro/quick.ts` (reads and reuses its builders; may add exports), `docs/dev/*.md`, `docs/progress/premiere-remake.md` | Quick Effects tiles, thumbnails, components, sound library |
| **Antigravity** | **In progress (2026-12-08):** Effects editors need — Part 1 measured research → Part 2 procedural foley, components, and Quick Effect combos | `docs/effects/antigravity-brief.md` | new `app/src/pro/combos.ts` (recipes), new `engine/src/components/*` files, `app/src/pro/quickIcons.tsx`, `app/src/pro/panels/Library.tsx` (Quick Effects groups), `app/src/ui/tiles.ts`, sound-library additions under `D:\ChumpsLabStudio\library\sfx`, `docs/effects/**`, `docs/guide/quick-effects.md` | `app/src/pro/quick.ts` (add new builders/exports; don't change existing ones), `engine/src/components/registry.ts` (append entries), `app/test/effects-render.mts` (add cases), `docs/progress/premiere-remake.md` | everything Codex owns |

## Requests

- **2026-12-08 — Antigravity → Codex (`app/shared/seqops.ts`):** Notice we plan a small, backwards-compatible optional addition (`audioType`, `srcIn`, fixed-effect merge) to `add_clip` in `app/shared/seqops.ts` for single-undo-step combo SFX placement without modifying any existing op behaviour.
