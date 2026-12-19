# LaserStudio

Lokale Web-App, die ohne Vektorprogramm fertige Dateien für den **xTool M2 (20-W-Diodenlaser)** erzeugt:
Vorlage wählen → Text eintragen → anpassen → SVG exportieren → in xTool Studio bzw. der xTool-App importieren.

Die App liefert **nur Geometrie**. Leistung, Geschwindigkeit und Durchgänge stellst du in der xTool-Software ein.
Es gibt kein Backend, keine Konten, kein Tracking und keine Maschinensteuerung; alles läuft im Browser.

Zusätzlich gibt es einen Bereich für den 3D-Druck: Foto → Lithophanie als STL (siehe unten).

## Starten

Voraussetzung: Node.js 22.12 oder neuer (getestet mit 22.23).

```bash
npm install
npm run dev          # http://localhost:5173
```

### Aufruf im Heimnetz (Handy, Tablet)

```bash
npm run dev:lan      # entspricht: npx vite --host
```

Vite zeigt danach eine „Network"-Adresse an, z. B. `http://192.168.178.20:5173`. Diese Adresse im Browser des
Handys öffnen (gleiches WLAN).

> **Teilen-Knopf:** Die Web Share API funktioniert nur in einem sicheren Kontext (https oder `localhost`).
> Über `http://192.168…` blendet der Browser sie aus; die App sagt das im Export-Reiter an. „Herunterladen"
> funktioniert immer – die Datei lässt sich danach aus dem Download-Ordner in der xTool-App öffnen.

### Statischer Build

```bash
npm run build        # Typprüfung + Build nach dist/
npm run preview      # dist/ lokal ausliefern (mit "-- --host" auch im Heimnetz)
```

`dist/` ist rein statisch und läuft unter jedem beliebigen Pfad eines Webservers (z. B. NAS, Raspberry Pi).
Ein Doppelklick auf `dist/index.html` (`file://`) genügt nicht, weil Browser dort keine Module und Schriften laden.

### Veröffentlichen über GitHub Pages (mit Passwort)

`.github/workflows/pages.yml` installiert, testet und baut die App bei jeder Änderung auf `main` und
veröffentlicht `dist/` über GitHub Pages. Einmalig im Repository einstellen:

1. *Settings → Secrets and variables → Actions → New repository secret*: Name `SITE_PASSWORD`, Wert = das
   gewünschte Passwort (mindestens 12 Zeichen). Fehlt es, bricht der Lauf ab und nichts wird veröffentlicht.
2. *Settings → Pages → Source*: „GitHub Actions".

GitHub Pages kann den Zugriff nicht selbst beschränken. Deshalb verschlüsselt `scripts/protect.mjs` nach dem
Build Programm und Styles (AES-256-GCM, Schlüssel per PBKDF2-SHA-256 mit 600 000 Runden) und setzt eine Seite
davor, die das Passwort abfragt und die App im Browser entschlüsselt. „Auf diesem Gerät merken" legt den
abgeleiteten Schlüssel im Browser ab. Passwort ändern: Secret neu setzen und den Workflow erneut starten.

Was das leistet und was nicht:

- Ohne Passwort lässt sich die veröffentlichte App nicht öffnen; die unverschlüsselten Dateien werden nicht
  mit veröffentlicht.
- Der Quelltext im Repository ist davon nicht geschützt. Ist das Repository öffentlich, kann ihn jeder lesen
  und die App selbst bauen.
- Wer die verschlüsselte Datei herunterlädt, kann Passwörter ohne Begrenzung durchprobieren. Der Schutz ist
  so stark wie das Passwort – kein Wort aus dem Wörterbuch, kein Name.
- Die Schriftdateien (frei lizenziert) liegen unverschlüsselt daneben.

### Aktualisieren

Eine neue Version einfach über den vorhandenen Ordner entpacken (Dateien ersetzen) und `npm run dev` erneut
starten. `npm install` ist nur nötig, wenn sich `package.json` geändert hat. Entwürfe und eigene Schriften liegen
im Browser (gleiche Adresse, gleicher Browser) und bleiben dabei erhalten.

