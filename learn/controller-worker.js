import { t } from './locale.js';
import { DT, scenario, createPlant, readFrame, advancePlant, samplePlant, referenceController } from './model.js';
import { evaluate, lessonScenarios } from './requirements.js';

let module;
let manual;

async function cController() {
  const instance = await WebAssembly.instantiate(module, {});
  const api = instance.exports;
  for (const key of ['tick', 'get_fuel', 'get_starter', 'get_ignition']) {
    if (typeof api[key] !== 'function') throw new Error(t('Brak wymaganej funkcji w module WebAssembly.', 'The WebAssembly module is missing a required function.'));
  }
  return input => {
    api.tick(input.throttle, input.demand, input.previous, input.n1, input.n2a, input.n2b, input.egt,
      input.dt, input.time, input.startTime, input.mode, input.n2aValid, input.n2bValid);
    return { fuel: api.get_fuel(), starter: api.get_starter(), ignition: api.get_ignition() };
  };
}

function advance(plant, controller, situation) {
  const input = readFrame(plant, situation);
  try {
    const command = controller(input);
    advancePlant(plant, command, situation);
    return samplePlant(plant, input, command);
  } catch (error) {
    const failure = new Error(t('Cykl ', 'Cycle ') + input.time.toFixed(2) + ' s — ' + error.message);
    failure.time = input.time;
    throw failure;
  }
}

function timeline(controller, exercise, trace = []) {
  const plant = createPlant(exercise.idle);
  for (let tick = 0; tick <= Math.round(exercise.duration / DT); tick++) {
    trace.push(advance(plant, controller, exercise.at(tick * DT)));
  }
  return trace;
}

async function process({ op, name, lesson, bytes, situation, count }) {
  if (op === 'load') {
    const candidate = await WebAssembly.compile(bytes);
    if (WebAssembly.Module.imports(candidate).length) throw new Error(t('Sterownik musi działać bez importów z hosta.', 'The controller must run without host imports.'));
    module = candidate;
    return true;
  }
  if (op === 'tests') {
    const traces = {};
    for (const name of lessonScenarios[lesson]) {
      const exercise = scenario[name];
      const reference = timeline(referenceController(lesson), exercise);
      const trace = [];
      try {
        timeline(await cController(), exercise, trace);
        traces[name] = { trace, reference, checks: evaluate(name, trace) };
      } catch (error) {
        const detail = trace.length ? error.message + t(' Możesz wrócić do ostatniego poprawnego cyklu.', ' You can return to the last valid cycle.') : error.message;
        traces[name] = { trace, reference, checks: [
          { name: t('Wykonanie sterownika', 'Controller execution'), passed: false, detail, time: error.time },
        ] };
      }
    }
    return traces;
  }
  if (op === 'manual') {
    manual = { plant: createPlant(lesson !== 'start'), controller: await cController() };
    return advance(manual.plant, manual.controller, {});
  }
  if (op === 'ticks') {
    const samples = [];
    for (let i = 0; i < count; i++) {
      samples.push(advance(manual.plant, manual.controller, { ...situation, start: i === 0 && situation.start }));
    }
    return samples;
  }
  throw new Error(t('Nieznane polecenie symulatora: ', 'Unknown simulator command: ') + (name || op));
}

self.onmessage = async ({ data }) => {
  try {
    postMessage({ id: data.id, value: await process(data) });
  } catch (error) {
    postMessage({ id: data.id, error: error.message });
  }
};
