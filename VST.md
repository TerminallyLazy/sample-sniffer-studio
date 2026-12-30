# Bounce through a local VST3 effect

Use the local studio to process up to two minutes of stereo audio with an installed effect. The browser sends the selected audio to the bridge on your own computer. The bridge returns a 44.1 kHz, 16-bit stereo WAV of the same length. Include time for any delay or reverb tail in your selection.

Only approve effects you trust. Inspecting or bouncing loads the plug-in as native code with your user permissions. A separate process limits the impact of a crash but provides no security sandbox. Plug-ins can use your files and network. The studio never scans your plug-in directories. It lists only the effects you name.

## Set up on macOS or Linux

From the Sample Sniffer folder, create an optional Python environment once. Python 3.12 works with this host.

```sh
python3 -m venv "$HOME/.sample-sniffer/vst"
"$HOME/.sample-sniffer/vst/bin/python" -m pip install "pedalboard==0.9.26"
```

Replace the example path with an installed effect. For multiple effects, separate the absolute paths with a colon. Start the studio in the same Terminal window each time.

```sh
export SNIFFER_PYTHON="$HOME/.sample-sniffer/vst/bin/python"
export SNIFFER_VST3="/Library/Audio/Plug-Ins/VST3/My Effect.vst3"
node bridge/server.mjs
```

On Linux, an example path is `$HOME/.vst3/My Effect.vst3`. On macOS, select the `.vst3` bundle itself.

## Set up on Windows

Use PowerShell in the Sample Sniffer folder. Replace the example effect path. Complete the first two commands once. For multiple effects, separate the absolute paths with a semicolon.

```powershell
py -3.12 -m venv "$HOME\.sample-sniffer\vst"
& "$HOME\.sample-sniffer\vst\Scripts\python.exe" -m pip install "pedalboard==0.9.26"
$env:SNIFFER_PYTHON = "$HOME\.sample-sniffer\vst\Scripts\python.exe"
$env:SNIFFER_VST3 = "C:\Program Files\Common Files\VST3\My Effect.vst3"
node bridge/server.mjs
```

## Use the effect

1. Open the local URL printed in the terminal. Keep the terminal running.
2. In **Effects**, choose a mixer channel and open **VST3**. Select the rebuild, the current pattern, a channel or the target recording. Your choices depend on the loaded session.
3. Adjust the start and end times in seconds. The initial range follows your selection and stops at two minutes. A pattern uses one complete bar. Select **Play input** to hear the dry signal before applying the plug-in.
4. Select a trusted effect and choose **Inspect**. Each slider spans the plug-in's normalized range. The midpoint of a frequency control may differ from the arithmetic midpoint in hertz.
5. Adjust the sliders and choose **Bounce effect**. Switch between **A · Input** and **B · Effect** while playing to compare the same passage, then choose **Save WAV**. Changing a control clears the previous result. The project stays intact.

This host supports offline stereo VST3 effects. MIDI instruments, live inserts, plug-in editor windows, sidechains and VST2 require a different host. The studio exposes up to 512 named controls. Each job loads a fresh instance. The hosted website and agent tools cannot launch the native host.

If an effect fails to load, check the approved path and activate the effect in its usual host. Ensure the plug-in and Python use compatible processor architectures. The bridge stops inspection after 30 seconds and bounce after 120 seconds. To remove native access, stop the bridge and restart with `SNIFFER_VST3` unset.
