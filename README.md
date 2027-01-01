# 🥛 Milchflaschen-Simulation

Eine realistische 3D-Simulation einer Milchflasche, die im Webbrowser läuft — optimiert für Smartphones.

## Features

- **3D-Glasflasche** mit physisch basiertem Rendering (Transmission, Reflexionen, Clearcoat)
- **Realistische Milch-Physik**: Die Milch schwappt trägheitsbasiert beim Bewegen der Flasche
  - Feder-Dämpfer-System für das Überschwappen
  - Ripple-Wellen bei starken Beschleunigungen
  - Die Milch-Oberfläche richtet sich immer an der effektiven Schwerkraft aus
- **Deckel öffnen/schließen** — bei geöffneter und geneigter Flasche gießt die Milch mit einem Partikelsystem aus
- **Flasche fallen lassen** — starre Körperphysik mit Kollision und realistischer Reibung; harte Aufpralle zerbrechen das Glas in Splitter und lassen Milch auslaufen
- **Touch-Steuerung**: Flasche antippen und ziehen (Federphysik), kurzes Tippen stupst sie an
- **Reset** stellt nach einem Glasbruch Flasche, Milch und Physik-Körper wieder her

## Technologie

| Komponente | Technologie |
|---|---|
| 3D-Rendering | [Three.js](https://threejs.org/) r160 |
| Physik-Engine | [cannon-es](https://pmndrs.github.io/cannon-es/) |
| Milch-Schwappen | Custom Feder-Dämpfer-System + Vertex-Displacement |
| Ausgießen | GPU-Partikelsystem |

Alles läuft client-seitig, keine Build-Tools nötig — einfach im Browser öffnen.

## Starten

Da ES Modules und Import Maps verwendet werden, muss die Seite über einen HTTP-Server ausgeliefert werden:

```bash
# Mit Python
python3 -m http.server 8080

# Oder mit Node
npx serve .

# Oder mit PHP
php -S localhost:8080
```

Dann `http://localhost:8080` im Browser öffnen. Für Smartphone-Test im gleichen WLAN:
`http://<rechner-ip>:8080`

## Steuerung

| Aktion | Ergebnis |
|---|---|
| Flasche antippen & ziehen | Flasche folgt dem Finger mit Federphysik, Milch schwappt |
| Kurz antippen | Stupst die Flasche an |
| 🔒 Öffnen | Deckel öffnen/schließen |
| ⬇️ Fallen lassen | Flasche aus luftiger Höhe fallen lassen |
| 🔄 Reset | Alles zurücksetzen |

## Projektstruktur

```
├── index.html          # Einstiegspunkt, Import Map, UI
├── css/
│   └── style.css       # UI-Styling (Glassmorphism-Buttons)
└── js/
    ├── main.js         # Scene, Renderer, Licht, Physik-Welt, Touch, Game-Loop
    ├── bottle.js       # Flaschen-Geometrie (Lathe), Glas-Material, Physik-Körper, Deckel
    └── milk.js         # Milch-Volumen, Schwapp-Simulation, Oberflächen-Shader, Ausgieß-Partikel
```

## Physik-Details

### Schwapp-Modell
Die Milch-Oberfläche wird als Feder-Dämpfer-System simuliert. Die Ziel-Neigung ergibt sich aus der **effektiven Schwerkraft** im lokalen Flaschen-Koordinatensystem:

```
F_eff = F_gravitation − F_beschleunigung (Trägheit)
```

Bewegt man die Flasche nach rechts, wirkt die Trägheit nach links — die Milch staut sich an der rechten Wand, genau wie in echt. Die Federkonstante (k=60) und Dämpfung (c=7) sind so abgestimmt, dass realistisches Überschwappen mit ein paar schwingenden Nachläufern entsteht.

### starre Körperphysik
Die Flasche besteht aus drei zusammengesetzten Zylinder-Collidern (Körper, Schulter, Hals) mit angepasster Masse (1,2 kg), Reibung (0,62) und ohne elastische Restitution. Ab einer Aufprallgeschwindigkeit von 4,5 Einheiten/s wird die intakte Flasche durch 18 ballistisch animierte Glassplitter ersetzt; der starre Körper wird bis zum Reset aus der Physikwelt entfernt.
