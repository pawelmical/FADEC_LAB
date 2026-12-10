# FADEC Lab w Adzie

Potrzebujesz Node.js 22 lub nowszego i GNAT z poleceniem `gnatmake` w ścieżce systemowej. Rozpakuj paczkę i uruchamiaj polecenia z katalogu głównego projektu.

```sh
node learn/ada/run.mjs fuel
node learn/ada/run.mjs feedback
node learn/ada/run.mjs start
node learn/ada/run.mjs sensors
node learn/ada/run.mjs --solution
```

Edytuj `learn/ada/fadec_controller.adb`. Starter celowo nie spełnia części wymagań. Rozwiązanie z `learn/ada/solution` jest wybierane flagą `--solution`, która nie nadpisuje Twojego pliku. Zestaw używa modelu i testów z przeglądarkowej wersji FADEC Lab. Sterownik Ady uruchamia się jako lokalny proces, a program testowy podaje mu dane w cyklach po 20 ms czasu symulacji.

| Lekcja | Zmiana w kodzie |
| --- | --- |
| `fuel` | Ogranicz nową dawkę względem `Fuel_Applied` o −0,50 × dt i +0,25 × dt. |
| `feedback` | Użyj celu N1 równego 27 + 71 × manetka i dodaj do dawki 0,028 × błąd N1. |
| `start` | Poniżej 20% N2 działa rozrusznik. Od 650°C EGT lub 9 s bez przejścia do RUN zapamiętaj przerwanie i wyzeruj wyjścia. |
| `sensors` | Przy nieważnym A korzystaj z ważnego B. Przy dwóch nieważnych albo różnicy ważnych kanałów od 4 pkt proc. zapamiętaj obniżenie pułapu do 0,45 kg/s. |

Wszystkie liczby są parametrami szkoleniowego modelu.
