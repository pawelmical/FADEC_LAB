import { t } from './locale.js';
export const headerFor = t => `enum Mode { OFF, START, RUN, STOP };

typedef struct {
    float throttle;      /* 0..1 */
    float fuel_demand;   /* ${t('plan dawki', 'scheduled fuel flow')}, kg/s */
    float fuel_applied;  /* ${t('zastosowana dawka z poprzedniego cyklu', 'previous applied fuel flow')}, kg/s */
    float n1, n2_a, n2_b; /* ${t('procent prędkości odniesienia', 'percent of reference speed')} */
    float egt;           /* ${t('stopnie C', 'degrees C')} */
    float dt, time_s, start_s;
    int mode, n2_a_valid, n2_b_valid;
} Inputs;

typedef struct {
    float fuel;          /* ${t('żądany przepływ', 'commanded flow')}, kg/s */
    int starter, ignition; /* ${t('0 lub 1', '0 or 1')} */
} Outputs;

static inline float minf(float a, float b) { return a < b ? a : b; }
static inline float maxf(float a, float b) { return a > b ? a : b; }
static inline float absf(float a) { return a < 0.0f ? -a : a; }
static inline float clamp(float x, float low, float high)
{
    return minf(high, maxf(low, x));
}

static inline Outputs fuel_only(float fuel) { return (Outputs){fuel, 0, 0}; }

static inline float slew(Inputs in, float target)
{
    return clamp(target, in.fuel_applied - 0.50f * in.dt,
                         in.fuel_applied + 0.25f * in.dt);
}

static inline Outputs run_fuel(Inputs in, float target)
{
    return fuel_only(slew(in, clamp(target, 0.22f, 1.22f)));
}

Outputs fadec_step(Inputs in);
`;

export const HEADER = headerFor(t);

const BRIDGE = `
static volatile Outputs output;
void tick(float throttle, float demand, float previous,
          float n1, float a, float b, float egt,
          float dt, float time, float start_time, int mode, int a_valid, int b_valid)
{
    Inputs in = {throttle, demand, previous, n1, a, b, egt,
                 dt, time, start_time, mode, a_valid, b_valid};
    output = fadec_step(in);
}
float get_fuel(void) { return output.fuel; }
int get_starter(void) { return output.starter; }
int get_ignition(void) { return output.ignition; }
`;

export function translationUnit(code) {
  return HEADER + `\n#line 1 "${t('sterownik.c', 'controller.c')}"\n` + code + '\n#line 1 "adapter.c"\n' + BRIDGE;
}
