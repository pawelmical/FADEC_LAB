# FADEC Lab

[Open the English simulator](https://pawelmical.github.io/FADEC_LAB/en.html) · [C workshop](https://pawelmical.github.io/FADEC_LAB/en.html#programuj) · [Engineering notes](https://pawelmical.github.io/FADEC_LAB/learn/engineering.html)

Interaktywny symulator dwuwirnikowego silnika turbowentylatorowego. Uruchom silnik w przekroju 3D, zmień położenie manetki i obserwuj N1, N2, temperaturę spalin (EGT) oraz przepływ paliwa. W warsztacie możesz też napisać własny sterownik i sprawdzić, jak zmienia się reakcja silnika.

[Otwórz symulator](https://pawelmical.github.io/FADEC_LAB/) · [Programuj FADEC](https://pawelmical.github.io/FADEC_LAB/#programuj) · [Przeczytaj analizę techniczną](https://pawelmical.github.io/FADEC_LAB/learn/analiza.html)

## Pierwsze ćwiczenie

1. Otwórz **Programuj FADEC** i wybierz **Dawka paliwa**.
2. Kliknij **Kompiluj i uruchom testy**. Kod startowy celowo nie spełnia części wymagań. Kliknij niezaliczony test wzrostu dawki, żeby zobaczyć cykl, w którym paliwo skoczyło za szybko.
3. Zmień funkcję `fadec_step` lub kliknij **Wstaw rozwiązanie**. Uruchom testy ponownie, porównaj wykres ze wzorcem i odtwórz próbę na modelu 3D.

Pozostałe lekcje obejmują regulację N1, rozruch i reakcję na utratę lub zamrożenie odczytu N2. Edytor podświetla składnię C, numeruje linie i wskazuje miejsce błędu kompilacji. Clang kompiluje kod do WebAssembly w przeglądarce. Przy pierwszym użyciu pobiera ok. 29 MB z tej samej domeny co aplikacja.

## Uruchomienie lokalne

Potrzebujesz Gita, Pythona 3 oraz przeglądarki z obsługą WebGL do wyświetlenia modelu 3D.

```sh
git clone https://github.com/pawelmical/FADEC_LAB.git
cd FADEC_LAB
python3 -m http.server 8000
```

Otwórz [http://localhost:8000/](http://localhost:8000/). Pliki kompilatora są w repozytorium i serwer udostępnia je razem z aplikacją. Kod pobrany z edytora zawiera kontrakt C17. Możesz go wczytać ponownie lub sprawdzić lokalnie poleceniem `cc -std=c17 -c nazwa-pliku.c`.

### Ćwiczenia w Adzie

Zainstaluj Node.js 22 lub nowszy oraz GNAT z poleceniem `gnatmake` dostępnym w ścieżce systemowej. Z katalogu głównego repozytorium uruchom:

```sh
node learn/ada/run.mjs fuel
node learn/ada/run.mjs --solution
```

Pierwsze polecenie sprawdza kod z `learn/ada/fadec_controller.adb` w lekcji dawkowania. Drugie uruchamia rozwiązania wzorcowe dla wszystkich lekcji. [Instrukcja Ady](learn/ada/README.md) · [Paczka ćwiczeń](https://pawelmical.github.io/FADEC_LAB/learn/ada/FADEC_Ada.zip)

## Model i testy

Model silnika, sterownik i kryteria zaliczenia są oddzielone. Próby C i Ady korzystają z tych samych siedmiu scenariuszy i cyklu 20 ms czasu symulacji. Progi i współczynniki w ćwiczeniach są parametrami szkoleniowymi. Opis założeń modelu i odniesienia do materiałów FAA są w [analizie technicznej](https://pawelmical.github.io/FADEC_LAB/learn/analiza.html).

Testy regresji modelu uruchomisz poleceniem `node --test tests/model.test.mjs`. Pakiet edytora jest w repozytorium. Do aktualizacji jego źródeł użyj `npm ci --prefix tools/editor`, a potem `npm run build --prefix tools/editor`.
