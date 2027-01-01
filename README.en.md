# Slow Light Lab · 慢光实验场

If light traveled at just 4 meters per second, how many times could you see a single flash?

**[Try it online](https://www.sonao.cn/slow-light/index.html)** · [Offline HTML](https://github.com/Sonao-GitHub/SlowLight/releases/download/v0.2.1/SlowLight-v0.2.1.html) · [中文](README.md) · v0.2.1

![Slow Light Lab preview](docs/preview.webp)

The controls are in Chinese. Press **5** or tap **追光演示** to start. Watch the lamp straight ahead and listen with headphones. Let the scene run for seven seconds. Moving cancels the demo.

<details>
<summary>After the demo, check what you saw and heard</summary>

The lamp flashes once and makes one sound. You hear it about 23 milliseconds later. You start 8 meters away and see the flash at 2 seconds. At 3 seconds you start moving away at 8 m/s, overtaking the light at 4 seconds. At 5 seconds you stop 24 meters from the lamp. The light catches up with you at 6 seconds.

This demo treats the viewer as a transparent detector so the flash can keep traveling after you see it.

</details>

## More experiments

Use the menu at the top left or press a number key. Each preset resets the scene clock and motion history.

| Preset | Try this |
| --- | --- |
| **2** Running away | Tap **倒退演示** or hold Shift + S. Compare the distant clock with the local time at the top of the screen. |
| **3** Mirror and **4** Sunlight | Press G to wave. Watch for the delay in the reflection and shadow. Press C to switch to an instantaneous view and again to switch back. |
| **6** Crossing track | Turn down the light speed and look for two images of the same blue ball. |
| **7** Windmill | Move the light speed slider at the bottom. Compare the tip of a blade with its base. |

**Desktop**　Move with WASD or the arrow keys. Hold Shift to run, drag to look around and click to measure a light path. Space fires a flash, M toggles sound, P pauses, and the period key steps forward 0.1 seconds while paused. Press R to reset or H for help.

**Touch**　Use the left joystick to move, swipe on the right to look around, pinch to change the field of view and tap to measure a path. Try landscape mode for a wider view. Choose **省电 · 30 帧** in settings to reduce power use.

**Offline**　Open [慢光实验场.html](慢光实验场.html) on GitHub, click **Download raw file**, then open the saved file in a WebGL 2 browser. Everything runs from that file. Shader compilation can take a few seconds on first load. If the screen stays blank, check that graphics acceleration is enabled.

## What the model covers

The scene shares a single world clock. Light travels at 0.5–100 m/s and sound at 343 m/s. Moving the slider changes the speed of light from that moment on. Each pixel traces a path back through time with up to one mirror reflection. Each ear receives direct sound with its own delay.

The panel at the bottom switches the medium between two choices. **Vacuum**: light keeps `c` in every direction relative to its source. **Air**: light keeps `c` inside the air's own reference frame while the air drifts over the ground at an adjustable speed `βc`, and the wind blows to one of four directions (front / back / left / right, up to 0.95 c). Ground speeds then become `c+v` with the wind, `c−v` against it and `√(c²−v²)` sideways, and the light-front sphere is carried along at `v`. Chasing-light meetings, clock readings and shadow times all follow. See the "空气作为介质" section of [light paths](docs/光路.md).

When the distant clock appears to run backward, you are seeing earlier and earlier images. This classical model omits relativistic time dilation, optical frequency shifts, interference and diffraction. Motion history and numerical precision are finite. The notes on [light paths](docs/光路.md) and [sound](docs/声学.md) are in Chinese.

## Build and test

Edit [index.html](index.html) and [src/](src/). From the repository root, use Python 3.10+ to build the standalone HTML file and Node.js to run the tests.

```sh
python -B build.py
node tests/cones.cjs
node tests/audio.cjs
node tests/wind.cjs
```

## Credits and license

Sonao · [GitHub](https://github.com/Sonao-GitHub) · [Douyin](https://v.douyin.com/q_KUaQBb1Xc/)

The idea came from [millZach’s slow-light demo](https://github.com/millZach/agent-demos/tree/main/prompts/slow-light). The real-time rendering, interaction and audio were implemented independently for the browser. No code, models, video or audio from that demo are included.

The project uses a custom attribution and original-link license, version 1.0. It has no OSI approval. Commercial use, adaptations and closed-source versions are permitted. Include the full [LICENSE](LICENSE) and original work information when distributing the software or substantial portions of it. The Chinese text of LICENSE governs.

For public interactive versions, display the following credit clearly on the main screen or in an About or Credits view one click away. Keep the original link clickable and pointing directly to the repository, including in offline versions.

> Original work 《慢光实验场》 (Slow Light Lab) by Sonao · [View original](https://github.com/Sonao-GitHub/SlowLight)
