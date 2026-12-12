import { t } from './learn/locale.js';
import { createEngine } from './engine.js';
import { OFF, START, RUN, STOP, DT } from './learn/model.js';

const byId = id => document.getElementById(id);
const parts = [
  { label: t('Wentylator', 'Fan'), anchor: [-3.65, 1.99, .75], description: t('Wał N1 napędza przedni wentylator. Większość powietrza omija rdzeń silnika i wytwarza ciąg.', 'The low-pressure shaft (N1) drives the fan. Most of the air bypasses the core and provides thrust.') },
  { label: t('Sprężarka', 'Compressor'), anchor: [-1.81, -2.02, .38], description: t('Stopnie sprężarki podnoszą ciśnienie powietrza przed spalaniem. Pokazane stopnie wysokiego ciśnienia obracają się z wałem N2.', 'The compressor raises air pressure before combustion. The high-pressure stages turn with the N2 shaft.') },
  { label: t('Komora spalania', 'Combustor'), anchor: [.25, 1.70, .31], description: t('Wtryskiwacze podają paliwo do sprężonego powietrza. Gorące spaliny przepływają dalej przez turbiny.', 'Injectors spray fuel into compressed air. Hot combustion gases flow through the turbines.') },
  { label: t('Turbiny', 'Turbines'), anchor: [2.26, -1.59, .54], description: t('Turbiny odbierają energię spalinom. Przednie stopnie napędzają wał N2, a tylne wał N1 i wentylator.', 'The turbines extract energy from the exhaust gases. The front stages drive N2 and the rear stages drive N1 and the fan.') },
];

let engine;
try {
  engine = createEngine(byId('scene'), byId('annotations'), parts);
} catch (error) {
  console.warn(t('Nie udało się uruchomić widoku WebGL', 'WebGL initialization failed'), error);
  byId('fallback').hidden = false;
  byId('view-label').textContent = t('WIDOK STATYCZNY', 'STATIC VIEW');
  byId('view-hints').hidden = true;
  byId('cut').parentElement.hidden = true;
}

const partButtons = parts.map(({ label }, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'part-button';
  button.textContent = label;
  button.addEventListener('click', () => selectPart(index));
  byId('parts').append(button);
  return button;
});

function selectPart(index) {
  partButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  byId('part-title').textContent = parts[index].label;
  byId('part-text').textContent = parts[index].description;
  engine?.select(index);
}
selectPart(0);

function toggle(button, callback) {
  const pressed = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(pressed));
  callback(pressed);
}
byId('cut').addEventListener('click', event => toggle(event.currentTarget, value => engine?.cut(value)));
byId('flow').addEventListener('click', event => toggle(event.currentTarget, value => engine?.flow(value)));
byId('camera').addEventListener('click', () => engine?.resetView());
byId('zoom-in').addEventListener('click', () => engine?.adjustZoom(1.16));
byId('zoom-out').addEventListener('click', () => engine?.adjustZoom(1 / 1.16));

const channels = [
  { key: 'n1', label: t('N1 · Wał niskiego ciśnienia', 'N1 · Low-pressure spool'), unit: '%', range: [0, 105], color: '#70dfed', note: t('Wentylator i turbina niskiego ciśnienia', 'Fan and low-pressure turbine') },
  { key: 'n2', label: t('N2 · Wał wysokiego ciśnienia', 'N2 · High-pressure spool'), unit: '%', range: [0, 105], color: '#9aaafa', note: t('Rdzeń silnika', 'Engine core') },
  { key: 'egt', label: t('EGT · Temperatura spalin', 'EGT · Exhaust gas temperature'), unit: '°C', range: [0, 900], color: '#f5ae73', note: t('Za turbiną', 'Downstream of the turbine') },
  { key: 'fuel', label: t('Przepływ paliwa', 'Fuel flow'), unit: 'kg/s', range: [0, 1.4], color: '#7ee5be', note: t('Dawka wyznaczona przez FADEC', 'Fuel flow set by FADEC') },
];
const gauges = channels.map(channel => {
  const element = document.createElement('article');
  element.className = 'metric';
  element.innerHTML = '<div class="metric-label"></div><strong class="metric-number"><span></span><span class="metric-unit"></span></strong><small></small><canvas aria-hidden="true"></canvas>';
  element.querySelector('.metric-label').textContent = channel.label;
  element.querySelector('.metric-unit').textContent = channel.unit;
  element.querySelector('small').textContent = channel.note;
  const canvas = element.querySelector('canvas');
  byId('gauges').append(element);
  return { ...channel, number: element.querySelector('.metric-number > span'), canvas, ctx: canvas.getContext('2d'), history: [] };
});