Eigene Vorlagen ergänzen: in `src/templates/presets.ts` im Block der passenden Kategorie eine Zeile hinzufügen, zum Beispiel bei Weihnachten

```ts
w('tag-mond', 'Anhänger mit Mond', 'giftTag', 'Gute Nacht', ST('moon'));
```

(Kategorie-Kürzel, Kennung, Name, Form, Beispieltext, Anordnung: `T` nur Text, `ST` Motiv über Text, `SD` Motiv
links, `PR` Motiv links und rechts, `AR` Bogentext mit Motiv, `RG` Kranz, `MO` nur Motiv.) Die Tests prüfen jede
Vorlage automatisch darauf, dass Text und Motive im Teil liegen und sich nicht überdecken.

### Tests

```bash
npm test
```

## Farb-Konvention des Exports

| Bearbeitung | Darstellung im SVG                          | Farbe     |
| ----------- | ------------------------------------------- | --------- |
| Schneiden   | nur Kontur, keine Füllung, geschlossen      | `#FF0000` |
| Ritzen      | nur Kontur, keine Füllung                   | `#0000FF` |
| Gravieren   | nur Füllung, keine Kontur                   | `#000000` |

**Wichtig:** xTool Studio sortiert importierte Objekte nach Farbe in Ebenen, weist die Bearbeitungsart aber
**nicht selbst** zu. Nach dem Import je Farbe einmal Schneiden / Ritzen / Gravieren wählen.

Reihenfolge in der Datei: erst Gravur, dann Ritzlinien, dann Schnittkonturen – innen liegende Konturen
(Löcher, Buchstaben-Innenformen) vor den sie umschließenden, die Außenkontur zuletzt.

## Aufbau der SVG-Datei

- `width`/`height` in mm, `viewBox` mit 1 Einheit = 1 mm, Ursprung links oben an der Gesamtausdehnung.
- Ausschließlich `<path>`-Elemente mit absoluten Koordinaten (nur `M`, `L`, `C`, `Z`), auf 0,001 mm gerundet.
- Alle Verschiebungen und Skalierungen sind eingerechnet: kein `transform`, keine Gruppen.
- Kein `<text>`, `clipPath`, `mask`, `filter`, `<use>`, kein CSS. Jeder Text ist in Pfade umgewandelt.
- Gravierter Text wird beim Export zu einer überlappungsfreien Fläche vereinigt, damit Schreibschriften
  unabhängig von der Füllregel des Importprogramms vollflächig graviert werden.
- Text als Schnitt- oder Ritzkontur wird (abschaltbar) ebenfalls vereinigt: sich berührende Buchstaben ergeben
  eine durchgehende Kontur ohne Kreuzungen.

Die exportierte Datei enthält nur das Teil selbst (ohne Rand). Die Lage auf der Arbeitsfläche in der App dient
der Kontrolle; platziert wird in der xTool-Software.

### Nach dem ersten Import prüfen

Der Export-Reiter zeigt das **Sollmaß**. Stimmt die Größe in xTool Studio nicht damit überein, in den
Einstellungen von xTool Studio den Wert „SVG-Import-DPI" prüfen (72/96) und erneut importieren.
Ob xTool die mm-Angaben unabhängig von dieser Einstellung übernimmt, ist in der xTool-Dokumentation nicht belegt.

### PNG-Fallback

Der PNG-Export rastert das Design mit 300 dpi (Auflösung als `pHYs`-Angabe in der Datei), weißer Grund,
alles schwarz. Er ist als Ausweg gedacht, falls der SVG-Import scheitert, und unterscheidet nicht nach
Bearbeitungsart. Sehr große Designs werden mit geringerer Auflösung erzeugt (die App meldet das).

## Gerätemaße

| Modul                      | Arbeitsfläche  | Quelle                                       |
| -------------------------- | -------------- | -------------------------------------------- |
| Laser 10 W / 20 W          | 426 × 320 mm   | xTool M2 FAQ                                 |
| Druckmodul (CMYK-Inkjet)   | 300 × 284 mm   | xTool M2 FAQ, „maximum printable area"       |

