# Stickframe

Turn any video of a person into a moving skeleton, then wrap a character around it.

**Try it in your browser: https://gavinr-7.github.io/stickframe/** (nothing to install, your video never leaves your computer)

- **Skeleton at three levels of detail**: a minimal animation rig, body and feet, or full detail with every finger and the outline of the face.
- **Characters**: Zombie, Mountain troll, Robot, Bones, Astronaut. They follow your body, your fingers, your blinks and your mouth.
- **Build your own character**: colors, hair, face, build, extras. Save it as a small file and share it.
- **Live or from a file**: webcam in real time, or any video you open or drop in.
- **Exports**: video with sound, still image, live captions, and a motion file holding every tracked point.
- **AI video kit**: one click gives you a skeleton clip and a prompt that an AI video tool (tested with Gemini) turns into a realistic character doing your moves.
- **Command-line tool**: processes every frame exactly and re-renders saved motion in any look in seconds.

Free and open source (MIT). No account, no API key, no upload.

## Use it online

1. Open the link above. A sample plays right away; change the character, detail and style on the right.
2. Click **Open a video** (or drop one on the stage), or **Use my camera**.
3. Click **Convert whole video** to save the result, or **Record** to capture what you see.

Works best in Chrome or Edge on a computer. The first video you open downloads the tracking model (about 25 MB) once.

Tips for good tracking: one person, whole body in frame, decent light, camera still. Hands and face are only tracked when they are large and clear enough to see.

## Run it on your own computer

