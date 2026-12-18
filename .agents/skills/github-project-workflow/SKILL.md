---
name: github-project-workflow
description: >-
  Use this skill when the user wants to view, pick, implement, test, or create a
  Pull Request for a task from the repository's GitHub Project board.
---

# GitHub Project Task-to-PR Workflow

Use this workflow whenever picking a TODO task from the repository's GitHub Project board and delivering it as a tested Pull Request against `main`.

## Step-by-Step Procedure

### 1. Discover Project & List Tasks Dynamically
Resolve the repository owner and GitHub Project board dynamically at runtime (do not hardcode project IDs or field IDs):
```bash
OWNER=$(gh repo view --json owner -q .owner.login)
gh project list --owner "$OWNER" --format json
```
Select the project associated with this repository (ask the user if multiple projects exist and none was specified), then list its items and status options:
```bash
gh project item-list "$PROJECT_NUMBER" --owner "$OWNER" --format json
gh project field-list "$PROJECT_NUMBER" --owner "$OWNER" --format json
```
- Present open tasks (filter out `Done`, highlighting `Ready` and `Backlog` / `Todo` items with issue number, title, and body) and let the user pick which task to work on, unless they already specified one.

### 2. Move Card to "In progress" and Create Feature Branch
Sync `main` and create a dedicated branch (`feat/issue-<num>-<slug>` or `fix/issue-<num>-<slug>`):
```bash
git checkout main && git pull --ff-only origin main
git checkout -b feat/issue-<num>-<short-slug>
```
Resolve `PROJECT_ID`, `STATUS_FIELD_ID`, and the `In progress` option ID dynamically, then update the card:
```bash
PROJECT_ID=$(gh project view "$PROJECT_NUMBER" --owner "$OWNER" --format json -q .id)
STATUS_FIELD_ID=$(gh project field-list "$PROJECT_NUMBER" --owner "$OWNER" --format json -q '.fields[] | select(.name=="Status") | .id')
IN_PROGRESS_ID=$(gh project field-list "$PROJECT_NUMBER" --owner "$OWNER" --format json -q '.fields[] | select(.name=="Status") | .options[] | select(.name=="In progress") | .id')

gh project item-edit \
  --project-id "$PROJECT_ID" \
  --id "$ITEM_ID" \
  --field-id "$STATUS_FIELD_ID" \
  --single-select-option-id "$IN_PROGRESS_ID"
```

### 3. Implement and Verify
Make focused changes for the selected task, then run backend and frontend verification checks:
- **Python backend tests:**
  ```bash
  .venv/bin/pytest -v
  ```
- **Frontend type-check & production build** (use local `npm` or `node:22-alpine` Docker if Node is not on host):
  ```bash
  docker run --rm -u $(id -u):$(id -g) -v "$(pwd)":/repo -w /repo/frontend -e HOME=/tmp node:22-alpine sh -c "npm run lint && VITE_BASE_PATH=/its-package/ npm run build"
  ```

### 4. Commit, Push, and Open Pull Request
Commit only task-relevant files with a clear message, push the branch, and create a PR against `main`:
```bash
git push -u origin HEAD
gh pr create --base main --title "<Concise PR title>" --body-file - <<'EOF'
## Linked Task
- Closes #<ISSUE_NUMBER>

## Summary of Changes
- <Bullet list of exact behavior/UI/backend changes>

## Files Changed
- `<path>` — <what changed>

## Verification
- `<command>` — <exact observed outcome>
EOF
```
*(If the Project item is a Draft without an Issue number, omit `Closes #<ISSUE_NUMBER>` and reference the task title instead.)*

### 5. Move Card to "In review"
Resolve the `In review` option ID dynamically, update the Project card, and share the PR URL with the user so they can review and merge into `main`:
```bash
IN_REVIEW_ID=$(gh project field-list "$PROJECT_NUMBER" --owner "$OWNER" --format json -q '.fields[] | select(.name=="Status") | .options[] | select(.name=="In review") | .id')

gh project item-edit \
  --project-id "$PROJECT_ID" \
  --id "$ITEM_ID" \
  --field-id "$STATUS_FIELD_ID" \
  --single-select-option-id "$IN_REVIEW_ID"
```
