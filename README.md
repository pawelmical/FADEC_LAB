# FADEC Lab

Interaktywny symulator dwuwirnikowego silnika turbowentylatorowego. Uruchom silnik w przekroju 3D, zmień położenie manetki i obserwuj N1, N2, temperaturę spalin (EGT) oraz przepływ paliwa. W warsztacie możesz też napisać własny sterownik i sprawdzić, jak zmienia się reakcja silnika.

[Otwórz symulator](https://pawelmical.github.io/FADEC_LAB/) · [Programuj FADEC](https://pawelmical.github.io/FADEC_LAB/#programuj) · [Przeczytaj analizę techniczną](https://pawelmical.github.io/FADEC_LAB/learn/analiza.html)

## Pierwsze ćwiczenie

1. Otwórz **Programuj FADEC** i wybierz **Dawka paliwa**.
2. Kliknij **Kompiluj i uruchom testy**. Kod startowy celowo nie spełnia części wymagań. Kliknij niezaliczony test wzrostu dawki, żeby zobaczyć cykl, w którym paliwo skoczyło za szybko.
3. Zmień funkcję `fadec_step` lub kliknij **Wstaw rozwiązanie**. Uruchom testy ponownie, porównaj wykres ze wzorcem i odtwórz próbę na modelu 3D.

Pozostałe lekcje obejmują regulację N1, rozruch i reakcję na utratę lub zamrożenie odczytu N2. Kod C kompiluje się w przeglądarce do WebAssembly. Pierwsza kompilacja pobiera ok. 29 MB narzędzi Clang.

## Uruchomienie lokalne

Potrzebujesz Gita, Pythona 3 oraz przeglądarki z obsługą WebGL do wyświetlenia modelu 3D.

```sh
git clone https://github.com/pawelmical/FADEC_LAB.git
cd FADEC_LAB
python3 -m http.server 8000
```

Otwórz [http://localhost:8000/](http://localhost:8000/). Do uruchomienia warsztatu C lokalnie nadal potrzebne jest połączenie z internetem przy pierwszym pobraniu kompilatora.

### Ćwiczenia w Adzie

Zainstaluj Node.js 22 lub nowszy oraz GNAT z poleceniem `gnatmake` dostępnym w ścieżce systemowej. Z katalogu głównego repozytorium uruchom:

```sh
node learn/ada/run.mjs fuel
node learn/ada/run.mjs --solution
```

Pierwsze polecenie sprawdza kod z `learn/ada/fadec_controller.adb` w lekcji dawkowania. Drugie uruchamia rozwiązania wzorcowe dla wszystkich lekcji. [Instrukcja Ady](learn/ada/README.md) · [Paczka ćwiczeń](https://pawelmical.github.io/FADEC_LAB/learn/ada/FADEC_Ada.zip)

## Model i testy

Model silnika, sterownik i kryteria zaliczenia są oddzielone. Próby C i Ady korzystają z tych samych siedmiu scenariuszy i cyklu 20 ms czasu symulacji. Progi i współczynniki w ćwiczeniach są parametrami szkoleniowymi. Opis założeń modelu i odniesienia do materiałów FAA są w [analizie technicznej](https://pawelmical.github.io/FADEC_LAB/learn/analiza.html).
