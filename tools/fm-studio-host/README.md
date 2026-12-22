# FM Studio Helper 2

Runs VST3 plugins for FM Studio. FM Studio (in the browser) sends audio and MIDI
over a local WebSocket on 127.0.0.1:47800, the plugin runs here, its own window
opens on the PC, and the sound goes back to FM Studio.

Built automatically by `.github/workflows/build-fm-studio-helper.yml` on every
push that changes this folder. The finished exe lands in
`public/studio/helper/FMStudioHelper.exe`.

Built with JUCE (https://juce.com), which is dual licensed (AGPLv3 or the JUCE
commercial licence). This helper's source is published in this repository
under the AGPLv3.
