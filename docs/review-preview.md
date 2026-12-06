# Review preview

Issue #7 stays open until the public HTTPS link and this plan's issues have been sent to the
reviewer **and the reviewer confirms they have looked at the preview**. Sending the link
is not review arrival and is not enough to close #7. If it is closed before that confirmation,
reopen it and wait. Preparing or pushing this workflow does not publish a preview.

## Local copy

Use Node 22 and pnpm 10.34.9 with the committed lockfile (`pnpm install --frozen-lockfile`).
After the digest route is merged, run the following from the repo root in Bash. Supply
`LANE_MARKER` privately in the environment first; never type its value into a command,
workflow input, issue, or log. This starts the real app on loopback, with no `.env` loading,
and writes the self-contained HTML outside the repo. It does not upload anything.

```bash
(
  set -euo pipefail
  test -n "${LANE_MARKER:-}"
  umask 077
  preview_dir=$(mktemp -d /tmp/opencode/rig-review.XXXXXX)
  node --import tsx --input-type=module -e '
    import { serve } from "@hono/node-server";
    import { createApp } from "./src/app.tsx";
    serve({ fetch: createApp().fetch, hostname: "127.0.0.1", port: 8787 });
  ' >/dev/null 2>&1 &
  server_pid=$!
  trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true' EXIT
  ready=false
  for attempt in {1..30}; do
    if curl --fail --silent --output /dev/null http://127.0.0.1:8787/health; then
      ready=true
      break
    fi
    kill -0 "$server_pid"
    sleep 1
  done
  test "$ready" = true
  curl --fail --silent --show-error http://127.0.0.1:8787/digest/2026-10-28 \
    --output "$preview_dir/index.html"
  printf 'Local review copy: %s/index.html\n' "$preview_dir"
)
```

Inspect locally without copying the HTML or marker into logs, git, issues, or chat
attachments. Never publish screenshots carrying the marker; any local screenshots stay
outside git. Remove the local `index.html` when finished. The layout uses inline CSS and
no client JavaScript; no asset build or additional files are needed.

## Publish only after separate consent

1. Merge the digest route, the lockfile, and this workflow onto the default branch. Confirm
   Node 22 and pnpm 10.34.9 are recorded in the package metadata.
2. Ask before any Pages settings or secret changes. With approval, select GitHub Actions as
   the Pages source and store the marker as the repository secret `LANE_MARKER`. Use the
   `github-pages` environment's required reviewers if available as an additional gate.
3. Ask explicitly to publish the marked digest on this repository's public GitHub Pages
   URL. Explain that anyone can read it, and that cleanup overwrites that same URL but cannot
   retract copies readers or caches have already made. Approval for code pushes is not
   approval for this upload, nor for an unmarked upload.
4. Only after that approval, manually run **Review preview** on the default branch with
   `include_marker=true`. There are no push or pull-request triggers. A missing or blank
   secret fails the render instead of publishing an unmarked copy.
5. Check the deployed URL shown by the `github-pages` environment. Verify the real
   `/digest/2026-10-28` content, inline styling, and banner in the browser without logging the
   marker. The static copy is served at the Pages root (`index.html`), not the app route.
   Verify the uploaded Actions artifact was deleted, then send only the HTTPS URL and the
    plan's issue links to the reviewer with the separately approved messaging step.
7. Keep issue #7 open while waiting for confirmation that the reviewer has looked at the
   preview. Close it only after that confirmation; do not infer review from link submission.

## Replace after the reviewer replies

Ask separately for consent to overwrite the same public URL with an unmarked copy. After
approval, manually run the same workflow and branch with `include_marker=false` (the
default). It explicitly unsets `LANE_MARKER` before starting the app. Do not use this default
for the first review deployment. Verify the same URL now says **no marker set**, including
a fresh browser request, and that the uploaded artifact is gone. Then ask separately to
delete the repository's `LANE_MARKER` secret; the coordinator performs that deletion, not
this workflow. Finish the cleanup issue and archive the plan only after verification.

The workflow serializes Pages deployments without cancelling a running deployment. It
requests only `contents: read`, `pages: write`, `id-token: write`, and `actions: write`; the
last permission lets `gh api DELETE` remove the exact uploaded artifact ID after either a
successful or failed deploy. An `always()` step also removes the runner's HTML and tar.
No marker is printed, and no rendered HTML is committed. Artifact retention is one day
only as a fallback if runner loss, forced cancellation, or an API failure prevents cleanup.
If cleanup fails, remove that run's uploaded artifact with separately approved GitHub
action before proceeding; do not leave it as a second review copy.

Action commit pins were resolved with read-only GitHub REST tag requests: `actions/checkout`
v4, `actions/setup-node` v4, `actions/upload-pages-artifact` v3, `actions/deploy-pages` v4,
and `pnpm/action-setup` v4 (its annotated tag was dereferenced to the commit). The Pages
upload action itself references `actions/upload-artifact@v4` internally; its wrapper pin
does not pin that transitive dependency.
