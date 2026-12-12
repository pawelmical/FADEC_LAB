import { t } from './locale.js';
const startCode = `static int aborted;

Outputs fadec_step(Inputs in)
{
    if (in.mode == RUN) return run_fuel(in, in.fuel_demand);
    if (in.mode != START) return fuel_only(0.0f);

    /* TODO: ${t('zapamiętaj przekroczenie EGT albo czasu rozruchu', 'latch the abort on excessive EGT or start time')}. */
    if (aborted) return fuel_only(0.0f);
    if (in.n2_a < 20.0f) return (Outputs){0.0f, 1, 0};

    return (Outputs){0.22f, 1, 1};
}
`;

const sensorCode = `static int disagreement;

Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: ${t('wybierz ważny kanał i zapamiętaj rozbieżność', 'select a valid channel and latch disagreement')}. */
    float n2 = in.n2_a;
    float ceiling = 1.22f - 0.07f * maxf(0.0f, n2 - 92.0f);
    if (disagreement) ceiling = 0.45f;
    return run_fuel(in, minf(in.fuel_demand, ceiling));
}
`;

export const lessons = [
  {
    key: 'fuel', name: t('Dawka paliwa', 'Fuel flow'), difficulty: t('Pierwsze kroki', 'Getting started'),
    summary: t('Manetka zmienia żądanie od razu. Ogranicz tempo wzrostu i spadku przepływu paliwa w każdym cyklu.', 'Throttle demand changes instantly. Limit how fast fuel flow can rise and fall in each control cycle.'),
    steps: [
      t('Uruchom kod startowy. Sprawdź, który test wykrył skok faktycznej dawki.', 'Run the starter code. Which test catches the jump in applied fuel flow?'),
      t('Użyj fuel_applied jako dolnej i górnej bazy dla kolejnego kroku.', 'Use fuel_applied as the starting point for both limits in the next cycle.'),
      t('Ustaw tempo do 0,25 kg/s na sekundę w górę i 0,50 kg/s na sekundę w dół. Zobacz, jak oba ograniczenia zmieniają przebieg.', 'Allow a rise of 0.25 kg/s per second and a fall of 0.50 kg/s per second. Compare the slopes on the chart.'),
    ],
    hint: t('Oblicz przedział [poprzednia − 0,50 × dt, poprzednia + 0,25 × dt]. Użyj clamp na żądanej dawce. Funkcja pomocnicza slew pokazuje tę samą operację.', 'Calculate [previous − 0.50 × dt, previous + 0.25 × dt]. Use clamp to keep demand in this range. The slew helper performs the same operation.'),
    scaffold: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: ${t('ogranicz zmianę względem in.fuel_applied', 'limit the change relative to in.fuel_applied')}. */
    return fuel_only(in.fuel_demand);
}
`,
    solution: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    float minimum = in.fuel_applied - 0.50f * in.dt;
    float maximum = in.fuel_applied + 0.25f * in.dt;
    return fuel_only(clamp(in.fuel_demand, minimum, maximum));
}
`,
  },
  {
    key: 'feedback', name: t('Regulacja N1', 'N1 control'), difficulty: t('Sprzężenie zwrotne', 'Feedback'),
    summary: t('Utrzymaj zadane N1 przy stałej manetce, kiedy model zacznie pobierać dodatkowe obciążenie.', 'Hold N1 near its target when the load increases at a fixed throttle setting.'),
    steps: [
      t('Porównaj N1 ze wskazaniem zadanym 27 + 71 × throttle.', 'Compare N1 with the target of 27 + 71 × throttle.'),
      t('Dodaj do zaplanowanej dawki poprawkę proporcjonalną do błędu N1.', 'Add a correction proportional to the N1 error to the scheduled fuel flow.'),
      t('Porównaj małe wzmocnienie i zbyt duże. Test ocenia błąd końcowy i przeregulowanie.', 'Try a low gain, then a high gain. The test measures final error and overshoot.'),
    ],
    hint: t('N1 i cel są podane w procentach. Zacznij od 0,028 kg/s poprawki na punkt procentowy błędu, a do zakresu i tempa użyj run_fuel. Regulator P może zostawić niezerowy błąd ustalony.', 'Both N1 and the target are percentages. Start with 0.028 kg/s per percentage point of error. Use run_fuel for range and rate limits. Proportional control can leave a steady-state error.'),
    scaffold: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: ${t('wyznacz cel, błąd i poprawkę dawki', 'calculate the target, error and fuel correction')}. */
    return run_fuel(in, in.fuel_demand);
}
`,
    solution: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    float target_n1 = 27.0f + 71.0f * in.throttle;
    float error = target_n1 - in.n1;
    return run_fuel(in, in.fuel_demand + 0.028f * error);
}
`,
  },
  {
    key: 'start', name: t('Rozruch', 'Engine start'), difficulty: t('Sekwencja i przerwanie', 'Start sequence and abort'),
    summary: t('Przejdź rozruch nominalny. Przerwij dwa rozruchy awaryjne i zapamiętaj decyzję do końca próby.', 'Complete a normal start. Abort two abnormal starts and keep the abort active for the rest of each test.'),
    steps: [
      t('Do 20% N2 pracuje rozrusznik. Po osiągnięciu progu zadaj paliwo i zapłon.', 'Run the starter up to 20% N2. At that threshold, command fuel and ignition.'),
      t('Gdy EGT osiągnie 650°C albo rozruch trwa 9 s bez przejścia do RUN, odetnij trzy wyjścia.', 'Shut off all three outputs if EGT reaches 650°C or the start takes 9 seconds without reaching RUN.'),
      t('Sprawdź, czy po ostygnięciu EGT sterownik pozostaje w stanie przerwania do resetu instancji.', 'Check that the abort holds even after EGT drops, until the controller instance resets.'),
    ],
    hint: t('Zmienna static przetrwa między cyklami. Sprawdź progi przed wydaniem polecenia. W RUN model koordynuje przejście po osiągnięciu prędkości samopodtrzymania.', 'A static variable persists across cycles. Check thresholds before issuing commands. The model switches to RUN at self-sustaining speed.'),
    scaffold: startCode,
    solution: startCode.replace(`/* TODO: ${t('zapamiętaj przekroczenie EGT albo czasu rozruchu', 'latch the abort on excessive EGT or start time')}. */`,
      'if (!in.n2_a_valid || in.egt >= 650.0f || in.start_s >= 9.0f)\n        aborted = 1;'),
  },
  {
    key: 'sensors', name: t('Awaria czujnika', 'Sensor failure'), difficulty: t('Dwa kanały N2', 'Dual N2 channels'),
    summary: t('Rozróżnij jawnie zgłoszoną utratę kanału od niejednoznacznej rozbieżności dwóch ważnych pomiarów.', 'Distinguish a reported channel loss from a disagreement between two readings that both appear valid.'),
    steps: [
      t('Jeśli A jest nieważny i B jest ważny, użyj B w ograniczniku N2.', 'If A is invalid and B is valid, use B for the N2 limiter.'),
      t('Gdy dwa ważne odczyty różnią się co najmniej o 4 pkt proc. lub oba są nieważne, zapamiętaj tryb ograniczony.', 'Latch restricted mode if two valid readings differ by at least 4 percentage points or both are invalid.'),
      t('Sprowadź przepływ do nie więcej niż 0,45 kg/s z użyciem ograniczenia tempa.', 'Reduce fuel flow to at most 0.45 kg/s while respecting the rate limit.'),
    ],
    hint: t('Flaga valid to informacja o interfejsie. Zamrożony odczyt może ją nadal mieć. Z dwóch sprzecznych pomiarów bez dodatkowej informacji nie da się ustalić, który jest prawdziwy.', 'A frozen reading can still carry a valid flag. When two readings disagree, you need more information to identify the faulty one.'),
    scaffold: sensorCode,
    solution: sensorCode.replace(`/* TODO: ${t('wybierz ważny kanał i zapamiętaj rozbieżność', 'select a valid channel and latch disagreement')}. */
    float n2 = in.n2_a;`, `if ((!in.n2_a_valid && !in.n2_b_valid) ||
        (in.n2_a_valid && in.n2_b_valid && absf(in.n2_a - in.n2_b) >= 4.0f)) {
        disagreement = 1;
    }
    float n2 = in.n2_a_valid ? in.n2_a : in.n2_b;`),
  },
];
