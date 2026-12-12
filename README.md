# Stickframe

Turn a person on camera or in a video into a moving line figure: body, hands, feet and face outline, drawn as dots and lines on a blank background.

- **Live**: point a webcam at yourself and see the figure in real time.
- **Video in, video out**: open any clip and save the skeleton version with its sound.
- **Frame-exact CLI**: process every frame of a file from the command line.
- **Private**: tracking runs on your machine. Nothing is uploaded.

## Quick start

Needs Node 18+ and, for the CLI, `ffmpeg` and Chrome or Chromium.

```bash
git clone <this repo> && cd stickframe
npm install
npm run vendor     # downloads the tracking runtime and models (about 65 MB, Apache-2.0)
npm start          # http://localhost:7790
```

Open `http://localhost:7790` in Chrome or Edge. The camera only works from `localhost` or `https`.

## The web app

| Control | What it does |
|---|---|
| Start camera / Open video | Pick the source. You can also drop a video onto the stage. |
| Record | Saves what you see, with microphone or video sound, as WebM or MP4 depending on the browser. |
| Convert whole video | Plays the clip once from the start and saves the skeleton version. |
| Style | Dots and lines, Neon, Pose map, Stick figure, Ink on paper. |
| Background | Black, white, green screen, blue screen, or any color. Green and blue are for keying in an editor. |
| Draw over the original | Shows the figure on top of the dimmed source to check tracking. |
| Motion trails, Extra smoothing | Ghosting behind movement; steadier lines at the cost of lag. |
| Accuracy | Fast, Balanced, Most accurate. Higher is slower. |
| Transcript | Live captions from the microphone, exportable as `.srt`. Chrome and Edge only; this one feature sends audio to the browser vendor's speech service. |
| Keypoints JSON | Every tracked point for every frame, for use in other tools. |

The browser converts in real time, so on a slow machine it skips frames. Use the CLI when every frame matters.

## The CLI

```bash
node cli/stickframe.mjs input.mov output.mp4
node cli/stickframe.mjs input.mov output.mp4 --style neon --json keypoints.json
node cli/stickframe.mjs input.mov compare.mp4 --side-by-side
```

| Flag | Meaning |
|---|---|
| `--style` | `classic`, `neon`, `rainbow`, `stick`, `ink` |
| `--bg` | `black`, `white`, `green`, `blue` |
| `--overlay` | draw on top of the dimmed source |
| `--side-by-side` | source on the left, figure on the right |
| `--no-hands`, `--no-face` | body only |
| `--json file` | write keypoints |
| `--complexity 0\|1\|2` | tracking accuracy |
| `--chrome path` | Chrome location, or set `CHROME_PATH` |

It keeps the original frame rate and audio. It drives the same tracker the web app uses inside headless Chrome, so both produce the same figure.

## Keypoint format

```json
{ "fps": 29.97, "frames": 295, "records": [
  { "t": 0.0, "pose": [[x, y, z, visibility], ...33], "leftHand": [[x, y, z], ...21], "rightHand": [...] }
]}
```

Coordinates are normalized 0 to 1 against the frame. Pose indices follow MediaPipe Pose (11 and 12 are the shoulders, 23 and 24 the hips, 27 to 32 the ankles and feet).

## How it works

[MediaPipe Holistic](https://github.com/google-ai-edge/mediapipe) finds 33 body points, 21 points per hand and a face mesh in each frame. `web/render.js` turns those into the figure: it joins shoulders, hips, limbs and feet, adds a spine and neck, attaches each tracked hand to its wrist, and draws the face as outline, lips, eyes and brows. The same file runs in the page and in the CLI.

## Limits

- One person. With several people in frame it follows the most prominent one.
- Hands and face drop out when they are small, blurred or turned away; the body keeps tracking.
- The figure is 2D. Depth values are in the JSON but are estimates.
- A skeleton carries movement, not expression. For driving an AI character's face you need a separate performance-capture step.
- Holistic is MediaPipe's older bundled model. A whole-body model such as DWPose or RTMW is more accurate on a GPU, at the cost of a heavier install.

## Tests

```bash
STICKFRAME_TEST_VIDEO=/path/to/short-clip.mp4 npm test
```

Loads the page in headless Chrome and checks that the model loads, a body is found in the clip, a recording is saved with data, keypoints and an image export, and the camera path starts.

## License

MIT. The MediaPipe runtime and models fetched by `npm run vendor` are Apache-2.0 and are not stored in this repository.
