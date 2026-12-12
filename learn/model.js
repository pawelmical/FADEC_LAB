import { t } from './locale.js';
export const DT = .02;
export const MAX_FUEL = 1.22;
export const IDLE_FUEL = .22;
export const OFF = 0, START = 1, RUN = 2, STOP = 3;
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const schedule = throttle => IDLE_FUEL + throttle;
const spool = (value, target, time) => target + (value - target) * Math.exp(-DT / time);

export function createPlant(atIdle) {
  return {
    mode: atIdle ? RUN : OFF, tick: 0, startTick: 0,
    n1: atIdle ? 27 : 0, n2: atIdle ? 60 : 0, egt: atIdle ? 468 : 20,
    fuel: atIdle ? IDLE_FUEL : 0, flame: atIdle, starter: 0, ignition: 0,
    frozenN2: null,
  };
}

export function readFrame(plant, situation = {}) {
  const { throttle = 0, start = false, stop = false, fault = '' } = situation;
  if (stop && plant.mode !== OFF) plant.mode = STOP;
  if (!stop && start && plant.mode === OFF) {
    plant.mode = START;
    plant.startTick = plant.tick;
  }
  if (fault === 'freeze' && plant.frozenN2 === null) plant.frozenN2 = plant.n2;
  if (fault !== 'freeze') plant.frozenN2 = null;
  const n2aValid = +(fault !== 'loss');
  const n2a = n2aValid ? plant.frozenN2 ?? plant.n2 : 0;
  return {
    throttle, demand: schedule(throttle), previous: plant.fuel,
    n1: plant.n1, n2a, n2b: plant.n2, egt: plant.egt, dt: DT,
    time: plant.tick * DT, startTime: plant.mode === START ? (plant.tick - plant.startTick) * DT : 0,
    mode: plant.mode, n2aValid, n2bValid: 1,
  };
}

export function advancePlant(plant, command, situation = {}) {
  if (!Number.isFinite(command.fuel)) throw new Error(t('Dawka paliwa nie jest liczbą skończoną (NaN lub ±Inf).', 'Fuel flow must be finite (no NaN or ±Inf).'));
  if (![0, 1].includes(command.starter) || ![0, 1].includes(command.ignition)) {
    throw new Error(t('Wyjścia starter i ignition przyjmują tylko 0 lub 1.', 'The starter and ignition outputs must be 0 or 1.'));
  }

  const enabled = plant.mode === START || plant.mode === RUN;
  const fuel = enabled ? clamp(command.fuel, 0, MAX_FUEL) : 0;
  const starter = +(enabled && plant.mode === START && command.starter === 1 && plant.n2 < 64);
  const ignition = +(enabled && command.ignition === 1);
  if (fuel < .06) plant.flame = false;
  if (fuel >= .09 && ignition && plant.n2 >= 14) plant.flame = true;

  let n1Target = 0, n2Target = starter ? 30 : 0, heatTarget = 20;
  if (plant.flame) {
    if (plant.mode === START) {
      n1Target = 27;
      n2Target = situation.fault === 'hung' ? 39 : 62;
      heatTarget = situation.fault === 'hot' ? 865 : 525;
    } else {
      const power = clamp((fuel - IDLE_FUEL) / (MAX_FUEL - IDLE_FUEL), 0, 1);
      const idleFraction = Math.min(1, fuel / IDLE_FUEL);
      n1Target = Math.max(0, 27 * idleFraction + 71 * power - (situation.load || 0));
      n2Target = 60 * idleFraction + 38 * power;
      heatTarget = 20 + 448 * idleFraction + 341 * power;
    }
  }

  // This plant approximates first-order spool and thermal inertia.
  // Sensor faults affect the controller inputs, not the physical spool.
  plant.n1 = spool(plant.n1, n1Target, plant.flame ? 1.75 : 1.4);
  plant.n2 = spool(plant.n2, n2Target, starter && !plant.flame ? 1.45 : 1.2);
  plant.egt = spool(plant.egt, heatTarget, plant.flame ? 1.1 : 2.6);
  plant.fuel = fuel;
  plant.starter = starter;
  plant.ignition = ignition;

  if (plant.mode === START && plant.flame && plant.n2 >= 55) plant.mode = RUN;
  if (plant.mode === STOP && plant.n1 < .35 && plant.n2 < .35 && plant.egt < 30) {
    Object.assign(plant, { mode: OFF, n1: 0, n2: 0, egt: 20 });
  }
  plant.tick++;
  return fuel;
}

