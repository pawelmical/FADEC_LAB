import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { DT, scenario, createPlant, readFrame, advancePlant, samplePlant } from '../model.js';
import { evaluate, lessonScenarios } from '../requirements.js';

const files = dirname(fileURLToPath(import.meta.url));
const useSolution = process.argv.includes('--solution');
const selection = process.argv.slice(2).find(arg => !arg.startsWith('--'));
if (selection && !Object.hasOwn(lessonScenarios, selection)) {
  console.error('Lekcje: fuel, feedback, start, sensors. Flaga --solution uruchamia rozwiązania.');
  process.exit(2);
}

function lineFor(input) {
  return [input.throttle, input.demand, input.previous, input.n1, input.n2a, input.n2b,
    input.egt, input.dt, input.time, input.startTime, input.mode, input.n2aValid, input.n2bValid]
    .map(value => value.toFixed(8)).join(' ') + '\n';
}

async function run(executable, lesson, name) {
  const exercise = scenario[name], plant = createPlant(exercise.idle);
  const child = spawn(executable, [lesson], { stdio: ['pipe', 'pipe', 'inherit'] });
  const completion = once(child, 'close');
  // A missing executable can reject completion while waiting for the first line.
  completion.catch(() => {});
  child.stdin.on('error', () => {});
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const watchdog = setTimeout(() => child.kill('SIGKILL'), 10000);
  const trace = [];
  try {
    for (let tick = 0; tick <= Math.round(exercise.duration / DT); tick++) {
      const situation = exercise.at(tick * DT);
      const input = readFrame(plant, situation);
      child.stdin.write(lineFor(input));
      const { value, done } = await output.next();
      if (done) throw new Error('Zakończono przed odpowiedzią w ' + input.time.toFixed(2) + ' s.');
      const fields = value.trim().split(/\s+/);
      if (fields.length !== 3 || fields.some(field => !Number.isFinite(Number(field)))) {
        throw new Error('Sterownik musi zwrócić trzy liczby: paliwo, starter, zapłon.');
      }
      const [fuel, starter, ignition] = fields.map(Number);
      const command = { fuel, starter, ignition };
      advancePlant(plant, command, situation);
      trace.push(samplePlant(plant, input, command));
    }
    child.stdin.end();
    const [exitCode] = await completion;
    if (exitCode !== 0) throw new Error('Sterownik zakończył działanie z błędem.');
    return evaluate(name, trace);
  } finally {
    clearTimeout(watchdog);
    if (child.exitCode === null) child.kill();
  }
}

const temp = await mkdtemp(join(tmpdir(), 'fadec-ada-'));
try {
  for (const name of ['fadec_controller.ads', 'fadec_controller.adb', 'fadec_bridge.adb']) {
    const source = useSolution && name === 'fadec_controller.adb' ? join(files, 'solution', name) : join(files, name);
    await copyFile(source, join(temp, name));
  }
  const exe = join(temp, process.platform === 'win32' ? 'fadec_bridge.exe' : 'fadec_bridge');
  const build = spawnSync(process.env.GNATMAKE || 'gnatmake',
    ['-q', '-gnat2022', '-gnata', '-o', exe, 'fadec_bridge.adb'], { cwd: temp, stdio: 'inherit' });
  if (build.error) throw new Error('Uruchom gnatmake po zainstalowaniu GNAT. ' + build.error.message);
  if (build.status !== 0) throw new Error('Kompilacja Ady zakończyła się błędem.');
  for (const [lesson, names] of Object.entries(lessonScenarios)) {
    if (selection && selection !== lesson) continue;
    for (const name of names) {
      console.log('\n' + lesson + ' · ' + scenario[name].name);
      for (const result of await run(exe, lesson, name)) {
        console.log('  ' + (result.passed ? 'OK' : 'BRAK') + '  ' + result.name +
          (result.passed ? '' : ' — ' + result.detail));
        if (!result.passed) process.exitCode = 1;
      }
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
