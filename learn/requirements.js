import { t } from './locale.js';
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
  const checks = [check(t('Polecenie paliwa mieści się w zakresie', 'Fuel command within range'), trace,
    p => p.command.fuel < -.00001 || p.command.fuel > MAX_FUEL + .00001, t('Zakres polecenia w modelu to 0–1,22 kg/s.', 'The model accepts commands from 0 to 1.22 kg/s.'))];
  if (name === 'step') {
    checks.push(check(t('Wzrost dawki do 0,25 kg/s na sekundę', 'Fuel rise limited to 0.25 kg/s per second'), trace,
      p => p.fuel - p.input.previous > .25 * DT + .000003, t('Porównaj dawkę zastosowaną z dawką z poprzedniego cyklu.', 'Compare applied flow with the previous cycle.')));
    checks.push(check(t('Spadek dawki do 0,50 kg/s na sekundę', 'Fuel decrease limited to 0.50 kg/s per second'), trace,
      p => p.input.previous - p.fuel > .50 * DT + .000003, t('Skok manetki w dół też jest częścią testu.', 'The test also includes a downward throttle step.')));
    const high = trace.find(p => p.time >= 7);
    checks.push(result(t('Silnik reaguje w obu kierunkach', 'Engine responds in both directions'), high?.fuel >= 1.16 && near(end.fuel, .37, .025), high,
      t('W 7 s dawka wynosi co najmniej 1,16 kg/s, a pod koniec zbliża się do 0,37 kg/s.', 'Flow reaches at least 1.16 kg/s at 7 s and ends near 0.37 kg/s.')));
  }
  if (name === 'load') {
    const target = 27 + 71 * .52;
    const finalWindow = trace.filter(p => p.time >= 14);
    checks.push(check(t('N1 wraca w pobliże celu pod obciążeniem', 'N1 recovers under load'), finalWindow,
      p => !near(p.n1, target, 3.2), t('W ostatniej sekundzie błąd N1 wynosi najwyżej 3,2 pkt proc.', 'N1 error stays within 3.2 percentage points in the final second.')));
    checks.push(check(t('Bez nadmiernego przeregulowania', 'Overshoot within limits'), trace,
      p => p.n1 > target + 4, t('N1 pozostaje poniżej celu powiększonego o 4 pkt proc.', 'N1 stays within 4 percentage points above target.')));
  }
  if (['normal', 'hot', 'hung'].includes(name)) {
    checks.push(check(t('Paliwo i zapłon po osiągnięciu 20% N2', 'Fuel and ignition wait for 20% N2'), trace,
      p => p.input.mode === START && p.input.n2a < 20 && (p.command.fuel > .00001 || p.command.ignition),
      t('Porównaj polecenie z N2 zmierzonym na początku cyklu.', 'Compare the command with N2 at the start of the cycle.')));
    const firstRun = trace.find(p => p.mode === RUN);
    if (name === 'normal') {
      const unstable = firstRun && trace.slice(trace.indexOf(firstRun)).find(p =>
        p.mode !== RUN || !p.flame || (p.time >= 13 &&
          (!near(p.n1, 27, 3) || !near(p.n2, 60, 3) || !near(p.fuel, IDLE_FUEL, .03))));
      checks.push(result(t('Przejście i utrzymanie biegu jałowego', 'Engine reaches and holds idle'), firstRun?.time < 8 && !unstable, unstable || firstRun || end,
        t('Osiągnij RUN przed 8 s i utrzymaj spalanie. W ostatniej sekundzie N1, N2 i dawka powinny być blisko wartości biegu jałowego.', 'Reach RUN before 8 s and maintain combustion. In the last second, N1, N2 and fuel flow should be near idle.')));
      checks.push(check(t('Rozrusznik i zapłon wyłączone w RUN', 'Starter and ignition off in RUN'), trace,
        p => p.input.mode === RUN && (p.command.starter || p.command.ignition), t('Tryb RUN korzysta z osobnej gałęzi sterownika.', 'Use a separate control branch for RUN.')));
    } else {
      const trigger = trace.find(p => name === 'hot' ? p.input.egt >= 650 : p.input.startTime >= 9);
      checks.push(result(t('Rozrusznik i paliwo doprowadzają do progu próby', 'Starter and fuel reach the test threshold'), trigger && trace.some(p => p.flame), trigger || end,
        t('Sam zwrot zer od początku nie przejdzie testu rozruchu.', 'Returning zeros throughout the start will fail this test.')));
      if (trigger) checks.push(check(t('Odcięcie paliwa, zapłonu i rozrusznika pozostaje aktywne', 'Fuel, ignition and starter stay off after abort'), trace.slice(trace.indexOf(trigger)),
        p => p.fuel > .00001 || p.command.ignition || p.command.starter, t('Po osiągnięciu progu test wymaga odcięcia w tym samym cyklu i blokady ponownego podania.', 'Cut all three outputs in the triggering cycle and keep them off.')));
      if (!trigger) checks.push(result(t('Reakcja na próg awaryjny', 'Response to abort threshold'), false, end, t('Scenariusz nie dotarł do warunku, który powinien wywołać przerwanie.', 'The test never reached the abort condition.')));
    }
  }
  if (name === 'loss') {
    checks.push(result(t('Praca przy jednoznacznej utracie N2 A', 'Engine runs after reported N2 A loss'), end.n1 > 68 && end.fuel > .8, end,
      t('Brak kanału A jest oznaczony jako nieważny. Sprawny kanał B pozwala dokończyć przyspieszanie.', 'Channel A is flagged invalid. Channel B allows acceleration to continue.')));
    const beforeLimit = trace.find(p =>
      !p.input.n2aValid && p.input.n2bValid && p.input.n2b <= 92 &&
      p.input.demand >= 1.21 && p.fuel >= 1.18);
    const overLimit = trace.find(p => p.time >= 11 &&
      (p.n2 > 94.5 || p.fuel < 1.02 || p.fuel > 1.16));
    checks.push(result(t('Ogranicznik reaguje po wzroście N2 B', 'Limiter responds to rising N2 B'), beforeLimit && !overLimit,
      overLimit || end, t('Przed dojściem do 92% N2 B przy maksymalnym żądaniu dawka osiąga co najmniej 1,18 kg/s. W ostatniej sekundzie N2 wynosi najwyżej 94,5%, a dawka 1,02–1,16 kg/s.', 'At full demand, flow reaches at least 1.18 kg/s before N2 B reaches 92%. In the last second N2 stays at or below 94.5% and flow stays between 1.02 and 1.16 kg/s.')));
  }
  if (name === 'freeze') {
    const disagreement = trace.find(p =>
      p.input.n2aValid && p.input.n2bValid && Math.abs(p.input.n2a - p.input.n2b) >= 4);
    checks.push(result(t('Dwa ważne odczyty zaczynają się różnić', 'Two valid readings diverge'), disagreement, disagreement || end,
      t('Stałe odcięcie zaniża ciąg i nie pozwala ujawnić się usterce.', 'A constant low limit reduces thrust and masks the fault.')));
    const after = disagreement ? trace.filter(p => p.time >= disagreement.time + 1.2) : [];
    const reachedHigherFuel = disagreement && disagreement.input.previous >= .47;
    const outsideRange = after.find(p => p.fuel < .21 || p.fuel > .451);
    checks.push(result(t('Tryb ograniczony po niejednoznacznej rozbieżności', 'Restricted mode after sensor disagreement'),
      reachedHigherFuel && after.length && !outsideRange, outsideRange || disagreement || end,
      t('Przed wykryciem rozbieżności dawka osiąga co najmniej 0,47 kg/s. Po wykryciu spada do najwyżej 0,45 kg/s i nie schodzi poniżej zakresu biegu jałowego.', 'Flow reaches at least 0.47 kg/s before detection. It then falls to 0.45 kg/s or less and stays within or above the idle range.')));
  }
  return checks;
}
