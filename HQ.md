# Using Stickframe inside HQ

Stickframe lives at `~/hq/repos/stickframe`. It is a tool the Video Wing calls; it is not part of the HQ server.

## What it gives the video pipeline

| Step | Command | Why |
|---|---|---|
| Capture a performance | `node cli/stickframe.mjs take.mov take-skeleton.mp4 --motion take.json` | One tracking pass per take. Keep `take.json`; everything else is derived from it. |
| Free motion preview | `node cli/stickframe.mjs take.json preview.mp4 --character robot --bg studio --audio take.mov` | See the acting on a character before spending on generation. Re-renders take seconds. |
| Pose control video | `node cli/stickframe.mjs take.json pose.mp4 --style rainbow --detail full --bg black` | The colored-skeleton-on-black input that pose-guided video models expect. |
| Green-screen layer | `node cli/stickframe.mjs take.json layer.mp4 --character zombie --bg green` | A character layer to key over any background in the editor. |
| Review card evidence | `--side-by-side` | Original next to result, for the reviewer. |

## Rules for agents

- Tracking uses a headless browser and is a heavy job: take the heavy-job lock, one at a time.
- Rendering from a motion file is light and needs no lock.
- Set `CHROME_PATH` to the Playwright Chromium already on this machine.
- Raw takes of Gavin stay private. Motion files and character renders contain no image of him and can be shared once he approves.
- Nothing here calls a paid service. Sending a pose video or a take to a paid generator is a separate step that needs Gavin's approval.

## Suggested task shape

1. Script and shot list (Products).
2. Gavin records the takes that need a human performance.
3. Stickframe: track each take, render robot previews, attach side-by-side to the review card.
4. Gavin approves the performance.
5. Only then: generation, using the pose video or the original take.
