import { DT, IDLE_FUEL, MAX_FUEL, START, RUN } from './model.js';

export const lessonScenarios = {
  fuel: ['step'], feedback: ['load'], start: ['normal', 'hot', 'hung'], sensors: ['loss', 'freeze'],
};

const near = (value, target, tolerance) => Math.abs(value - target) <= tolerance;
const last = trace => trace.at(-1);
const result = (name, passed, step, detail) => ({ name, passed: Boolean(passed), time: step?.time, detail });
const check = (name, trace, violation, detail) => {
  const first = trace.find(violation);
  return result(name, !first, first, detail);
};

export function evaluate(name, trace) {
  const end = last(trace);
  const checks = [check('Polecenie paliwa mieści się w zakresie', trace,
    p => p.command.fuel < -.00001 || p.command.fuel > MAX_FUEL + .00001, 'Zakres polecenia w modelu to 0–1,22 kg/s.')];
  if (name === 'step') {
    checks.push(check('Wzrost dawki do 0,25 kg/s na sekundę', trace,
      p => p.fuel - p.input.previous > .25 * DT + .000003, 'Porównaj dawkę zastosowaną z dawką z poprzedniego cyklu.'));
    checks.push(check('Spadek dawki do 0,50 kg/s na sekundę', trace,
      p => p.input.previous - p.fuel > .50 * DT + .000003, 'Skok manetki w dół też jest częścią testu.'));
    const high = trace.find(p => p.time >= 7);
    checks.push(result('Silnik reaguje w obu kierunkach', high?.fuel >= 1.16 && near(end.fuel, .37, .025), high,
      'W 7 s dawka wynosi co najmniej 1,16 kg/s, a pod koniec zbliża się do 0,37 kg/s.'));
  }
  if (name === 'load') {
    const target = 27 + 71 * .52;
    const finalWindow = trace.filter(p => p.time >= 14);
    checks.push(check('N1 wraca w pobliże celu pod obciążeniem', finalWindow,
      p => !near(p.n1, target, 3.2), 'W ostatniej sekundzie błąd N1 wynosi najwyżej 3,2 pkt proc.'));
    checks.push(check('Bez nadmiernego przeregulowania', trace,
      p => p.n1 > target + 4, 'N1 pozostaje poniżej celu powiększonego o 4 pkt proc.'));
  }
  if (['normal', 'hot', 'hung'].includes(name)) {
    checks.push(check('Paliwo i zapłon po osiągnięciu 20% N2', trace,
      p => p.input.mode === START && p.input.n2a < 20 && (p.command.fuel > .00001 || p.command.ignition),
      'Porównaj polecenie z N2 zmierzonym na początku cyklu.'));
    const firstRun = trace.find(p => p.mode === RUN);
    if (name === 'normal') {
      const unstable = firstRun && trace.slice(trace.indexOf(firstRun)).find(p =>
        p.mode !== RUN || !p.flame || (p.time >= 13 &&
          (!near(p.n1, 27, 3) || !near(p.n2, 60, 3) || !near(p.fuel, IDLE_FUEL, .03))));
      checks.push(result('Przejście i utrzymanie biegu jałowego', firstRun?.time < 8 && !unstable, unstable || firstRun || end,
        'Osiągnij RUN przed 8 s i utrzymaj spalanie. W ostatniej sekundzie N1, N2 i dawka powinny być blisko wartości biegu jałowego.'));
      checks.push(check('Rozrusznik i zapłon wyłączone w RUN', trace,
        p => p.input.mode === RUN && (p.command.starter || p.command.ignition), 'Tryb RUN korzysta z osobnej gałęzi sterownika.'));
    } else {
      const trigger = trace.find(p => name === 'hot' ? p.input.egt >= 650 : p.input.startTime >= 9);
      checks.push(result('Rozrusznik i paliwo doprowadzają do progu próby', trigger && trace.some(p => p.flame), trigger || end,
        'Sam zwrot zer od początku nie przejdzie testu rozruchu.'));
      if (trigger) checks.push(check('Odcięcie paliwa, zapłonu i rozrusznika pozostaje aktywne', trace.slice(trace.indexOf(trigger)),
        p => p.fuel > .00001 || p.command.ignition || p.command.starter, 'Po osiągnięciu progu test wymaga odcięcia w tym samym cyklu i blokady ponownego podania.'));
      if (!trigger) checks.push(result('Reakcja na próg awaryjny', false, end, 'Scenariusz nie dotarł do warunku, który powinien wywołać przerwanie.'));
    }
  }
  if (name === 'loss') {
    checks.push(result('Praca przy jednoznacznej utracie N2 A', end.n1 > 68 && end.fuel > .8, end,
      'Brak kanału A jest oznaczony jako nieważny. Sprawny kanał B pozwala dokończyć przyspieszanie.'));
    const beforeLimit = trace.find(p =>
      !p.input.n2aValid && p.input.n2bValid && p.input.n2b <= 92 &&
      p.input.demand >= 1.21 && p.fuel >= 1.18);
    const overLimit = trace.find(p => p.time >= 11 &&
      (p.n2 > 94.5 || p.fuel < 1.02 || p.fuel > 1.16));
    checks.push(result('Ogranicznik reaguje po wzroście N2 B', beforeLimit && !overLimit,
      overLimit || end, 'Przed dojściem do 92% N2 B przy maksymalnym żądaniu dawka osiąga co najmniej 1,18 kg/s. W ostatniej sekundzie N2 wynosi najwyżej 94,5%, a dawka 1,02–1,16 kg/s.'));
  }
  if (name === 'freeze') {
    const disagreement = trace.find(p =>
      p.input.n2aValid && p.input.n2bValid && Math.abs(p.input.n2a - p.input.n2b) >= 4);
    checks.push(result('Dwa ważne odczyty zaczynają się różnić', disagreement, disagreement || end,
      'Stałe odcięcie zaniża ciąg i nie pozwala ujawnić się usterce.'));
    const after = disagreement ? trace.filter(p => p.time >= disagreement.time + 1.2) : [];
    const reachedHigherFuel = disagreement && disagreement.input.previous >= .47;
    const outsideRange = after.find(p => p.fuel < .21 || p.fuel > .451);
    checks.push(result('Tryb ograniczony po niejednoznacznej rozbieżności',
      reachedHigherFuel && after.length && !outsideRange, outsideRange || disagreement || end,
      'Przed wykryciem rozbieżności dawka osiąga co najmniej 0,47 kg/s. Po wykryciu spada do najwyżej 0,45 kg/s i nie schodzi poniżej zakresu biegu jałowego.'));
  }
  return checks;
}
