const startCode = `static int aborted;

Outputs fadec_step(Inputs in)
{
    if (in.mode == RUN) return run_fuel(in, in.fuel_demand);
    if (in.mode != START) return fuel_only(0.0f);

    /* TODO: zapamiętaj przekroczenie EGT albo czasu rozruchu. */
    if (aborted) return fuel_only(0.0f);
    if (in.n2_a < 20.0f) return (Outputs){0.0f, 1, 0};

    return (Outputs){0.22f, 1, 1};
}
`;

const sensorCode = `static int disagreement;

Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: wybierz ważny kanał i zapamiętaj rozbieżność. */
    float n2 = in.n2_a;
    float ceiling = 1.22f - 0.07f * maxf(0.0f, n2 - 92.0f);
    if (disagreement) ceiling = 0.45f;
    return run_fuel(in, minf(in.fuel_demand, ceiling));
}
`;

export const lessons = [
  {
    key: 'fuel', name: 'Dawka paliwa', difficulty: 'Pierwsze kroki',
    summary: 'Manetka zmienia żądanie od razu. Ogranicz tempo wzrostu i spadku przepływu paliwa w każdym cyklu.',
    steps: [
      'Uruchom kod startowy. Sprawdź, który test wykrył skok faktycznej dawki.',
      'Użyj fuel_applied jako dolnej i górnej bazy dla kolejnego kroku.',
      'Ustaw tempo do 0,25 kg/s na sekundę w górę i 0,50 kg/s na sekundę w dół. Zobacz, jak oba ograniczenia zmieniają przebieg.',
    ],
    hint: 'Oblicz przedział [poprzednia − 0,50 × dt, poprzednia + 0,25 × dt]. Użyj clamp na żądanej dawce. Funkcja pomocnicza slew pokazuje tę samą operację.',
    scaffold: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: ogranicz zmianę względem in.fuel_applied. */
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
    key: 'feedback', name: 'Regulacja N1', difficulty: 'Sprzężenie zwrotne',
    summary: 'Utrzymaj zadane N1 przy stałej manetce, kiedy model zacznie pobierać dodatkowe obciążenie.',
    steps: [
      'Porównaj N1 ze wskazaniem zadanym 27 + 71 × throttle.',
      'Dodaj do zaplanowanej dawki poprawkę proporcjonalną do błędu N1.',
      'Porównaj małe wzmocnienie i zbyt duże. Test ocenia błąd końcowy i przeregulowanie.',
    ],
    hint: 'N1 i cel są podane w procentach. Zacznij od 0,028 kg/s poprawki na punkt procentowy błędu, a do zakresu i tempa użyj run_fuel. Regulator P może zostawić niezerowy błąd ustalony.',
    scaffold: `Outputs fadec_step(Inputs in)
{
    if (in.mode != RUN) return fuel_only(0.0f);

    /* TODO: wyznacz cel, błąd i poprawkę dawki. */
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
    key: 'start', name: 'Rozruch', difficulty: 'Sekwencja i przerwanie',
    summary: 'Przejdź rozruch nominalny. Przerwij dwa rozruchy awaryjne i zapamiętaj decyzję do końca próby.',
    steps: [
      'Do 20% N2 pracuje rozrusznik. Po osiągnięciu progu zadaj paliwo i zapłon.',
      'Gdy EGT osiągnie 650°C albo rozruch trwa 9 s bez przejścia do RUN, odetnij trzy wyjścia.',
      'Sprawdź, czy po ostygnięciu EGT sterownik pozostaje w stanie przerwania do resetu instancji.',
    ],
    hint: 'Zmienna static przetrwa między cyklami. Sprawdź progi przed wydaniem polecenia. W RUN model koordynuje przejście po osiągnięciu prędkości samopodtrzymania.',
    scaffold: startCode,
    solution: startCode.replace('/* TODO: zapamiętaj przekroczenie EGT albo czasu rozruchu. */',
      'if (!in.n2_a_valid || in.egt >= 650.0f || in.start_s >= 9.0f)\n        aborted = 1;'),
  },
  {
    key: 'sensors', name: 'Awaria czujnika', difficulty: 'Dwa kanały N2',
    summary: 'Rozróżnij jawnie zgłoszoną utratę kanału od niejednoznacznej rozbieżności dwóch ważnych pomiarów.',
    steps: [
      'Jeśli A jest nieważny i B jest ważny, użyj B w ograniczniku N2.',
      'Gdy dwa ważne odczyty różnią się co najmniej o 4 pkt proc. lub oba są nieważne, zapamiętaj tryb ograniczony.',
      'Sprowadź przepływ do nie więcej niż 0,45 kg/s z użyciem ograniczenia tempa.',
    ],
    hint: 'Flaga valid to informacja o interfejsie. Zamrożony odczyt może ją nadal mieć. Z dwóch sprzecznych pomiarów bez dodatkowej informacji nie da się ustalić, który jest prawdziwy.',
    scaffold: sensorCode,
    solution: sensorCode.replace(`/* TODO: wybierz ważny kanał i zapamiętaj rozbieżność. */
    float n2 = in.n2_a;`, `if ((!in.n2_a_valid && !in.n2_b_valid) ||
        (in.n2_a_valid && in.n2_b_valid && absf(in.n2_a - in.n2_b) >= 4.0f)) {
        disagreement = 1;
    }
    float n2 = in.n2_a_valid ? in.n2_a : in.n2_b;`),
  },
];