const fresh = () => ({ n1: 0, n2: 0, egt: 20, fuel: 0, phase: 'off', elapsed: 0, throttle: 0 });
let sim = fresh();
let paused = false;
let lastFrame = 0;
let lastSample = 0;
let training;

const status = {
  off: [t('WYŁĄCZONY', 'OFF'), '', t('Gotowy do rozruchu', 'Ready to start'), t('Po uruchomieniu obserwuj N2. Sterownik poda paliwo po rozpędzeniu sprężarki wysokiego ciśnienia.', 'Watch N2 during startup. The controller adds fuel once the high-pressure compressor is spinning fast enough.')],
  crank: [t('ROZRUCH', 'STARTING'), 'warm', t('Rozrusznik rozpędza N2', 'Starter spins up N2'), t('FADEC czeka, aż obroty rdzenia osiągną próg podania paliwa w modelu.', 'FADEC waits for the core to reach the fuel introduction speed set in this model.')],
  ignition: [t('ROZRUCH', 'STARTING'), 'warm', t('Paliwo i zapłon', 'Fuel and ignition'), t('Temperatura spalin rośnie. Turbina zaczyna napędzać sprężarkę, a wentylator nabiera obrotów.', 'Exhaust gas temperature rises. The turbine starts driving the compressor and the fan speeds up.')],
  idle: [t('BIEG JAŁOWY', 'IDLE'), 'run', t('Utrzymywanie biegu jałowego', 'Holding idle'), t('FADEC dostosowuje przepływ paliwa, by utrzymać stabilne obroty. Przesuń manetkę, aby zażądać większego ciągu.', 'FADEC adjusts fuel flow to keep the engine speed steady. Advance the throttle to request more thrust.')],
  ramp: [t('PRACA', 'RUNNING'), 'run', t('Ograniczenie tempa wzrostu dawki', 'Limiting the rise in fuel flow'), t('Żądanie rośnie natychmiast. FADEC zwiększa przepływ paliwa stopniowo, a wirniki rozpędzają się z opóźnieniem.', 'Demand jumps immediately. FADEC increases fuel flow gradually and the spools take time to accelerate.')],
  steady: [t('PRACA', 'RUNNING'), 'run', t('Dawka odpowiada żądaniu ciągu', 'Fuel flow matches demand'), t('Przepływ paliwa jest już blisko wartości docelowej. Przy stałym położeniu manetki N1 i N2 stabilizują się na nowych obrotach.', 'Fuel flow is close to its target. Hold the throttle steady as N1 and N2 settle at their new speeds.')],
  stop: [t('WYGASZANIE', 'SHUTDOWN'), 'warm', t('Dopływ paliwa odcięty', 'Fuel cut off'), t('Wirniki nadal obracają się siłą bezwładności, a temperatura spalin spada.', 'The spools coast down as exhaust gas temperature falls.')],
};

function setPhase(phase) {
  sim.phase = phase;
  sim.elapsed = 0;
}

