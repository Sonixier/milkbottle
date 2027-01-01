# Milchflasche in 3D

Interaktive Simulation für den Browser, auf Smartphones ausgelegt. `index.html` enthält alles und läuft ohne Server und ohne Netz.

**Bedienung:** Flasche ziehen verschiebt sie, ein zweiter Finger dreht sie dabei. Daneben ziehen dreht die Ansicht, zwei Finger zoomen. Der Regler „Gießen“ kippt die Flasche und federt zurück.

| Datei | Inhalt |
| --- | --- |
| `src/rigid.js` | Starrkörper: Impulse, Reibung, Kontakte mit Tisch und Boden |
| `src/milk.js` | Schwappen, Wellen, Ausfluss, Tropfen, Pfützen |
| `src/sim.js` | Hand, Deckel, Bruch, Kopplung von Milch und Flasche |
| `src/view.js` | Rendering mit three.js |
| `src/audio.js` | synthetisierte Geräusche |

Einheiten sind Dezimeter, Kilogramm und Sekunden, 1 dm³ ist also 1 Liter.

Die Milch in der Flasche ist kein volles Strömungsmodell: Die Oberfläche folgt einem Pendel mit der Eigenfrequenz eines runden Behälters, darüber liegt ein Wellenfeld. Das Volumen bleibt beim Gießen und Zerbrechen erhalten.

`npm install`, `npm run build`, `npm test`