Die Werte stehen in `src/model/types.ts` (`WORKSPACES`). Überschreitet das Design die gewählte Fläche oder ragt
es an seiner Position über den Rand, warnt die App in der Vorschau und im Export-Reiter.

## Bedienung in Kürze

- **Vorlagen:** über 180 fertige Vorlagen in neun Kategorien (Weihnachten & Winter, Geburtstag & Feiern,
  Hochzeit & Liebe, Baby/Kind/Feste, Zuhause & Schilder, Küche & Vorrat, Garten & Natur, Tiere, Grundformen),
  mit Kategorie-Auswahl und Suche. Eine Vorlage ist eine Form plus Anordnung von Text und Motiven; nach dem
  Öffnen ist alles frei änderbar. Der in der Galerie eingegebene Text ersetzt den Haupttext der Vorlage.
- **Formen:** 38 Stück – die neun Grundformen (Schlüsselanhänger, Namens-/Türschild, Untersetzer rund und
  sechseckig, Geschenkanhänger, Weihnachtskugel, Lesezeichen, Etikett, Pflanzstecker) und 29 Figurenformen
  als Schnittkontur (Stern, Herz, Tanne, Glocke, Schneeflocke, Schneemann, Lebkuchenmann, Stiefel, Engel, Haus,
  Wolke, Mond, Krone, Knochen, Osterei, Hase, Kürbis, Gespenst …). Figurenformen haben nur eine Breite, die
  Höhe folgt aus der Figur; das Loch sitzt in einer Öse oder im Körper.
- **Motive:** rund 75 Figuren (Sterne, Schneeflocken, Tanne, Glocke, Herz, Ringe, Pfote, Tasse, Haus …) im
  Reiter „Dekor". Figur antippen = einfügen; in der Vorschau ziehen, an den Ecken skalieren und am runden
  Griff über dem Auswahlrahmen drehen (rastet bei Vielfachen von 45° ein); Größe, Drehung (auch per Knopf ±15°/±90°),
  Position und Gravieren / Ritzen / Schneiden je Motiv. Alle Figuren sind in dieser App als Pfade gezeichnet
  (`src/art/figures.ts`), es werden keine fremden Cliparts oder Bilder verwendet.
