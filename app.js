const notes = [
  { name: "C4", midi: 60 },
  { name: "D4", midi: 62 },
  { name: "E4", midi: 64 },
  { name: "F4", midi: 65 },
  { name: "G4", midi: 67 },
  { name: "A4", midi: 69 },
  { name: "B4", midi: 71 },
  { name: "C5", midi: 72 }
];

const audioToggle = document.getElementById("audioToggle");
const waveformSelect = document.getElementById("waveform");
const cutoffInput = document.getElementById("cutoff");
const resonanceInput = document.getElementById("resonance");
const attackInput = document.getElementById("attack");
const releaseInput = document.getElementById("release");
const masterInput = document.getElementById("master");
const keyboardEl = document.getElementById("keyboard");
const scope = document.getElementById("scope");
const sctx = scope.getContext("2d");

const cutoffValue = document.getElementById("cutoffValue");
const resonanceValue = document.getElementById("resonanceValue");
const attackValue = document.getElementById("attackValue");
const releaseValue = document.getElementById("releaseValue");
const masterValue = document.getElementById("masterValue");

const state = {
  context: null,
  master: null,
  filter: null,
  analyser: null,
  activeVoices: new Map(),
  byteBuffer: null,
  started: false
};

function midiToFreq(midi) {
  return 440 * (2 ** ((midi - 69) / 12));
}

function syncLabels() {
  cutoffValue.textContent = `${Number(cutoffInput.value).toFixed(0)} Hz`;
  resonanceValue.textContent = Number(resonanceInput.value).toFixed(1);
  attackValue.textContent = `${Number(attackInput.value).toFixed(3)} s`;
  releaseValue.textContent = `${Number(releaseInput.value).toFixed(2)} s`;
  masterValue.textContent = `${Math.round(Number(masterInput.value) * 100)}%`;
}

function setupAudio() {
  if (state.context) {
    return;
  }

  const context = new AudioContext();
  const master = context.createGain();
  const filter = context.createBiquadFilter();
  const analyser = context.createAnalyser();

  master.gain.value = Number(masterInput.value);
  filter.type = "lowpass";
  filter.frequency.value = Number(cutoffInput.value);
  filter.Q.value = Number(resonanceInput.value);

  analyser.fftSize = 2048;

  master.connect(filter);
  filter.connect(analyser);
  analyser.connect(context.destination);

  state.context = context;
  state.master = master;
  state.filter = filter;
  state.analyser = analyser;
  state.byteBuffer = new Uint8Array(analyser.fftSize);
}

function createVoice(noteName, midi) {
  if (!state.context) {
    return;
  }

  if (state.activeVoices.has(noteName)) {
    return;
  }

  const osc = state.context.createOscillator();
  const gain = state.context.createGain();
  const now = state.context.currentTime;
  const attack = Number(attackInput.value);

  osc.type = waveformSelect.value;
  osc.frequency.value = midiToFreq(midi);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.9, now + Math.max(attack, 0.005));

  osc.connect(gain);
  gain.connect(state.master);
  osc.start(now);

  state.activeVoices.set(noteName, { osc, gain });
}

function stopVoice(noteName) {
  if (!state.context) {
    return;
  }

  const voice = state.activeVoices.get(noteName);
  if (!voice) {
    return;
  }

  const now = state.context.currentTime;
  const release = Number(releaseInput.value);
  voice.gain.gain.cancelScheduledValues(now);
  voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, 0.0001), now);
  voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + release);
  voice.osc.stop(now + release + 0.03);

  state.activeVoices.delete(noteName);
}

function renderKeyboard() {
  keyboardEl.textContent = "";

  for (const note of notes) {
    const key = document.createElement("button");
    key.type = "button";
    key.className = "key";
    key.textContent = note.name;

    const activate = () => {
      if (!state.context) {
        setupAudio();
      }
      if (state.context.state === "suspended") {
        state.context.resume();
      }
      createVoice(note.name, note.midi);
      key.classList.add("active");
    };

    const release = () => {
      stopVoice(note.name);
      key.classList.remove("active");
    };

    key.addEventListener("pointerdown", activate);
    key.addEventListener("pointerup", release);
    key.addEventListener("pointerleave", release);
    key.addEventListener("pointercancel", release);

    keyboardEl.appendChild(key);
  }
}

function drawScope() {
  requestAnimationFrame(drawScope);

  const w = scope.width;
  const h = scope.height;

  const bg = sctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#091328");
  bg.addColorStop(1, "#050913");
  sctx.fillStyle = bg;
  sctx.fillRect(0, 0, w, h);

  if (!state.analyser || !state.byteBuffer) {
    sctx.fillStyle = "#8fa7d6";
    sctx.font = "600 18px sans-serif";
    sctx.fillText("Start audio to view waveform", 24, 36);
    return;
  }

  state.analyser.getByteTimeDomainData(state.byteBuffer);

  sctx.strokeStyle = "#59f0bd";
  sctx.lineWidth = 2;
  sctx.beginPath();

  for (let i = 0; i < state.byteBuffer.length; i += 1) {
    const x = (i / (state.byteBuffer.length - 1)) * w;
    const y = (state.byteBuffer[i] / 255) * h;
    if (i === 0) {
      sctx.moveTo(x, y);
    } else {
      sctx.lineTo(x, y);
    }
  }

  sctx.stroke();
}

function syncAudioParams() {
  syncLabels();

  if (!state.context) {
    return;
  }

  const now = state.context.currentTime;
  state.master.gain.setTargetAtTime(Number(masterInput.value), now, 0.03);
  state.filter.frequency.setTargetAtTime(Number(cutoffInput.value), now, 0.03);
  state.filter.Q.setTargetAtTime(Number(resonanceInput.value), now, 0.03);

  for (const voice of state.activeVoices.values()) {
    voice.osc.type = waveformSelect.value;
  }
}

audioToggle.addEventListener("click", async () => {
  setupAudio();
  if (!state.context) {
    return;
  }

  if (state.context.state === "running") {
    await state.context.suspend();
    audioToggle.textContent = "Resume Audio Engine";
  } else {
    await state.context.resume();
    audioToggle.textContent = "Pause Audio Engine";
  }
});

[waveformSelect, cutoffInput, resonanceInput, attackInput, releaseInput, masterInput].forEach((el) => {
  el.addEventListener("input", syncAudioParams);
  el.addEventListener("change", syncAudioParams);
});

renderKeyboard();
syncLabels();
drawScope();
