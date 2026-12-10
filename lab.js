import { createEngine } from './engine.js';

const byId = id => document.getElementById(id);
const parts = [
  { label: 'Wentylator', anchor: [-3.65, 1.99, .75], description: 'Wał N1 napędza przedni wentylator. Większość powietrza omija rdzeń silnika i wytwarza ciąg.' },
  { label: 'Sprężarka', anchor: [-1.81, -2.02, .38], description: 'Stopnie sprężarki podnoszą ciśnienie powietrza przed spalaniem. Pokazane stopnie wysokiego ciśnienia obracają się z wałem N2.' },
  { label: 'Komora spalania', anchor: [.25, 1.70, .31], description: 'Wtryskiwacze podają paliwo do sprężonego powietrza. Gorące spaliny przepływają dalej przez turbiny.' },
  { label: 'Turbiny', anchor: [2.26, -1.59, .54], description: 'Turbiny odbierają energię spalinom. Przednie stopnie napędzają wał N2, a tylne wał N1 i wentylator.' },
];

let engine;
try {
  engine = createEngine(byId('scene'), byId('annotations'), parts);
} catch (error) {
  console.warn('Nie udało się uruchomić widoku WebGL', error);
  byId('fallback').hidden = false;
  for (const id of ['cut', 'flow', 'camera']) byId(id).disabled = true;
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

const channels = [
  { key: 'n1', label: 'N1 · Wał niskiego ciśnienia', unit: '%', range: [0, 105], color: '#70dfed', note: 'Wentylator i turbina niskiego ciśnienia' },
  { key: 'n2', label: 'N2 · Wał wysokiego ciśnienia', unit: '%', range: [0, 105], color: '#9aaafa', note: 'Rdzeń silnika' },
  { key: 'egt', label: 'EGT · Temperatura spalin', unit: '°C', range: [0, 900], color: '#f5ae73', note: 'Za turbiną' },
  { key: 'fuel', label: 'Przepływ paliwa', unit: 'kg/s', range: [0, 1.4], color: '#7ee5be', note: 'Dawka wyznaczona przez FADEC' },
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

const status = {
  off: ['WYŁĄCZONY', '', 'Gotowy do rozruchu', 'Po uruchomieniu obserwuj N2. Sterownik poda paliwo po rozpędzeniu sprężarki wysokiego ciśnienia.'],
  crank: ['ROZRUCH', 'warm', 'Rozrusznik rozpędza N2', 'FADEC czeka, aż obroty rdzenia osiągną próg podania paliwa w modelu.'],
  ignition: ['ROZRUCH', 'warm', 'Paliwo i zapłon', 'Temperatura spalin rośnie. Turbina zaczyna napędzać sprężarkę, a wentylator nabiera obrotów.'],
  idle: ['BIEG JAŁOWY', 'run', 'Utrzymywanie biegu jałowego', 'FADEC dostosowuje przepływ paliwa, by utrzymać stabilne obroty. Przesuń manetkę, aby zażądać większego ciągu.'],
  ramp: ['PRACA', 'run', 'Ograniczenie tempa wzrostu dawki', 'Żądanie rośnie natychmiast. FADEC zwiększa przepływ paliwa stopniowo, a wirniki rozpędzają się z opóźnieniem.'],
  steady: ['PRACA', 'run', 'Dawka odpowiada żądaniu ciągu', 'Przepływ paliwa jest już blisko wartości docelowej. Przy stałym położeniu manetki N1 i N2 stabilizują się na nowych obrotach.'],
  stop: ['WYGASZANIE', 'warm', 'Dopływ paliwa odcięty', 'Wirniki nadal obracają się siłą bezwładności, a temperatura spalin spada.'],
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

function updateStatus() {
  let key = sim.phase;
  if (key === 'run') {
    if (.22 + sim.throttle - sim.fuel > .035) key = 'ramp';
    else key = sim.throttle > 0 ? 'steady' : 'idle';
  }
  const [label, tone, title, explanation] = status[key];
  const state = byId('state');
  state.textContent = paused ? 'PAUZA' : label;
  state.dataset.tone = paused ? '' : tone;
  if (byId('decision-title').textContent !== title) {
    byId('decision-title').textContent = title;
    byId('decision').textContent = explanation;
  }
  byId('start').disabled = paused || sim.phase !== 'off';
  byId('stop').disabled = paused || ['off', 'stop'].includes(sim.phase);
  byId('throttle').disabled = paused;
}

function drawGraphs(sample) {
  for (const gauge of gauges) {
    const { ctx, canvas, history, range, color } = gauge;
    const value = sim[gauge.key];
    gauge.number.textContent = gauge.key === 'fuel' ? value.toFixed(2).replace('.', ',') : Math.round(value);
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
  setThrottle(0);
  setPhase('crank');
  updateStatus();
});
byId('stop').addEventListener('click', () => {
  sim.fuel = 0;
  setPhase('stop');
  engine?.invalidate();
  updateStatus();
});
function setThrottle(percent) {
  sim.throttle = percent / 100;
  const throttle = byId('throttle');
  throttle.value = String(percent);
  throttle.style.setProperty('--throttle', percent + '%');
  byId('throttle-value').textContent = percent + '%';
}
byId('throttle').addEventListener('input', event => {
  setThrottle(Number(event.target.value));
  updateStatus();
});

function setPaused(value) {
  paused = value;
  const button = byId('pause');
  button.setAttribute('aria-pressed', String(paused));
  button.innerHTML = paused ? '&#x25B6;&#xFE0E; <span>Wznów</span>' : '&#x23F8;&#xFE0E; <span>Pauza</span>';
  byId('live-text').textContent = paused ? 'WSTRZYMANO' : 'NA ŻYWO';
  updateStatus();
}
byId('pause').addEventListener('click', () => setPaused(!paused));
byId('reset').addEventListener('click', () => {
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
  const elapsed = paused ? 0 : dt;
  if (elapsed) {
    const slices = Math.ceil(elapsed / .05);
    for (let i = 0; i < slices; i++) step(elapsed / slices);
  }
  if (now - lastSample >= 105) {
    lastSample = now;
    updateStatus();
    drawGraphs(!paused);
  }
  engine?.draw(Math.min(.1, elapsed), sim);
  requestAnimationFrame(frame);
}

updateStatus();
drawGraphs(false);
requestAnimationFrame(frame);