const approach = (value, target, time, dt) => target + (value - target) * Math.exp(-dt / time);
function step(dt) {
  sim.elapsed += dt;
  if (sim.phase === 'crank') {
    sim.n2 = approach(sim.n2, 30, 1.45, dt);
    sim.n1 = approach(sim.n1, 7, 2.4, dt);
    if (sim.n2 >= 21) setPhase('ignition');
    return;
  }
  if (sim.phase === 'ignition') {
    sim.fuel = approach(sim.fuel, .22, .45, dt);
    sim.n2 = approach(sim.n2, 60, 1.45, dt);
    sim.n1 = approach(sim.n1, 27, 2.4, dt);
    sim.egt = approach(sim.egt, 530, 1.22, dt);
    if (sim.n2 >= 55 && sim.elapsed > 3.3) setPhase('run');
    return;
  }
  if (sim.phase === 'run') {
    const targetFuel = .22 + 1.00 * sim.throttle;
    const change = Math.min(.25 * dt, Math.max(-.51 * dt, targetFuel - sim.fuel));
    sim.fuel += change;
    const power = Math.max(0, sim.fuel - .22);
    sim.n1 = approach(sim.n1, 27 + 71 * power, 1.75, dt);
    sim.n2 = approach(sim.n2, 60 + 38 * power, 1.15, dt);
    sim.egt = approach(sim.egt, 478 + 332 * power, 1.65, dt);
    return;
  }
  if (sim.phase === 'stop') {
    sim.n1 = approach(sim.n1, 0, 1.4, dt);
    sim.n2 = approach(sim.n2, 0, 1.2, dt);
    sim.egt = approach(sim.egt, 20, 2.6, dt);
    if (sim.n1 < .35 && sim.n2 < .35 && sim.egt < 30) {
      sim.n1 = 0;
      sim.n2 = 0;
      sim.egt = 20;
      setPhase('off');
    }
  }
}

function renderTrainingStatus() {
  const { sample, running, actions } = training;
  const modeName = [t('WYŁĄCZONY', 'OFF'), t('ROZRUCH', 'STARTING'), t('PRACA', 'RUNNING'), t('WYGASZANIE', 'SHUTDOWN')][sample.mode];
  byId('state').textContent = running ? modeName : t('PAUZA', 'PAUSED');
  byId('state').dataset.tone = sample.mode === RUN ? 'run' : sample.mode === START ? 'warm' : '';
  byId('start').disabled = !actions?.start || sample.mode !== OFF;
  byId('stop').disabled = !actions?.stop || sample.mode === OFF || sample.mode === STOP;
  byId('throttle').disabled = !actions?.throttle || sample.mode !== RUN;
  showThrottle(Math.round((training.throttle ?? sample.throttle) * 100));
  setPauseLabel(!running);
  byId('live-text').textContent = running ? (actions ? t('KOD C', 'C CODE') : t('ODTWARZANIE', 'REPLAY')) : t('WSTRZYMANO', 'PAUSED');
  updateDecision(actions ? t('Twój sterownik · próba ręczna', 'Your controller · manual run') : t('Twój sterownik · przebieg próby', 'Your controller · replay'),
    t('Manetka, czujniki i zastosowana dawka pochodzą z próby podłączonego sterownika C. Wejścia i wyjścia bieżącego cyklu są w sekcji Programuj FADEC.', 'The connected C controller is driving this simulation. Open Program FADEC to inspect the inputs and outputs for each cycle.'));
}

function updateDecision(title, explanation) {
  if (byId('decision-title').textContent !== title) {
    byId('decision-title').textContent = title;
    byId('decision').textContent = explanation;
  }
}

function updateStatus() {
  if (training) {
    renderTrainingStatus();
    return;
  }
  let key = sim.phase;
  if (key === 'run') {
    if (.22 + sim.throttle - sim.fuel > .035) key = 'ramp';
    else key = sim.throttle > 0 ? 'steady' : 'idle';
  }
  const [label, tone, title, explanation] = status[key];
  const state = byId('state');
  state.textContent = paused ? t('PAUZA', 'PAUSED') : label;
  state.dataset.tone = paused ? '' : tone;
  updateDecision(title, explanation);
  byId('start').disabled = paused || sim.phase !== 'off';
  byId('stop').disabled = paused || ['off', 'stop'].includes(sim.phase);
  byId('throttle').disabled = paused;
}

