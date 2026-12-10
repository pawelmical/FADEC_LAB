import { connectTraining, updateTraining, disconnectTraining } from '../lab.js';
import { HEADER, translationUnit } from './c-abi.js';
import { lessons } from './lessons.js';
import { lessonScenarios } from './requirements.js';
import { DT, OFF, RUN, scenario } from './model.js';
import { WorkerClient } from './worker-client.js';

const byId = id => document.getElementById(id);
const source = byId('source');
const scenarioChoice = byId('scenario-choice');
const chart = byId('trial-chart');
const ctx = chart.getContext('2d');
const entries = {};
const compiler = new WorkerClient(new URL('./compiler-worker.js', import.meta.url), undefined, 75000, value => {
  if (busy) state('Pobieranie narzędzi Clang… ' + Math.round(100 * value) + '%');
});
const runner = new WorkerClient(new URL('./controller-worker.js', import.meta.url), { type: 'module' }, 3500);

let lesson;
let trials;
let compiled;
let compiledText;
let cursor = 0;
let busy = false;
let session;
let generation = 0;

const modes = ['OFF', 'START', 'RUN', 'STOP'];
const number = (value, digits = 2) => value.toLocaleString('pl-PL', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const graphDefinitions = {
  fuel: { max: 1.3, label: 'kg/s', demand: sample => sample.input.demand, demandLabel: 'Żądanie dawki' },
  n1: { max: 105, label: '%', demand: sample => 27 + 71 * sample.input.throttle, demandLabel: 'Cel N1' },
  n2: { max: 105, label: '%' },
  egt: { max: 900, label: '°C' },
};

function state(message, tone = '') {
  byId('compiler-state').textContent = message;
  byId('compiler-state').dataset.tone = tone;
}

function diagnostics(message = '') {
  const block = byId('compiler-diagnostics');
  block.hidden = !message;
  block.textContent = message;
}

function clearSession() {
  const previous = session;
  session = null;
  if (previous?.kind === 'manual') {
    // Drop the instance even if a tick is stuck. The compiled bytes stay available.
    runner.stop();
  }
  disconnectTraining();
  transport();
  showValues(activeTrial()?.trace[cursor]);
}

function saveDraft() {
  try {
    localStorage.setItem('fadec-c-' + lesson.key, source.value);
  } catch {
    // Private mode may block writes; the current editor is still usable.
  }
}

function readDraft(item) {
  try {
    return localStorage.getItem('fadec-c-' + item.key) ?? item.scaffold;
  } catch {
    return item.scaffold;
  }
}

function choose(item) {
  clearSession();
  lesson = item;
  trials = undefined;
  compiled = undefined;
  compiledText = undefined;
  cursor = 0;
  source.value = readDraft(item);
  for (const [key, button] of Object.entries(entries)) button.setAttribute('aria-pressed', String(key === item.key));
  byId('lesson-name').textContent = item.name;
  byId('lesson-summary').textContent = item.summary;
  byId('lesson-difficulty').textContent = item.difficulty;
  byId('lesson-hint').textContent = item.hint;
  const list = byId('lesson-steps');
  list.replaceChildren(...item.steps.map(text => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
  list.nextElementSibling.open = false;
  scenarioChoice.replaceChildren(...lessonScenarios[item.key].map(name => new Option(scenario[name].name, name)));
  byId('trace-signal').value = item.key === 'feedback' ? 'n1' : item.key === 'start' ? 'egt' : 'fuel';
  diagnostics();
  state('Kod jest kompilowany w przeglądarce. Przy pierwszym uruchomieniu pobierany jest Clang (ok. 29 MB).');
  renderTrial();
}

function activeTrial() {
  return trials?.[scenarioChoice.value];
}

function setBusy(value) {
  busy = value;
  for (const button of Object.values(entries)) button.disabled = value;
  for (const id of ['compile-c', 'solution-c', 'reset-c', 'import-c']) byId(id).disabled = value;
  source.readOnly = value;
  byId('cancel-c').hidden = !value;
  transport();
}

function edit(code) {
  source.value = code;
  onEdit();
}

function onEdit() {
  saveDraft();
  if (compiled && source.value !== compiledText) state('Edytujesz nową wersję. Przebiegi poniżej dotyczą poprzedniej kompilacji.');
  else if (compiled) state('Kod jest zgodny z ostatnią kompilacją.', 'done');
  transport();
}

function fail(error) {
  state('Operacja nie powiodła się.', 'error');
  diagnostics(error.message);
}

async function compileAndTest() {
  clearSession();
  const version = ++generation;
  const text = source.value;
  if (!text.trim() || new TextEncoder().encode(text).length > 32768) {
    fail(new Error('Wpisz kod o długości od 1 bajtu do 32 KB.'));
    return;
  }
  trials = undefined;
  compiled = undefined;
  renderTrial();
  setBusy(true);
  diagnostics();
  state('Kompilowanie sterownika C…');
  try {
    const built = await compiler.call({ source: translationUnit(text) });
    if (version !== generation) return;
    state('Uruchamianie powtarzalnych prób…');
    diagnostics(built.diagnostics);
    await runner.call({ op: 'load', bytes: built.bytes });
    trials = await runner.call({ op: 'tests', lesson: lesson.key });
    if (version !== generation) return;
    compiled = built.bytes;
    compiledText = text;
    const checks = Object.values(trials).flatMap(trial => trial.checks);
    const passed = checks.filter(check => check.passed).length;
    state('Skompilowano. Testy: ' + passed + ' / ' + checks.length + ' zaliczonych.', passed === checks.length ? 'done' : '');
    if (!activeTrial()?.trace.length) cursor = 0;
    renderTrial();
  } catch (error) {
    if (version === generation) fail(error);
  } finally {
    if (version === generation) setBusy(false);
  }
}

function transport() {
  const trace = activeTrial()?.trace;
  const available = !!trace?.length && !busy;
  byId('play-trace').disabled = !available;
  byId('play-trace').textContent = session?.kind === 'replay' && session.running ? 'Wstrzymaj odtwarzanie' : 'Odtwórz na modelu';
  byId('step-trace').disabled = !available || cursor >= trace.length - 1;
  byId('cursor-trace').disabled = !available;
  byId('manual-c').disabled = busy || !compiled || source.value !== compiledText;
  byId('view-model').hidden = !session;
  byId('exit-trace').hidden = !session;
}

function renderTrial() {
  const trial = activeTrial();
  cursor = 0;
  byId('cursor-trace').max = Math.max(0, (trial?.trace.length || 1) - 1);
  byId('empty-chart').hidden = !!trial;
  const list = byId('test-results');
  list.replaceChildren();
  if (!trial) {
    const li = document.createElement('li');
    li.textContent = 'Wyniki pojawią się po uruchomieniu testów.';
    list.append(li);
  }
  for (const check of trial?.checks ?? []) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'learn-button';
    button.dataset.failed = String(!check.passed);
    button.disabled = !trial.trace.length || !Number.isFinite(check.time);
    button.addEventListener('click', () => seek(Math.round(check.time / DT), false));
    const mark = document.createElement('strong');
    mark.textContent = check.passed ? '✓' : '×';
    const detail = document.createElement('small');
    detail.textContent = (Number.isFinite(check.time) && !check.passed ? number(check.time) + ' s · ' : '') + check.detail;
    button.append(mark, check.name, detail);
    li.append(button);
    list.append(li);
  }
  renderCursor();
}

function showValues(sample) {
  const list = byId('sample-values');
  list.replaceChildren();
  if (!sample) return;
  const { input, command } = sample;
  const valid = (value, flag) => flag ? number(value) + '%' : 'nieważny';
  const values = [
    ['Cykl / tryb wejściowy', number(input.time) + ' s / ' + modes[input.mode]],
    ['Manetka / dawka zadana', number(100 * input.throttle, 0) + '% / ' + number(input.demand, 3) + ' kg/s'],
    ['N1 / EGT przed cyklem', number(input.n1) + '% / ' + number(input.egt, 0) + ' °C'],
    ['N2 A / N2 B', valid(input.n2a, input.n2aValid) + ' / ' + valid(input.n2b, input.n2bValid)],
    ['Paliwo poprzednie / polecenie', number(input.previous, 3) + ' / ' + number(command.fuel, 3) + ' kg/s'],
    ['Dawka po ograniczeniu', number(sample.fuel, 3) + ' kg/s'],
    ['Rozrusznik / zapłon zastosowane', sample.starter + ' / ' + sample.ignition],
  ];
  for (const [label, value] of values) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    list.append(dt, dd);
  }
}

function graph() {
  const width = chart.clientWidth, height = chart.clientHeight;
  if (!width || !height || !ctx) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (chart.width !== Math.round(width * ratio) || chart.height !== Math.round(height * ratio)) {
    chart.width = Math.round(width * ratio);
    chart.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const trial = activeTrial();
  const signal = byId('trace-signal').value;
  const { max, label, demand, demandLabel } = graphDefinitions[signal];
  const hasDemand = !!demand && (signal !== 'n1' || lesson.key === 'feedback');
  byId('trace-demand').hidden = !hasDemand;
  byId('trace-demand').textContent = demandLabel || '';
  if (!trial) return;
  const duration = scenario[scenarioChoice.value].duration;
  const x = t => 51 + t / duration * (width - 63);
  const y = value => height - 23 - value / max * (height - 41);
  ctx.font = '10px monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a4b9c9';
  ctx.strokeStyle = '#29404e';
  for (let i = 0; i <= 4; i++) {
    const value = max * i / 4;
    ctx.fillText(number(value, signal === 'fuel' ? 1 : 0) + ' ' + label, 46, y(value) + 3);
    ctx.beginPath();
    ctx.moveTo(x(0), y(value));
    ctx.lineTo(x(duration), y(value));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    const time = duration * i / 4;
    ctx.fillText(number(time, 1) + ' s', Math.min(width - 18, x(time)), height - 7);
  }
  function line(samples, getValue, color, dashed = false) {
    if (!samples.length) return;
    ctx.beginPath();
    ctx.setLineDash(dashed ? [5, 5] : []);
    ctx.strokeStyle = color;
    samples.forEach((point, index) => {
      const px = x(point.time), py = y(getValue(point));
      if (index) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (hasDemand) line(trial.reference, demand, '#ffb274', true);
  line(trial.reference, point => point[signal], '#abb6fc');
  line(trial.trace, point => point[signal], '#75e2ed');
  if (trial.trace.length) {
    const time = trial.trace[cursor].time;
    ctx.strokeStyle = '#d5ebf19e';
    ctx.beginPath();
    ctx.moveTo(x(time), 12);
    ctx.lineTo(x(time), height - 22);
    ctx.stroke();
  }
}

function renderCursor() {
  const sample = activeTrial()?.trace[cursor];
  byId('cursor-trace').value = String(cursor);
  byId('trace-time').textContent = sample ? number(sample.time) + ' s' : '—';
  if (!session || session.kind !== 'manual') showValues(sample);
  graph();
  transport();
}

function seek(index, attach) {
  const trace = activeTrial()?.trace;
  if (!trace?.length) return;
  if (attach && session?.kind !== 'replay') {
    clearSession();
    const sample = trace[Math.max(0, Math.min(trace.length - 1, index))];
    session = { kind: 'replay', running: false, carry: 0 };
    connectTraining({ sample, running: false, label: 'Sterownik C', toggle: togglePlayback, exit: clearSession, faults: [] });
  }
  cursor = Math.max(0, Math.min(trace.length - 1, index));
  if (session?.kind === 'replay') {
    if (cursor === trace.length - 1) session.running = false;
    updateTraining(trace[cursor], { running: session.running });
  }
  renderCursor();
}

function togglePlayback() {
  if (!session) return;
  const selected = session;
  selected.running = !selected.running;
  selected.carry = 0;
  if (selected.kind === 'replay') {
    const trace = activeTrial().trace;
    if (selected.running && cursor >= trace.length - 1) cursor = 0;
    seek(cursor, true);
  } else {
    updateTraining(selected.sample, { running: selected.running, throttle: selected.situation.throttle });
  }
  transport();
}

async function enterManual() {
  if (session?.kind === 'manual') {
    location.hash = 'model';
    return;
  }
  clearSession();
  setBusy(true);
  try {
    await runner.call({ op: 'load', bytes: compiled });
    const sample = await runner.call({ op: 'manual', lesson: lesson.key });
    const selected = { kind: 'manual', running: true, carry: 0, sample, situation: { throttle: 0 } };
    session = selected;
    const actions = {
      start() {
        if (selected.sample.mode !== OFF) return;
        // Restart the whole exercise after the existing controller has completed a start.
        if (lesson.key !== 'start' || selected.started) {
          restartManual(selected);
          return;
        }
        selected.started = true;
        selected.situation.start = true;
        selected.situation.stop = false;
        selected.running = true;
      },
      stop() {
        selected.situation.stop = true;
        selected.situation.start = false;
        selected.running = true;
      },
      throttle(value) {
        selected.situation.throttle = value;
        updateTraining(selected.sample, { running: selected.running, throttle: value });
      },
      fault(value) { selected.situation.fault = value; },
    };
    const faults = lesson.key === 'start' ? [['hot', 'Gorący rozruch'], ['hung', 'Zatrzymany wzrost N2']]
      : lesson.key === 'sensors' ? [['loss', 'Nieważny N2 A'], ['freeze', 'Zamrożony N2 A']] : [];
    connectTraining({ sample, running: true, label: 'Sterownik C', toggle: togglePlayback,
      exit: clearSession, throttle: 0, actions, faults });
    showValues(sample);
    location.hash = 'model';
  } catch (error) {
    fail(error);
  } finally {
    setBusy(false);
  }
}

async function restartManual(selected) {
  if (selected.pending || busy) return;
  selected.pending = true;
  try {
    selected.sample = await runner.call({ op: 'manual', lesson: lesson.key });
    if (session !== selected) return;
    selected.situation.start = selected.sample.mode === OFF;
    selected.situation.stop = false;
    selected.situation.throttle = 0;
    selected.running = true;
    updateTraining(selected.sample, { running: true, throttle: 0 });
  } catch (error) {
    if (session === selected) stopManualOnError(error);
  } finally {
    selected.pending = false;
  }
}

function stopManualOnError(error) {
  clearSession();
  fail(error);
  location.hash = 'programuj';
}

async function manualTicks(selected, count) {
  selected.pending = true;
  const situation = { ...selected.situation };
  selected.situation.start = false;
  try {
    const batch = await runner.call({ op: 'ticks', count, situation }, 1000);
    if (session !== selected) return;
    selected.sample = batch.at(-1);
    updateTraining(selected.sample, { running: selected.running, throttle: selected.situation.throttle });
    const bucket = Math.floor(selected.sample.time * 8);
    if (selected.sampleBucket !== bucket) {
      selected.sampleBucket = bucket;
      showValues(selected.sample);
    }
  } catch (error) {
    if (session === selected) stopManualOnError(error);
  } finally {
    selected.pending = false;
  }
}

let previousFrame;
function animate(now) {
  const elapsed = Math.min(.12, ((now - (previousFrame ?? now)) / 1000));
  previousFrame = now;
  const selected = session;
  if (selected?.running) {
    selected.carry = Math.min(.24, selected.carry + elapsed);
    const count = Math.floor(selected.carry / DT);
    if (count && !selected.pending) {
      selected.carry -= count * DT;
      if (selected.kind === 'replay') seek(cursor + count, true);
      else manualTicks(selected, count);
    }
  }
  requestAnimationFrame(animate);
}

for (const item of lessons) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'learn-button';
  button.textContent = item.name;
  button.addEventListener('click', () => choose(item));
  byId('lesson-nav').append(button);
  entries[item.key] = button;
}
byId('c-contract').textContent = HEADER;
byId('compile-c').onclick = compileAndTest;
byId('cancel-c').onclick = () => {
  generation++;
  compiler.stop();
  runner.stop();
  setBusy(false);
  state('Operacja przerwana.');
};
byId('solution-c').onclick = () => edit(lesson.solution);
byId('reset-c').onclick = () => edit(lesson.scaffold);
source.addEventListener('input', onEdit);
source.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !busy) compileAndTest();
});
byId('import-c').onclick = () => byId('source-file').click();
byId('source-file').onchange = async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  if (!/\.c$/i.test(file.name) || file.size > 32768) {
    fail(new Error('Wybierz plik z rozszerzeniem .c i rozmiarem do 32 KB.'));
    return;
  }
  const item = lesson;
  try {
    const content = await file.text();
    if (lesson === item && !busy) edit(content);
  } catch (error) {
    fail(error);
  }
};
byId('download-c').onclick = () => {
  const url = URL.createObjectURL(new Blob([source.value], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'fadec-' + lesson.key + '.c';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
scenarioChoice.onchange = () => { clearSession(); renderTrial(); };
byId('trace-signal').onchange = graph;
byId('cursor-trace').oninput = event => {
  if (session?.kind === 'replay') session.running = false;
  seek(Number(event.target.value), false);
};
byId('play-trace').onclick = () => {
  if (session?.kind !== 'replay') seek(cursor, true);
  togglePlayback();
};
byId('step-trace').onclick = () => {
  if (session?.kind === 'replay') session.running = false;
  seek(cursor + 1, true);
};
byId('manual-c').onclick = enterManual;
byId('exit-trace').onclick = clearSession;
new ResizeObserver(graph).observe(chart);
choose(lessons[0]);
requestAnimationFrame(animate);