- **Form:** Maße in mm, Eckenradius, Aufhängeloch (Position, Durchmesser, Steg zum Rand).
- **Rahmen** (ebenfalls unter „Dekor"): Doppellinie, Art-déco-Ecken, Wellenrand, Punktlinie, Lorbeer, geometrisch. Linien werden geritzt,
  Punkte und Blätter graviert.
- **Text:** mehrzeilig, Größe als **Versalhöhe in mm** (Höhe eines Großbuchstabens), Laufweite, Zeilenabstand,
  Ausrichtung, automatisches Einpassen, je Block Gravieren / Ritzen / Schneiden. Vorlagen mit Motiv geben dem
  Text ein **eigenes Textfeld** (gestrichelt in der Vorschau), in das er eingepasst wird; Breite und Höhe des
  Felds stehen unter „Größe und Satz", dort lässt es sich auch abschalten.
- **Maße ändern:** Ändern sich Breite, Höhe, Loch oder Rahmen, wandern Motive und Textfelder im selben
  Verhältnis mit.
- **Text auf Kreisbogen:** im Reiter „Text" unter „Verlauf" – Gerade, Bogen oben, Bogen unten. Der Mittelpunkt
  des Bogens ist die Mitte des Textfelds der Vorlage (beim runden Untersetzer die Teilmitte); Verschieben
  versetzt den ganzen Bogen. Der Radius gilt für
  die Grundlinie und wird automatisch aus der Vorlage bestimmt oder in mm vorgegeben. Mit „Einpassen" überspannt
  der Text höchstens 150°. Jeder Buchstabe wird einzeln gedreht, nicht verzerrt.
- **Schreibschrift als Kontur:** Bei Ritzen/Schneiden vereinigt „Überlappende Buchstaben vereinigen"
  (Voreinstellung: an) die Glyphen zu einer Kontur. Vorschau und Export zeigen dieselbe Geometrie.
- **Serie:** Namensliste einfügen (ein Name je Zeile, höchstens 500). Je Name entsteht ein Teil; der Name ersetzt
  den gewählten Textblock, alles andere stammt aus dem Entwurf. Die Teile werden zeilenweise im Raster auf der
  gewählten Arbeitsfläche angeordnet (Abstand und Rand in mm einstellbar); passen nicht alle auf eine Fläche,
  entstehen mehrere Bögen mit je einer eigenen SVG-Datei. Die Datei enthält das Raster ohne Rand; der Rand
  bestimmt nur, wie viele Teile je Bogen Platz haben.
- **Vorschau:** mm-Raster (10 mm, beim Hineinzoomen 1 mm) und Umriss der Arbeitsfläche. Elemente antippen und
  ziehen; an den Eckgriffen skalieren; leere Fläche ziehen verschiebt die Ansicht; Mausrad oder zwei Finger zoomen.
  Pfeiltasten verschieben die Auswahl um 0,5 mm (mit Umschalt 5 mm).
- **Rückgängig/Wiederholen:** Knöpfe oben oder Strg+Z / Strg+Umschalt+Z.
- **Entwürfe:** liegen im `localStorage` dieses Browsers; der Arbeitsstand wird zusätzlich automatisch gemerkt.
  Eigene Schriften liegen in IndexedDB desselben Browsers.

## Lithophanie für den 3D-Drucker

Ein zweiter, vom Laser-Teil unabhängiger Bereich (Galerie → „Lithophanie (3D-Druck)"): Ein Foto wird in ein Relief
umgerechnet, dunkle Stellen dick, helle dünn. Gedruckt und von hinten beleuchtet erscheint das Bild.

- **Eingabe:** JPG, PNG, WebP. Das Bild wird nur im Browser verarbeitet (längste Kante intern höchstens 2400 px).
- **Kennlinie:** Helligkeit nach Rec. 709, optional auf das 1. bis 99. Perzentil gespreizt, dann Gamma; die Dicke
  ist linear: `Dicke = dünn + (dick − dünn) · (1 − Helligkeit)`. Voreinstellung 0,8 bis 3,0 mm.
- **Größe:** Bildbreite in mm, die Höhe folgt aus dem Seitenverhältnis; optionaler Rahmen mit eigener Dicke.
- **Export:** binäres STL, geschlossener Körper (Reliefseite, ebene Rückseite, Seitenwände). Stehend exportiert
  gilt X = Breite, Y = Dicke, Z = Höhe; die Reliefseite zeigt nach vorn (−Y). Die Rasterweite (Voreinstellung
  0,2 mm) bestimmt Detailgrad und Dateigröße; ab 2 Mio. Dreiecken (100 MB) wird der Export gesperrt.
- **Vorschau:** „Durchlicht" zeigt die Helligkeitsverteilung schematisch (linear zur Dicke, ohne Materialmodell),
  „Relief" die unbeleuchtete Oberfläche. Wie das Ergebnis wirklich aussieht, hängt von Filament, Schichthöhe und
  Lichtquelle ab und zeigt erst der Probedruck.
- **Druck (gängige Richtwerte, nicht an einem Drucker geprüft):** hochkant, 100 % Füllung, Schichthöhe etwa
  0,08 bis 0,12 mm, helles durchscheinendes Filament (üblich: weißes PLA), Brim gegen Umkippen.
- **Nicht enthalten:** Zuschneiden des Bildes, gebogene oder zylindrische Lithophanien, Ständer, Farb-Lithophanien,
  3MF-Export.

## Schriften

Zehn mitgelieferte Schriften unter `public/fonts/`, alle unter der **SIL Open Font License 1.1**
(Lizenztexte in `public/fonts/licenses/`), alle mit Ä Ö Ü ä ö ü ß:

| Kategorie | Schriften                                   |
| --------- | ------------------------------------------- |
| Serif     | Crimson Text, PT Serif                      |
| Sans      | Lato, Poppins, Fira Sans                    |
| Script    | Pacifico, Great Vibes                       |
| Display   | Abril Fatface, Bebas Neue, Stardos Stencil  |

Eigene TTF-/OTF-Dateien lassen sich im Text-Reiter laden; sie bleiben im Browser und werden nirgends hochgeladen.
Für die Lizenz eigener Schriften bist du selbst verantwortlich. Zeichen, die eine Schrift nicht enthält, werden
ausgelassen und in der App gemeldet.

## Bekannte Grenzen

- Beim **Schneiden** von Text fallen Innenformen heraus (O, A, B …). Das Vereinigen ändert daran nichts –
  dafür ist „Stardos Stencil" mit Stegen dabei. Sehr feine Schreibschriften ergeben als Schnittkontur dünne,
  bruchempfindliche Stege; das prüft die App nicht.
- Vereinigt wird je Textblock. Zwei verschiedene Textblöcke, die sich überlappen, bleiben getrennte Konturen.
- Serie: Mit „Einpassen" bekommt jeder Name seine eigene Schriftgröße (kurze Namen groß, lange klein). Für eine
  einheitliche Größe „Einpassen" abschalten und die Versalhöhe so wählen, dass der längste Name passt.
- Serie: Das Raster ist ein einfaches Zeilenraster ohne Verschachtelung; Sechsecke und Kreise werden nicht
  versetzt angeordnet. Gemeinsame Schnittlinien benachbarter Teile gibt es nicht (Mindestabstand einstellbar).
- Bogentext: mehrzeiliger Text liegt auf konzentrischen Bögen; der Bogen lässt sich nicht frei drehen.
- Rahmen werden nicht um Löcher herumgeführt; kreuzt ein Rahmen das Loch, warnt die App.
- Vorlagen: Die Anordnung ist für kurze Texte ausgelegt. Lange oder mehrzeilige Eingaben werden kleiner
  eingepasst, aber nicht neu umbrochen. Bei Vorlagen, die den Spruch oben behalten („Happy Birthday", „Zur
  Taufe", „Mein erstes Weihnachten"), ersetzt die Eingabe die untere Zeile.
- Motive: Die App prüft nicht, ob sich Motive und Text nach eigenem Verschieben überdecken oder über den Rand
  ragen (die mitgelieferten Vorlagen sind darauf getestet). Geschnittene Motive fallen samt Innenflächen heraus.
- Figurenformen haben keinen umlaufenden Rahmen. Dünne Stellen (Schneeflocke, Ballonschnur, Engelsflügel) sind
  bei kleinen Breiten bruchempfindlich; die Mindestbreite verhindert das nicht vollständig.
- Text lässt sich nicht drehen (für Lesezeichen setzen einige Vorlagen die Buchstaben untereinander).
- Der Import in xTool Studio und die xTool-App wurde nicht an einem Gerät geprüft (siehe „Nach dem ersten
  Import prüfen").

## Projektstruktur

```
src/geo/         Pfade, Formen, Bogenlängen-Abtastung, Boolesche Operationen (paper.js), Schnittreihenfolge
src/art/         Figuren für Motive und Figurenformen (als Pfade gezeichnet)
src/templates/   Formen (index.ts), Rahmenstile (frames.ts), Vorlagenkatalog (presets.ts)
src/model/       Datenmodell, Vorgaben, Mitziehen der Anordnung bei Maßänderungen
src/text/        Schriften laden (opentype.js), Textsatz gerade und auf Kreisbogen -> Pfade, Vereinigen
src/compile.ts   Entwurf -> Geometrie in mm, Serie -> Raster und Bögen
src/export/      SVG, PNG, Download/Teilen
src/litho/       Lithophanie: Bild -> Dickenkarte -> STL
src/state/       Undo/Redo, Entwürfe (localStorage), eigene Schriften (IndexedDB)
src/ui/          Oberfläche (React)
tests/           Vitest
```