Needs [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/GavinR-7/stickframe.git
cd stickframe
npm install
npm run vendor     # downloads the tracking engine and models once (about 65 MB, Apache-2.0)
npm start          # then open http://localhost:7790
```

`npm run vendor` is optional for the web app: without it the page loads the engine from a public CDN. It is required for the command-line tool and for working offline.

## Command-line tool

Needs `ffmpeg` and Chrome or Chromium installed. It processes every frame, so the output is smoother than the browser's real-time capture.

```bash
# Track a video. Saves the skeleton video and the motion file.
node cli/stickframe.mjs dance.mov skeleton.mp4 --motion dance.json

# Re-render that motion as anything else. No tracking, so this takes seconds.
node cli/stickframe.mjs dance.json zombie.mp4  --character zombie --bg studio --audio dance.mov
node cli/stickframe.mjs dance.json rig.mp4     --detail rig
node cli/stickframe.mjs dance.json mine.mp4    --custom my-character.json --audio dance.mov

# Check the tracking against the original.
node cli/stickframe.mjs dance.mov compare.mp4 --side-by-side
```

| Option | Values |
|---|---|
| `--detail` | `rig`, `body`, `full` |
| `--style` | `classic`, `neon`, `rainbow`, `ink` |
| `--character` | `zombie`, `troll`, `robot`, `bones`, `astronaut` |
| `--custom file.json` | a character saved from the web app |
| `--bg` | `black`, `studio`, `white`, `green`, `blue` |
| `--overlay` | draw on top of the dimmed original |
| `--side-by-side` | original on the left, result on the right |
| `--motion file.json` | save the tracked motion |
| `--audio file` | sound to use when rendering from a motion file |
| `--complexity 0\|1\|2` | tracking accuracy (higher is slower) |
| `--chrome path` | where Chrome is, or set `CHROME_PATH` |

Tracking speed depends on your graphics hardware. Without a GPU, expect roughly one frame per second.

## Going further with AI video tools

Stickframe itself needs no AI account. If you want a photorealistic or fully animated character instead of the built-in cartoon ones, you hand the motion to an AI video tool that you sign in to yourself. Three ways to do it:

**The quick way: the AI video kit.** In the web app, describe your character under **AI video kit** and click **Make AI video kit**. You get a clean white-on-black skeleton video and a text file with a ready prompt. Attach the video (and, if you have one, a single picture of your character alone on a plain background) to an AI video tool, paste the prompt, and generate. This was tested by hand with Gemini: a 10-second skeleton clip plus a character picture came back as a realistic character performing the same moves. It followed the arms, steps and most turns; it is not frame-exact, and results vary from run to run. You need your own account with the AI tool, and its usage limits and costs apply.

**Route 1: motion transfer.** Several commercial video tools have a feature usually called motion control, motion transfer or performance capture. You give it your original video plus one picture of the character, and it moves the character the way you moved. For these you upload your original clip, not the skeleton. Use Stickframe first to check the performance reads clearly: if the skeleton looks right, the motion will transfer well.

**Route 2: pose-guided generation (most control).** Open-source video models can be steered by a pose video. Export one from Stickframe with `--style rainbow --detail full --bg black`: a colored skeleton on black, the format pose-control tools expect. Feed it to a pose-controlled workflow (for example ComfyUI with an OpenPose or DWPose control step) together with a reference image of your character. This needs a strong graphics card or a rented cloud GPU.

To get help setting either route up, give an AI assistant this prompt along with your motion file or skeleton video:

> I have a skeleton video and a motion file exported from Stickframe (github.com/GavinR-7/stickframe). The motion file is JSON: per frame, 33 body points, 21 points per hand, face outline points and mouth and eye openness, all as 0 to 1 coordinates. I want to turn this performance into a video of [describe your character]. I have access to [name the AI video tool or hardware you have]. Walk me through the exact steps, including what to upload where, and write the prompts I should use.

A cheap way to plan a longer video: generate still images of your character and scenes first, arrange them with your skeleton clips as a rough cut, and only pay for video generation once the whole thing looks right.

## Motion file format

```json
{
  "format": "stickframe-motion/1", "fps": 30, "width": 720, "height": 1280, "frames": 295,
  "faceIds": [0, 7, 10, ...],
  "records": [{
    "t": 0.0,
    "pose": [[x, y, z, visibility], ...33],
    "leftHand": [[x, y, z], ...21], "rightHand": [...],
    "face": [x, y, x, y, ...],
    "expr": [mouthOpen, smile, leftEyeOpen, rightEyeOpen]
  }]
}
```

All coordinates are 0 to 1 against the frame. Body indices follow MediaPipe Pose (11 and 12 shoulders, 13 and 14 elbows, 15 and 16 wrists, 23 and 24 hips, 25 and 26 knees, 27 and 28 ankles, 29 to 32 heels and toes). `face` holds x,y pairs for the mesh points listed in `faceIds`.

## Make your own character

In the web app choose **Custom (build your own)**, adjust it, and click **Save**. The file looks like this:

```json
{ "skin": "#e8b08c", "top": "#ff5a5a", "bottom": "#27364d", "shoe": "#f4f1ea", "hair": "#3a2a1c",
  "hairStyle": "curly", "face": "friendly", "accessory": "hat", "sleeves": "short", "shorts": false,
  "build": 1.0, "head": 1.1, "outline": "#1b1b22" }
```

To add a permanent character for everyone, add an entry to `CHARACTERS` in `docs/render.js`. The humanoid characters are a dozen lines each; `robot` and `bones` show how to draw a completely different body.

## How it works

[MediaPipe Holistic](https://github.com/google-ai-edge/mediapipe) finds the points. `docs/render.js` does everything else, in plain canvas drawing with no libraries: it builds the rig, and for characters it draws tapered limbs between joints, a torso, a head that turns and tilts with yours, real fingers when hands are tracked, and a face whose mouth and eyes follow the measured openness. Limbs are painted back to front using the model's depth estimate so an arm passes in front of or behind the body correctly. The same file runs in the page and, through headless Chrome, in the command-line tool, so both give identical pictures.

## Limits

- One person at a time.
- Hands and face drop out when small, blurred or turned away; the body keeps tracking.
- Characters are 2D. Turning fully sideways or having the camera very close flattens them.
- The browser converts in real time and skips frames on slow machines. The command-line tool does not.
- The tracking model is MediaPipe's older bundled one. Newer whole-body models are more accurate on a GPU but far heavier to install.

## Tests

```bash
STICKFRAME_TEST_VIDEO=/path/to/short-clip.mp4 npm test
```

## License

MIT for this code. The MediaPipe engine and models are Apache-2.0 and are downloaded separately. The sample motions were recorded by the author.