export function samplePlant(plant, input, command) {
  return {
    time: (plant.tick - 1) * DT, mode: plant.mode, throttle: input.throttle,
    n1: plant.n1, n2: plant.n2, egt: plant.egt, fuel: plant.fuel, flame: plant.flame,
    input, command: { ...command }, starter: plant.starter, ignition: plant.ignition,
  };
}

export const scenario = {
  step: { name: t('Manetka 0 → 100% → 15%', 'Throttle 0 → 100% → 15%'), duration: 13, idle: true,
    at: t => ({ throttle: t < 1 ? 0 : t < 8 ? 1 : .15 }) },
  load: { name: t('Skok obciążenia przy stałej manetce', 'Load step at fixed throttle'), duration: 15, idle: true,
    at: t => ({ throttle: .52, load: t >= 6 ? 8 : 0 }) },
  normal: { name: t('Rozruch nominalny', 'Normal start'), duration: 14, idle: false,
    at: t => ({ start: t === 0 }) },
  hot: { name: t('Gorący rozruch', 'Hot start'), duration: 14, idle: false,
    at: t => ({ start: t === 0, fault: 'hot' }) },
  hung: { name: t('Brak rozpędzania rdzenia', 'Hung start'), duration: 14, idle: false,
    at: t => ({ start: t === 0, fault: 'hung' }) },
  loss: { name: t('Utrata kanału N2 A', 'N2 channel A loss'), duration: 12, idle: true,
    at: t => ({ throttle: t < 3 ? 0 : 1, fault: t >= 2 ? 'loss' : '' }) },
  freeze: { name: t('Zamrożony N2 A bez flagi błędu', 'Frozen N2 A with no fault flag'), duration: 13, idle: true,
    at: t => ({ throttle: t < 3 ? 0 : 1, fault: t >= 2 ? 'freeze' : '' }) },
};

// Reference controller uses the same input frame and the same output guard as submitted code.
export function referenceController(lesson) {
  let abort = false, disagreement = false;

  function run(input, target = input.demand) {
    return { fuel: clamp(clamp(target, IDLE_FUEL, MAX_FUEL),
      input.previous - .50 * DT, input.previous + .25 * DT), starter: 0, ignition: 0 };
  }

  return input => {
    const off = { fuel: 0, starter: 0, ignition: 0 };
    if (input.mode === START) {
      if (!input.n2aValid || input.egt >= 650 || input.startTime >= 9) abort = true;
      if (abort) return off;
      if (input.n2a < 20) return { ...off, starter: 1 };
      return { fuel: IDLE_FUEL, starter: 1, ignition: 1 };
    }
    if (input.mode !== RUN) return off;
    if (lesson === 'feedback') {
      const targetN1 = 27 + 71 * input.throttle;
      return run(input, input.demand + .028 * (targetN1 - input.n1));
    }
    if (lesson === 'sensors') {
      if ((!input.n2aValid && !input.n2bValid) ||
        (input.n2aValid && input.n2bValid && Math.abs(input.n2a - input.n2b) >= 4)) {
        disagreement = true;
      }
      const n2 = input.n2aValid ? input.n2a : input.n2b;
      const limit = disagreement ? .45 : MAX_FUEL - .07 * Math.max(0, n2 - 92);
      return run(input, Math.min(input.demand, limit));
    }
    return run(input);
  };
}