function drawGraphs(sample) {
  for (const gauge of gauges) {
    const { ctx, canvas, history, range, color } = gauge;
    const value = (training?.sample ?? sim)[gauge.key];
    gauge.number.textContent = gauge.key === 'fuel' ? value.toFixed(2).replace('.', t(',', '.')) : Math.round(value);
    if (sample) {
      history.push(value);
      if (history.length > 110) history.shift();
    }
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const y = height * (i + 1) / 4 - .5;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.strokeStyle = '#29404c75';
    ctx.stroke();
    if (history.length < 2) continue;
    const startX = width * (110 - history.length) / 109;
    ctx.beginPath();
    history.forEach((point, index) => {
      const x = startX + index * width / 109;
      const scaled = (point - range[0]) / (range[1] - range[0]);
      const y = height - 4 - scaled * (height - 8);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.lineTo(width, height);
    ctx.lineTo(startX, height);
    ctx.closePath();
    ctx.fillStyle = color + '23';
    ctx.fill();
  }
}

byId('start').addEventListener('click', () => {
  if (training) return training.actions?.start?.();
  setThrottle(0);
  setPhase('crank');
  updateStatus();
});
byId('stop').addEventListener('click', () => {
  if (training) return training.actions?.stop?.();
  sim.fuel = 0;
  setPhase('stop');
  engine?.invalidate();
  updateStatus();
});
function setThrottle(percent) {
  sim.throttle = percent / 100;
  showThrottle(percent);
}
function showThrottle(percent) {
  const throttle = byId('throttle');
  throttle.value = String(percent);
  throttle.style.setProperty('--throttle', percent + '%');
  byId('throttle-value').textContent = percent + '%';
}
byId('throttle').addEventListener('input', event => {
  if (training) return training.actions?.throttle?.(Number(event.target.value) / 100);
  setThrottle(Number(event.target.value));
  updateStatus();
});

function setPauseLabel(value) {
  const button = byId('pause');
  if (button.getAttribute('aria-pressed') === String(value)) return;
  button.setAttribute('aria-pressed', String(value));
  button.replaceChildren();
  const icon = document.createElement('span');
  icon.className = 'control-icon ' + (value ? 'play-icon' : 'pause-icon');
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon, document.createTextNode(value ? t(' Wznów', ' Resume') : t(' Pauza', ' Pause')));
}

function setPaused(value) {
  paused = value;
  setPauseLabel(value);
  byId('live-text').textContent = paused ? t('WSTRZYMANO', 'PAUSED') : t('NA ŻYWO', 'LIVE');
  updateStatus();
}
byId('pause').addEventListener('click', () => training ? training.toggle() : setPaused(!paused));
byId('reset').addEventListener('click', () => {
  if (training) return training.exit();
  sim = fresh();
  gauges.forEach(gauge => { gauge.history = []; });
  lastSample = 0;
  setThrottle(0);
  setPaused(false);
  engine?.resetMotion();
  drawGraphs(false);
});

function frame(now) {
  const dt = lastFrame ? Math.min((now - lastFrame) / 1000, .45) : 0;
  lastFrame = now;
  const elapsed = (training ? !training.running : paused) ? 0 : dt;
  if (elapsed && !training) {
    const slices = Math.ceil(elapsed / .05);
    for (let i = 0; i < slices; i++) step(elapsed / slices);
  }
  if (now - lastSample >= 105) {
    lastSample = now;
    updateStatus();
    drawGraphs(training ? training.running : !paused);
  }
  engine?.draw(Math.min(.1, elapsed), training?.sample ?? sim);
  requestAnimationFrame(frame);
}

export function connectTraining(options) {
  training = options;
  gauges.forEach(gauge => { gauge.history = []; });
  byId('training-source').hidden = false;
  byId('training-label').textContent = options.label + ' · ';
  byId('training-fault-label').hidden = !options.actions || !options.faults.length;
  const select = byId('training-fault');
  select.replaceChildren(new Option(t('Brak', 'None'), ''));
  for (const [value, label] of options.faults) select.add(new Option(label, value));
  select.onchange = () => options.actions?.fault(select.value);
  updateStatus();
  drawGraphs(false);
}
export function updateTraining(sample, settings) {
  const changedTime = sample.time !== training.sample.time;
  Object.assign(training, { sample }, settings);
  if (!training.running && changedTime) engine?.draw(DT, sample);
  engine?.invalidate();
  updateStatus();
  if (!training.running) drawGraphs(false);
}
export function disconnectTraining() {
  if (!training) return;
  training = undefined;
  byId('training-source').hidden = true;
  byId('training-fault-label').hidden = true;
  gauges.forEach(gauge => { gauge.history = []; });
  showThrottle(Math.round(sim.throttle * 100));
  setPaused(paused);
  drawGraphs(false);
  engine?.invalidate();
}

updateStatus();
drawGraphs(false);
requestAnimationFrame(frame);
