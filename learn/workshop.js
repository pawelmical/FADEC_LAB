import { english, t } from './locale.js';
import { connectTraining, updateTraining, disconnectTraining } from '../lab.js';
import { HEADER, headerFor, translationUnit } from './c-abi.js';
import { lessons } from './lessons.js';
import { lessonScenarios } from './requirements.js';
import { DT, OFF, RUN, scenario } from './model.js';
import { WorkerClient } from './worker-client.js';

const byId = id => document.getElementById(id);
const source = byId('source');
const editorMount = byId('code-editor');
const polishHeader = '/* FADEC Lab — kontrakt C17 i kod sterownika zgodne z edytorem. */\n' + headerFor(pl => pl) + '\n';
const englishHeader = '/* FADEC Lab — C17 interface and controller code. */\n' + headerFor((_, en) => en) + '\n';
const exportedHeader = english ? englishHeader : polishHeader;
const initialCompilerStatus = t('Kompilator uruchamia się w przeglądarce. Pierwsze użycie pobiera ok. 29 MB z tej strony.', 'The compiler runs in your browser. The first build downloads about 29 MB from this site.');
let editor;
let problems = [];
let lastDiagnostics = '';
const scenarioChoice = byId('scenario-choice');
const chart = byId('trial-chart');
const ctx = chart.getContext('2d');
const entries = {};
const compiler = new WorkerClient(new URL('./compiler-worker.js', import.meta.url), undefined, 180000, value => {
  if (busy) state(t('Pobieranie narzędzi Clang… ', 'Downloading Clang… ') + Math.round(100 * value) + '%');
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
const number = (value, digits = 2) => value.toLocaleString(t('pl-PL', 'en-US'), {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const graphDefinitions = {
  fuel: { max: 1.3, label: 'kg/s', demand: sample => sample.input.demand, demandLabel: t('Żądanie dawki', 'Fuel demand') },
  n1: { max: 105, label: '%', demand: sample => 27 + 71 * sample.input.throttle, demandLabel: t('Cel N1', 'N1 target') },
  n2: { max: 105, label: '%' },
  egt: { max: 900, label: '°C' },
};

function state(message, tone = '') {
  byId('compiler-state').textContent = message;
  byId('compiler-state').dataset.tone = tone;
}

function diagnostics(message = '') {
  lastDiagnostics = message;
  const block = byId('compiler-diagnostics');
  block.hidden = !message;
  block.textContent = message;
  problems = [...message.matchAll(/(?:^|\n)(?:sterownik|controller)\.c:(\d+):(\d+): (fatal error|error|warning): (.+)/g)]
    .slice(0, 40).map(([, line, column, kind, description]) => ({
      line: Number(line), column: Number(column), severity: kind === 'warning' ? 'warning' : 'error', message: description,
    })).filter(problem => problem.line > 0 && problem.column > 0);
  editor?.showDiagnostics(problems);
  const target = problems.find(problem => problem.severity === 'error') ?? problems[0];
  const jump = byId('go-to-error');
  jump.hidden = !target || !editor;
  jump.textContent = target ? t('Przejdź do linii ', 'Go to line ') + target.line : '';
  jump.onclick = target ? () => editor?.jumpTo(target) : null;
}

function setSource(value, resetHistory = false) {
  source.value = value;
  editor?.setText(source.value, resetHistory);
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
  updateLanguageLink();
  trials = undefined;
  compiled = undefined;
  compiledText = undefined;
  cursor = 0;
  setSource(readDraft(item), true);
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
  byId('lesson-guide').querySelector('.lesson-hint').open = false;
  scenarioChoice.replaceChildren(...lessonScenarios[item.key].map(name => new Option(scenario[name].name, name)));
  byId('trace-signal').value = item.key === 'feedback' ? 'n1' : item.key === 'start' ? 'egt' : 'fuel';
  diagnostics();
  state(initialCompilerStatus);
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
  editor?.setReadOnly(value);
  byId('cancel-c').hidden = !value;
  transport();
}

function edit(code) {
  setSource(code);
  onEdit();
}

function onEdit() {
  saveDraft();
  if (lastDiagnostics) {
    diagnostics();
    if (!compiled) state(t('Kod został zmieniony. Skompiluj go ponownie.', 'Code changed. Compile again.'));
  }
  if (compiled && source.value !== compiledText) state(t('Edytujesz nową wersję. Przebiegi poniżej dotyczą poprzedniej kompilacji.', 'You are editing a new version. The traces show the previous build.'));
  else if (compiled) state(t('Kod jest zgodny z ostatnią kompilacją.', 'Code matches the last build.'), 'done');
  transport();
}

function fail(error) {
  if (/(?:sterownik|controller)\.c:\d+:\d+:/.test(error.message)) {
    state(t('Kompilacja zatrzymana. Sprawdź oznaczoną linię w edytorze.', 'Compilation stopped. Check the highlighted line.'), 'error');
  } else {
    state(t('Operacja nie powiodła się. Szczegóły są poniżej.', 'Operation failed. See details below.'), 'error');
  }
  diagnostics(error.message);
}

async function compileAndTest() {
  clearSession();
  const version = ++generation;
  const text = source.value;
  if (!text.trim() || new TextEncoder().encode(text).length > 32768) {
    fail(new Error(t('Wpisz kod o długości od 1 bajtu do 32 KB.', 'Enter between 1 byte and 32 KB of code.')));
    return;
  }
  trials = undefined;
  compiled = undefined;
  renderTrial();
  setBusy(true);
  diagnostics();
  state(t('Kompilowanie sterownika C…', 'Compiling C controller…'));
  try {
    const built = await compiler.call({ source: translationUnit(text) });
    if (version !== generation) return;
    state(t('Uruchamianie powtarzalnych prób…', 'Running repeatable tests…'));
    diagnostics(built.diagnostics);
    await runner.call({ op: 'load', bytes: built.bytes });
    if (version !== generation) return;
    const results = await runner.call({ op: 'tests', lesson: lesson.key });
    if (version !== generation) return;
    trials = results;
    compiled = built.bytes;
    compiledText = text;
    const checks = Object.values(trials).flatMap(trial => trial.checks);
    const passed = checks.filter(check => check.passed).length;
    state(t('Skompilowano. Testy: ', 'Compiled. Tests: ') + passed + ' / ' + checks.length + t(' zaliczonych.', ' passed.'),
      passed === checks.length ? 'done' : 'partial');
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
  byId('play-trace').textContent = session?.kind === 'replay' && session.running ? t('Wstrzymaj odtwarzanie', 'Pause replay') : t('Odtwórz na modelu', 'Replay on engine');
  byId('step-trace').disabled = !available || cursor >= trace.length - 1;
  byId('cursor-trace').disabled = !available;
  const manual = byId('manual-c');
  manual.disabled = busy || !compiled || source.value !== compiledText;
  manual.title = manual.disabled ? t('Najpierw skompiluj bieżący kod.', 'Compile the current code first.') : '';
  manual.textContent = session?.kind === 'manual' ? t('Wróć do sterowania silnikiem', 'Return to engine controls') : t('Podłącz kod do silnika', 'Connect to engine');
  byId('view-model').hidden = !session;
  byId('exit-trace').hidden = !session;
}

function renderTrial() {
  const trial = activeTrial();
  cursor = 0;
  byId('cursor-trace').max = Math.max(0, (trial?.trace.length || 1) - 1);
  byId('empty-chart').hidden = !!trial;
  chart.parentElement.classList.toggle('has-data', !!trial);
  byId('trace-legend').hidden = !trial;
  byId('trace-signal').disabled = !trial;
  const list = byId('test-results');
  list.replaceChildren();
  if (!trial) {
    const li = document.createElement('li');
    li.textContent = t('Wyniki pojawią się po uruchomieniu testów.', 'Run tests to see results.');
    list.append(li);
  }
  for (const check of trial?.checks ?? []) {
    const li = document.createElement('li');
    const canSeek = trial.trace.length > 0 && Number.isFinite(check.time);
    const entry = document.createElement(canSeek ? 'button' : 'div');
    if (canSeek) {
      entry.type = 'button';
      entry.addEventListener('click', () => seek(Math.round(check.time / DT), false));
    }
    entry.className = 'learn-button check-result';
    entry.dataset.failed = String(!check.passed);
    const mark = document.createElement('strong');
    mark.textContent = check.passed ? '✓' : '×';
    const detail = document.createElement('small');
    detail.textContent = (Number.isFinite(check.time) && !check.passed ? number(check.time) + ' s · ' : '') + check.detail;
    mark.setAttribute('aria-label', check.passed ? t('Zaliczono', 'Passed') : t('Nie zaliczono', 'Failed'));
    entry.append(mark, check.name, detail);
    li.append(entry);
    list.append(li);
  }
  renderCursor();
}

function showValues(sample) {
  const list = byId('sample-values');
  list.replaceChildren();
  if (!sample) return;
  const { input, command } = sample;
  const valid = (value, flag) => flag ? number(value) + '%' : t('nieważny', 'invalid');
  const values = [
    [t('Cykl / tryb wejściowy', 'Cycle / input mode'), number(input.time) + ' s / ' + modes[input.mode]],
    [t('Manetka / dawka zadana', 'Throttle / demand'), number(100 * input.throttle, 0) + '% / ' + number(input.demand, 3) + ' kg/s'],
    [t('N1 / EGT przed cyklem', 'N1 / EGT before cycle'), number(input.n1) + '% / ' + number(input.egt, 0) + ' °C'],
    ['N2 A / N2 B', valid(input.n2a, input.n2aValid) + ' / ' + valid(input.n2b, input.n2bValid)],
    [t('Paliwo poprzednie / polecenie', 'Previous flow / command'), number(input.previous, 3) + ' / ' + number(command.fuel, 3) + ' kg/s'],
    [t('Dawka po ograniczeniu', 'Applied fuel flow'), number(sample.fuel, 3) + ' kg/s'],
    [t('Rozrusznik / zapłon zastosowane', 'Starter / ignition applied'), sample.starter + ' / ' + sample.ignition],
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
  const y = value => height - 23 - value / max * (height - 41);
  const axisLabel = value => number(value, signal === 'fuel' ? 1 : 0) + ' ' + label;
  ctx.font = '10px monospace';
  const left = Math.ceil(ctx.measureText(axisLabel(max)).width) + 13;
  const x = t => left + t / duration * (width - left - 15);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a4b9c9';
  ctx.strokeStyle = '#29404e';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const value = max * i / 4;
    ctx.fillText(axisLabel(value), left - 7, y(value) + 3);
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
  function line(samples, getValue, color, dashed = false, strokeWidth = 1.7) {
    if (!samples.length) return;
    ctx.beginPath();
    ctx.setLineDash(dashed ? [5, 5] : []);
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth;
    samples.forEach((point, index) => {
      const px = x(point.time), py = y(getValue(point));
      if (index) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (hasDemand) line(trial.reference, demand, '#ffb274', true);
  line(trial.reference, point => point[signal], '#abb6fc', true, 3.2);
  line(trial.trace, point => point[signal], '#75e2ed');
  if (trial.trace.length) {
    const time = trial.trace[cursor].time;
    ctx.strokeStyle = '#d5ebf19e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(time), 12);
    ctx.lineTo(x(time), height - 22);
    ctx.stroke();
  }
}

function renderCursor() {
  const sample = activeTrial()?.trace[cursor];
  const slider = byId('cursor-trace');
  const label = sample ? number(sample.time) + ' s' : '—';
  slider.value = String(cursor);
  slider.style.setProperty('--throttle', (Number(slider.max) ? cursor / Number(slider.max) * 100 : 0) + '%');
  slider.setAttribute('aria-valuetext', label);
  byId('trace-time').textContent = label;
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
    connectTraining({ sample, running: false, label: t('Sterownik C', 'C controller'), toggle: togglePlayback, exit: clearSession, faults: [] });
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
  const version = ++generation;
  setBusy(true);
  state(t('Podłączanie skompilowanego kodu do silnika…', 'Connecting the controller to the engine…'));
  try {
    await runner.call({ op: 'load', bytes: compiled });
    if (version !== generation) return;
    const sample = await runner.call({ op: 'manual', lesson: lesson.key });
    if (version !== generation) return;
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
    const faults = lesson.key === 'start' ? [['hot', t('Gorący rozruch', 'Hot start')], ['hung', t('Zatrzymany wzrost N2', 'Hung start')]]
      : lesson.key === 'sensors' ? [['loss', t('Nieważny N2 A', 'Invalid N2 A')], ['freeze', t('Zamrożony N2 A', 'Frozen N2 A')]] : [];
    connectTraining({ sample, running: true, label: t('Sterownik C', 'C controller'), toggle: togglePlayback,
      exit: clearSession, throttle: 0, actions, faults });
    showValues(sample);
    state(t('Sterownik C podłączony. Użyj manetki w panelu silnika.', 'C controller connected. Use the throttle in the engine panel.'), 'done');
    location.hash = 'model';
  } catch (error) {
    if (version === generation) fail(error);
  } finally {
    if (version === generation) setBusy(false);
  }
}

async function restartManual(selected) {
  if (busy) return;
  if (selected.pending) {
    selected.restartRequested = true;
    return;
  }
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
    if (session === selected && selected.restartRequested) {
      selected.restartRequested = false;
      restartManual(selected);
    }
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
  state(t('Operacja przerwana.', 'Operation canceled.'));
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
  if (!/\.c$/i.test(file.name) || file.size > 32768 + Math.max(...[polishHeader, englishHeader].map(header => new TextEncoder().encode(header).length))) {
    fail(new Error(t('Wybierz plik .c. Kod sterownika może mieć do 32 KB bez kontraktu FADEC Lab.', 'Select a .c file. The controller can be up to 32 KB excluding the FADEC Lab header.')));
    return;
  }
  const item = lesson;
  try {
    const content = (await file.text()).replace(/\r\n/g, '\n');
    const prefix = [polishHeader, englishHeader].find(header => content.startsWith(header));
    const editable = prefix ? content.slice(prefix.length) : content;
    if (lesson === item && !busy) {
      if (new TextEncoder().encode(editable).length > 32768) {
        fail(new Error(t('Kod sterownika przekracza 32 KB.', 'Controller exceeds 32 KB.')));
      } else {
        edit(editable);
      }
    }
  } catch (error) {
    fail(error);
  }
};
byId('download-c').onclick = () => {
  const url = URL.createObjectURL(new Blob([exportedHeader, source.value], { type: 'text/plain;charset=utf-8' }));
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
const narrowLayout = matchMedia('(max-width: 760px)');
byId('lesson-guide').open = !narrowLayout.matches;
narrowLayout.addEventListener('change', event => { byId('lesson-guide').open = !event.matches; });
const requested = new URLSearchParams(location.search).get('lesson');
choose(lessons.find(item => item.key === requested) ?? lessons[0]);

function updateLanguageLink() {
  const target = new URL(english ? './' : 'en.html', location.href);
  if (lesson !== lessons[0]) target.searchParams.set('lesson', lesson.key);
  target.hash = location.hash;
  byId('language').href = target;
}
window.addEventListener('hashchange', updateLanguageLink);
import('./code-editor.js').then(({ codeEditor }) => {
  editor = codeEditor(editorMount, {
    text: source.value, readOnly: busy,
    onChange(value) { source.value = value; onEdit(); },
    onRun() { if (!busy) compileAndTest(); },
  });
  source.hidden = true;
  editorMount.hidden = false;
  diagnostics(lastDiagnostics);
}).catch(error => console.warn(t('Użyto podstawowego edytora tekstu:', 'Using basic text editor'), error));
requestAnimationFrame(animate);
