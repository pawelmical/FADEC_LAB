import assert from 'node:assert/strict';
import test from 'node:test';
import { DT, OFF, RUN, scenario, createPlant, readFrame, advancePlant, samplePlant, referenceController } from '../learn/model.js';
import { evaluate, lessonScenarios } from '../learn/requirements.js';

function run(lesson, name, transform = command => command) {
  const exercise = scenario[name];
  const plant = createPlant(exercise.idle);
  const controller = referenceController(lesson);
  const trace = [];
  for (let tick = 0; tick <= Math.round(exercise.duration / DT); tick++) {
    const situation = exercise.at(tick * DT);
    const input = readFrame(plant, situation);
    const command = transform(controller(input), input);
    advancePlant(plant, command, situation);
    trace.push(samplePlant(plant, input, command));
  }
  return evaluate(name, trace);
}

const fuelOnly = fuel => ({ fuel, starter: 0, ignition: 0 });

for (const [lesson, names] of Object.entries(lessonScenarios)) {
  for (const name of names) {
    test('Wzorzec spełnia kryteria: ' + name, () => {
      const checks = run(lesson, name);
      assert.deepEqual(checks.filter(check => !check.passed), []);
    });
  }
}

test('Nominalny rozruch odrzuca zgaśnięcie silnika po przejściu do RUN', () => {
  const checks = run('start', 'normal', (command, input) => input.mode === RUN ? fuelOnly(0) : command);
  assert.equal(checks.find(check => check.name.includes('utrzymanie')).passed, false);
});

test('Zamrożony N2 odrzuca stały limit paliwa od początku przyspieszania', () => {
  const checks = run('sensors', 'freeze', (_, input) => fuelOnly(input.time < 3 ? .22 : .45));
  assert.equal(checks.find(check => check.name.includes('ograniczony')).passed, false);
});

test('Utrata kanału A odrzuca limit niezależny od prędkości N2 B', () => {
  const checks = run('sensors', 'loss', (_, input) =>
    fuelOnly(input.time < 3 ? .22 : Math.min(1.10, input.previous + .005)));
  assert.equal(checks.find(check => check.name.includes('Ogranicznik')).passed, false);
});

test('Polecenie STOP ma pierwszeństwo przed jednoczesnym poleceniem rozruchu', () => {
  assert.equal(readFrame(createPlant(false), { start: true, stop: true }).mode, OFF);
});
