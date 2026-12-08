# Other strings and text conventions

Everything on-screen text related that is not in `translations.csv`, plus the conventions needed to read the CSV. FACT = read from `dump-1.bin` / `full.asm`; GUESS = interpretation. Scripts were scratch scripts under /tmp (`python3 -I`), not kept in `tools/`.

## 0. Contents and counts

| Part | Where | What |
|---|---|---|
| `texts/translations.csv` | this directory | **422 rows**: 345 with text, 77 `blank` (padding-only fields) from the five-language tables: 188 `r24`, 65 `r22`, 46 `single`, 83 `g20`, 40 `langmajor`. Columns: `key, tag, flash_addr, de, en, fr, it, es, layout, ptr_addr, trailer_hex, table, note`. |
| Section 1 | | character code to glyph mapping (label tables) |
| Section 2 | | the five table layouts and how key, tag and position bytes are read |
| Section 3 | | language-major tables (weekdays, OBC titles, DSP labels, monitor titles, clock header) |
| Section 4 | | OBC request frames stored where text pointers are expected |
| Section 5 | | TV standards and countries |
| Section 6 | | text in the OSD display lists |
| Section 7 | | remaining strings (traps, radio labels, test texts) |
| Section 8 | | event records and the text handlers 0x038EB8 / 0x03A374 / 0x03D3A4 |

How the strings were found (FACT): pointers are `off16, page16` data pointers (`address = page * 0x4000 + (off & 0x3FFF)`, pages 4-7 = flash 0x10000-0x1FFFF; page 6 also from the OSD-region tables at 0x009C3A). A "record" is five consecutive valid pointers (German, English, French, Italian, Spanish, order checked on hundreds of rows) to NUL-terminated strings. Runs of consecutive valid pointers were found over 0x009C3A-0x009D49 and 0x011500-0x01DA00; groups of five were taken from the end of each run (the first pointer-looking words of a run are often the trailing bytes of the previous record), then extended by +-20/22/24 bytes over records that contain empty strings. Unreferenced printable strings are listed in sections 5 and 7. Known hole of the method (GUESS): a list element whose five pointers are all blank, with no neighbouring record, is not found; the leftover relaxed candidates (4 groups) were OBC-frame lists and a clock header, none was text.

`strings.txt` (1,493 printable runs of 5+ characters) was cross-checked: outside 0x010000-0x01DA00 the only runs with 4+ letters are the display-list texts and the standards list at 0x0109B8-0x0109F4; the rest is code or data noise (FACT for the check, GUESS that no text lives anywhere else, since code is not scanned for text that the code assembles at run time).

## 1. Character codes used in the flash strings

FACT: ASCII 0x20-0x7E is plain ASCII. Everything else is the OSD chip's own character codes (the label strings are copied to the chip as-is by `0x03DB78`, `osd_format.md` section 3.3). The accented letters are inferred from the words they sit in; "FACT" in the basis column means 3+ unambiguous words, "GUESS" means 1-2 words. The decode in the CSV uses this table; any other code shows as `<XX>` (hex).

| Code | Char | Count in CSV | Example (lang: text) | Basis |
|---|---|---|---|---|
| 0x01 | ö | 2 | de: alles löschen | FACT: "löschen", "Höhen" |
| 0x08 | (blank) | - | blank cell used as padding; fields are padded to their width with 0x08 | FACT: padding/blank cell, 9-27 bytes of 0x08 precede or fill most fields |
| 0x0A | ú | 5 | es: Búsqueda | GUESS: only "Búsqueda" (es) |
| 0x0C | ü | 22 | de: Uhrtaste lang drücken | FACT: "zurück", "drücken", "Standlüftung" |
| 0x10 | à | 4 | it: Luminosità | GUESS: "Luminosità", "Intensità" (it) |
| 0x11 | á | 2 | es: Sábado | GUESS: "Sábado" (es); also "Velocit\x11" in the it slot (maybe a typo for à) |
| 0x15 | ä | 5 | de: ändern | FACT: "ändern", "Schärfen", "Gespräch" |
| 0x1D | é | 47 | fr: Appuyer longtemps pour mémo | FACT: 100+ French words ("Mémoire", "Sélection", "Téléphone") |
| 0x80 | À | 1 | it: ADATT. LUMINOSITÀ MONITOR | GUESS: "LUMINOSIT\x80" / "ADATT. LUMINOSIT\x80" (it, upper case) |
| 0x84 | ì | 5 | it: Lunedì | FACT: "Lunedì", "Martedì", ... "Venerdì" (it) |
| 0x85 | í | 4 | es: Límite | FACT: "Día", "Límite" (es) |
| 0x8D | É | 3 | fr: MODULE VIDÉO | GUESS: "LUMINOSITÉ", "MODULE VIDÉO" (fr, upper case) |
| 0x8E | ó | 18 | es: Configuración | FACT: "Televisión", "Selección", "Código", ... (es) |
| 0x9C | Ó | 5 | es: MÓDULO DE VIDEO | FACT: "MÓDULO", "NAVEGACIÓN", "FUNCIÓN", "VERSIÓN" (es, upper case) |
| 0x9F | Ö | 1 | de: RAUMGRÖSSE | GUESS: "RAUMGR\x9fSSE" = RAUMGRÖSSE (de, upper case) |
| 0xA2 | " | 4 | it: Tenere "Orologio" premuto | GUESS: it text "Tenere \xa2Orologio\xa2 premuto" (quote marks) |
| 0xAC | ─ | 100 | de: ─── PIN CODE ────────────────── | GUESS: runs of 0xAC frame the screen titles ("\xac\xac\xac PIN CODE \xac...") = a horizontal line glyph |

Notes (FACT unless marked):
- Not seen in any label string: Ä, Ü, ß, è, ò, ù, ê, ç, ñ (only the accented letters in the table above occur; the country list even spells Spain "Espana"). If these glyphs exist in the chip they are not used by the flash strings.
- 0x08 = blank cell. Most fields are padded to their width with 0x08 (and the 24-byte lists of 0x014000 contain 9-13 byte strings of only 0x08). 0x09 appears once or twice in some padding strings at a position that differs per language (for example the 0x014000 record: 12 x 0x08 then 0x09 in the Spanish string). GUESS: a marker cell (cursor or underline position of the field), not a visible character.
- 0xAC repeats to draw the title bars of the 24-byte lists (`... ─── PIN CODE ────...`, 100 uses). GUESS: horizontal line glyph.
- The weekday table uses the same codes ("Lunedì" = 0x84, "Mi\x1drcoles" = 0x1D, "S\x11bado" = 0x11).
- The country list uses 0x9F for Ö ("Österreich"); it is the only upper-case Ö.
- The text from **I-Bus frames** (radio, telephone) uses a different code set: 0xA0-0xA6 are translated by `0x03C41C` to Latin-1 ß Ä Ö Ü ä ö ü (section 8.6). That function is the only place where this mapping is read from the code; it is used for the one 38-byte buffer at RAM 0xD192 (page 0x15, row 4), called from 0x03C4C4. The chip-code to glyph mapping for incoming codes 0xA0-0xFF in general is a runtime RAM table (section 8.6, open).

## 2. Layouts of the label tables

FACT: five pointers always come in the order DE, EN, FR, IT, ES. The 20 bytes of pointers are followed or preceded by position bytes depending on the reader:

| Layout | Record size | Bytes around the five pointers | Used by (FACT) |
|---|---|---|---|
| `r22` | 22 | 5 pointers, then `col, row` (2 bytes). The **two bytes before** the pointers (CSV `key`, `tag`) are the `col, row` of the previous record, or filler for the first. | Menu item lists (page records, `peripherals.md` section 6.3): 0x02139C reads `+0x14 = column, +0x15 = row` after the pointers and stops on column 0. The table at 0x01C28E is read by 0x03ABEC with the **leading** byte as key (keys 0x17 "Wahl/Keys", 0x18 "TOP-8"...), so there `key` is a real key and `tag` is 0. |
| `r24` | 24 | 5 pointers, then `col, row, attr, 0` (4 bytes). In the CSV `key` = col and `tag` = row of the trailer (so `key, tag` are the position that the walker 0x02DA78 passes to 0x03D95E, `attr` is in `trailer_hex` byte 3). | Screen item lists reached from the screen records (`peripherals.md` section 6.1, +0x0A and +0x0E): 0x02DA78 and 0x02DAEC. Also the six OBC labels at 0x009C3A and the lists around 0x014000 and 0x01CDE4/0x01CEA8. |
| `g20` | 20 | 5 pointers only | Consecutive five-language lines (text lines of the phone, auxiliary heating, safety notice, on/off, units); the index is `lang + 5 * item`. |
| `single` | 22 or 24 | an isolated record; key, tag = the two bytes before | titles |
| `langmajor` | 4 x (items) | the same pointers but stored language by language (section 3). `tag` = item index. | weekday names etc. |

The `flash_addr` column is the address of the record as the layout reads it (for `r22`: the leading `key` byte; for `r24`, `g20`, `langmajor`: the first pointer). `ptr_addr` is always the first pointer. All values are hex strings; `0x..` fields are empty where not applicable.

How to read a label at run time (FACT): `str = ptr[lang]`, the language index is RAM 0x851C (menu code) or 0x8498 (walker 0x022AA2). So the CSV columns are the language values of that index (0 = German ... 4 = Spanish).

Where the tables are (record chains; first pointer slot, count, German and English text of the first record; blank-only chains are padding or erase strings):


| Layout | First pointer slot | Records | DE of first | EN of first |
|---|---|---|---|---|
| r24 | 0x009C3A | 6 | Limit | Limit |
| single | 0x009D1A | 1 |  |  |
| g20 | 0x0115FC | 3 | Uhrtaste lang drücken | Hold clock key to switch off |
| single | 0x01192E | 1 | Autostore | Autostore |
| r22 | 0x011A3C | 2 | Suchlauf | Search |
| r22 | 0x011A7E | 4 | Programm | Program |
| r22 | 0x011B06 | 6 | Programm | Programme |
| r22 | 0x011BB6 | 4 | S e i t e n w a h l | P a g e |
| single | 0x011C24 | 1 |  |  |
| r22 | 0x011D04 | 2 | Programm | Program |
| r22 | 0x011D5C | 5 | Programm | Programme |
| single | 0x011DF6 | 1 | Programm | Program |
| single | 0x011E38 | 1 | Programm Nr. | Program ? |
| single | 0x011E64 | 1 | Programm | Program |
| single | 0x011EAA | 1 | Display | Display |
| r22 | 0x011F02 | 5 | Programm | Program |
| r22 | 0x011F86 | 3 | 4:3 | 4:3 |
| r22 | 0x012042 | 3 | Programm | Programme |
| r22 | 0x0125AA | 6 | Kontrast | Contrast |
| single | 0x01269E | 1 | Helligkeit | Brightness |
| single | 0x0126FA | 1 |  |  |
| single | 0x01273C | 1 |  |  |
| single | 0x012768 | 1 | TV Norm | TV-Format |
| r22 | 0x01281E | 5 | Kontrast | Contrast |
| single | 0x0128A2 | 1 | Farbton | Tint |
| single | 0x0128CE | 1 | TV Norm | TV-Format |
| single | 0x012910 | 1 |  |  |
| single | 0x012968 | 1 | Kontrast | Contrast |
| single | 0x0129FC | 1 | Farbe | Colour |
| g20 | 0x013C4C | 2 | ein | on |
| g20 | 0x013D80 | 2 |  |  |
| r24 | 0x014000 | 3 |  |  |
| single | 0x0140C0 | 1 |  |  |
| r24 | 0x0141AE | 3 | PIN CODE | PIN CODE |
| r24 | 0x01420E | 8 | FUNKTIONEN | FUNCTION |
| r24 | 0x0142E6 | 12 | EINSTELLUNGEN | SET |
| r24 | 0x01444A | 6 | TASTATUR | KEY |
| single | 0x014520 | 1 |  |  |
| r24 | 0x014550 | 4 | REGISTER | DIRECTORY |
| single | 0x0145CC | 1 |  |  |
| r24 | 0x014614 | 2 |  |  |
| r24 | 0x01465C | 5 | INFO | INFO |
| r24 | 0x014702 | 4 | FERNBEDIENUNG | REMOTE CONTROL |
| r24 | 0x014800 | 10 | EINSCHALTZEITEN | TIMER PRESET |
| r24 | 0x014920 | 2 | Speicher | Memo |
| single | 0x014968 | 1 |  |  |
| r24 | 0x014998 | 3 | ANRUF VON | CALL FROM |
| single | 0x014A26 | 1 |  |  |
| r24 | 0x014A56 | 3 | Einstellungen | Set |
| r24 | 0x014B16 | 13 | EINSTELLUNGEN | SET |
| r24 | 0x014C80 | 2 |  |  |
| single | 0x014CC8 | 1 |  |  |
| r24 | 0x014D0E | 3 | CODE | CODE |
| r24 | 0x014D9A | 4 | TOP-8 | TOP-8 |
| r24 | 0x014E30 | 13 | EINSTELLUNGEN | SET |
| single | 0x014FC8 | 1 | <09> |  |
| r24 | 0x015148 | 5 | SERVICE MODE | SERVICE MODE |
| r24 | 0x01521A | 9 | Hinweis : | Message : |
| r24 | 0x01530A | 9 | Speicher | Memo |
| r24 | 0x0153FA | 3 | TELEFON | TELEPHONE |
| g20 | 0x016F04 | 4 |  |  |
| g20 | 0x016F84 | 18 |  |  |
| g20 | 0x0174B8 | 6 | Zum Schärfen Zündschlüssel | To activate, turn ignition |
| single | 0x017544 | 1 | <09> |  |
| single | 0x01756C | 1 | <09> |  |
| single | 0x017B84 | 1 | neu | set |
| g20 | 0x018000 | 1 | zurück  Zwischenzeit   Stop | return  Interim-time   stop |
| r24 | 0x018014 | 2 |  |  |
| g20 | 0x01805C | 4 | VERBRAUCH | CONSUMPTION |
| g20 | 0x0180BE | 2 | Neu berechnen?     ja  nein | Recalculate?        yes  no |
| single | 0x018164 | 1 | Verbr | Cons |
| g20 | 0x0181E6 | 3 | aus | off |
| g20 | 0x0183AA | 4 |  |  |
| r24 | 0x0183FA | 7 | Limit | Limit |
| g20 | 0x01850A | 2 | km | mls |
| single | 0x018562 | 1 |  |  |
| single | 0x019488 | 1 | JAZZCLUB | KATHEDRALE |
| single | 0x0194C8 | 1 | JAZZ CLUB | CATHEDRAL |
| single | 0x0194E8 | 1 | switch off | ROOM SIZE |
| single | 0x019508 | 1 | JAZZ CLUB | CATHEDRALE |
| single | 0x019528 | 1 | déconnecter | DIMENS. PIECE |
| single | 0x019568 | 1 | spento | DIMEN. SALA |
| single | 0x019588 | 1 | CLUB DE JAZZ | CATEDRAL |
| single | 0x0195A8 | 1 | desactivar | AMPLITUD |
| g20 | 0x0195C4 | 6 |  |  |
| g20 | 0x01964C | 9 |  |  |
| r24 | 0x019BBA | 3 | m     manuelle Senderwahl | m     Manual station choice |
| single | 0x019D7A | 1 | a |  |
| g20 | 0x019E10 | 2 | N O   M A G A Z I N E | C D   C H E C K |
| r24 | 0x019E7E | 3 |  |  |
| r24 | 0x019EF4 | 4 | Tiefen | Bass |
| g20 | 0x01A024 | 2 |  |  |
| single | 0x01A0D6 | 1 | LW | SW |
| r24 | 0x01A150 | 4 | << >>  schneller Vor-/Rückl | << >>  Fast forward/reverse |
| single | 0x01A1EE | 1 | <<R | SCAN |
| r24 | 0x01A216 | 2 | << >> schneller Vor-/Rückl. | << >> Fast forward/reverse |
| r24 | 0x01A284 | 4 | m     manuelle Senderwahl | m     Manual station choice |
| r24 | 0x01A2FC | 3 |  |  |
| single | 0x01A37E | 1 | II | I |
| single | 0x01A3B8 | 1 |  |  |
| r24 | 0x01A424 | 4 |  |  |
| single | 0x01A4A4 | 1 | >> | <R |
| r22 | 0x01B112 | 12 | Uhr | Time |
| r22 | 0x01B732 | 5 | DER MONITOR WIRD | THE MONITOR HAS |
| g20 | 0x01B7B6 | 4 | Z U   I H R E R   S I C H E R H E  | F O R   Y O U R   O W N   S A F E  |
| g20 | 0x01B80C | 3 | ZU IHRER SICHERHEIT | FOR YOUR OWN SAFETY |
| g20 | 0x01C000 | 4 | ANRUF VON | CALL FROM |
| g20 | 0x01C160 | 2 | gesamt: | Total: |
| r22 | 0x01C290 | 3 | Wahl | Keys |
| single | 0x01C374 | 1 | <09> |  |
| single | 0x01C4E2 | 1 | Einheiten | units |
| single | 0x01C6AC | 1 | Gesprächsdauer: | Call Time: |
| r24 | 0x01CE48 | 3 | Taste: | Key: |
| r24 | 0x01CEA8 | 9 | BMW-Teilenummer: | BMW-Part number: |
| single | 0x01CF98 | 1 | Regler | Slider |
| r24 | 0x01D1BA | 2 | Farbset        1    2    3 | Farbset        1    2    3 |
| r24 | 0x01D202 | 4 | << zurück | << return |
| r24 | 0x01D27A | 2 | << zurück | << return |

The big lists are: the 24-byte item lists of the screens at 0x014000-0x0154FF (PIN CODE, FUNCTION/FUNKTIONEN, SET/EINSTELLUNGEN, KEY/TASTATUR, DIRECTORY/REGISTER, INFO, REMOTE CONTROL, TIMER PRESET/EINSCHALTZEITEN, CALL FROM/ANRUF VON, CODE, TOP-8, SERVICE MODE, TELEPHONE/TELEFON, Memo/Concert Hall and similar), the menu pages at 0x011500-0x012B00 (Programm, Suchlauf, Autostore, Einstellungen, Display, Videotext, Kontrast, Helligkeit, Farbe, Farbton, TV Norm), the OBC screens at 0x0180xx-0x018Fxx (VERBRAUCH, CONSUMPTION, Ankunft, ...), the audio/DSP texts at 0x019xxx-0x01Axxx (Tiefen/Bass, Hoehen/Treble, Fader, tape/CD/tuner status) and the safety notices at 0x01B7B6/0x01B80C ("ZU IHRER SICHERHEIT / TV NUR IM STAND", "THE MONITOR HAS SWITCHED OFF DUE TO HIGH TEMPERATURE"). The English column is not always a translation: strings that were left untranslated are identical in several columns.

## 3. Language-major tables

FACT: four tables store all strings of one language together (index `lang * n + item`), and one stores clock header pairs. The CSV lists them transposed (one row per item, `layout = langmajor`, `tag` = item index, `table` = name).

| Table | Base | n per language | Contents |
|---|---|---|---|
| Weekday names | 0x0137C6 | 8 | item 0 blank, 1 Monday ... 7 Sunday, in the language's own spelling (Montag...Sonntag, Monday..., Lundi..., Lunedì..., Lunes...Domingo). The date redraw 0x02C4B8 (FACT) draws `0x037C6 + 0x20 * lang + 4 * weekday` (page 4, so flash 0x137C6...) with 0x03DCC0 at page 7, column 0, row 0x17, and then the second 40-pointer half of the run at 0x013866 (`0x3866 + same index`, 40 blank strings carrying one 0x09 marker cell at a weekday-specific position) with 0x03DE12 at column 9, row 0x17. GUESS: the second table is a per-weekday highlight/marker overlay. `helpers.md` section 1.9 names only the second table (0x13866). |
| OBC titles | 0x0187A2 | 9 | LIMIT, DISTANZ/ANKUNFT, REICHWEITE, AUSSENTEMPERATUR, D-GESCHWINDIGKEIT, VERBRAUCH 2, VERBRAUCH 1, TIMER, ZWISCHENZEIT and the other languages (45 pointers, followed by OBC request frames, section 4) |
| Sound field labels | 0x019480 | 16 | KONZERTSAAL, JAZZCLUB, KATHEDRALE, SPEICHER 1-3, DEMO, einschalten/ausschalten, RAUMGROESSE, HALLPEGEL, 200 HZ, 5 KHZ (80 pointers); 31 more blank/marker pointers follow at 0x0195C0 |
| Monitor service titles | 0x01CDE4 | 5 | BORDMONITOR VERSION, VIDEOMODUL, BORDMONITOR TASTEN, BORDMONITOR HELLIGKEIT, DC in five languages (25 pointers; GUESS: servicing display of the board monitor) |
| Clock/date header | 0x017E4C | 2 (stride 12) | UHR/DATUM, TIME/DATE, HEURE/DATE, OROLOGIO/DATA, HORA/FECHA (12-byte records `title, date, 0`) |

## 4. OBC request frames stored as "strings"

FACT: several pointer groups (0x009CE2, 0x009CF6, 0x0184BA, 0x0184CE, 0x0184E2, 0x019DE0, 0x019DF4) point at 5-byte constants `05 80 41 xx yy` plus a NUL. They are I-Bus frames without SRC: LEN 05, DST 0x80, CMD 0x41, data0 xx, data1 yy (the module sends `ED 05 80 41 xx yy`, see `DISASSEMBLY.md` section 12). 28 distinct frame constants in the flash (page 6 = 0x16056-0x161xx, 0x18856-0x189DE, 0x1AA88-0x1AAB8). Pairs seen (xx yy): 01 01, 02 01, 03 01, 04 01, 05 01, 06 01, 07 01, 08 01, 09 01, 09 02, 09 03, 0A 01, 0D 02, 0E 03, 0F 01, 10 01, 1A 01, 1B 03. GUESS (usual BMW OBC table, not checked against traffic): xx = value requested (01 time, 02 date, 03 outside temperature, 04 consumption 1, 05 consumption 2, 06 range, 07 distance, 08 arrival, 09 limit, 0A average speed, 0E timer, 1A stopwatch) and yy = request mode (01 = get, 02/03 = other modes). They are used in the same order as the OBC title table (section 3).

Two more pointer groups are not text: 0x013956 and 0x0150A6 (pointers to RAM page 3, e.g. `46 06 03 00`, i.e. RAM 0xC646; GUESS: lists of variable pointers).

## 5. TV standards and countries


### TV standards and countries (0x0109B8-0x01152C, table 0x010228)

FACT: 224 six-byte records at flash 0x010228: `code, 0, name_ptr(off16, page 4)`. Names are 13-byte slots (12 characters padded with blanks + NUL) in reverse alphabetical order from 0x010AAA up to "Afghanistan" at 0x011520, preceded by the 17 TV standard names (0x0109CD-0x010A9D, same slots; 0x0109B8/0x0109BF/0x0109C6 hold "NTSC", "SECAM", "PAL" as 7-byte slots). The last 17 records of the table (indexes 207-223) are the standard names, not countries. Order below is the record order (alphabetical); `code` is the first byte of the record (hex), meaning unknown here (guess: TV standard / sound system class index, see `peripherals.md` section 5).

```
000:00 Afghanistan | 001:00 Albania | 002:00 Algeria | 003:00 Andorra | 004:32 Angola | 005:01 Antigua
006:00 Argentina | 007:2D Armenia | 008:3A Australia | 009:06 Austria | 010:00 Azerbaijan | 011:3A Azores
012:43 Bahamas | 013:43 Bahrain | 014:00 Bangladesh | 015:00 Barbados | 016:43 Belgien | 017:00 Belgium
018:00 Belize | 019:43 Belorussia | 020:3A Benin | 021:37 Bermuda | 022:43 Bolivia | 023:43 Botswana
024:01 Brazil | 025:14 Brunei | 026:00 Bulgaria | 027:3A Burkina Faso | 028:37 Burma | 029:43 Burundi
030:37 Cambodia | 031:43 Cameroon | 032:37 Canada | 033:43 Canary Isl. | 034:00 Cape Verde
035:37 Cayman Isl. | 036:00 Cen. African | 037:37 Chad | 038:37 Chile | 039:43 China | 040:09 Colombia
041:43 Congo | 042:37 Costa Rica | 043:43 Croatia | 044:00 Cuba | 045:43 Cyprus | 046:00 Ceska Rep.
047:0E Denmark | 048:00 Deutschland | 049:00 Djibouti | 050:37 Dominica | 051:00 Dom. Rep. | 052:43 Ecuador
053:43 El Salvador | 054:43 England | 055:01 Equ. Guinea | 056:37 Espana | 057:00 Estonia | 058:3A Ethiopia
059:00 Europe NTSC | 060:44 Falkland | 061:00 Faroe Isl. | 062:00 Fiji | 063:00 Finland | 064:00 France
065:32 Frankreich | 066:32 Gabon | 067:37 Gambia | 068:01 Georgia | 069:3A Germany | 070:00 Ghana
071:00 Gibraltar | 072:00 Great Brit. | 073:01 Greece | 074:30 Greenland | 075:43 Grenada | 076:43 Guadeloupe
077:37 Guatemala | 078:43 Guayana | 079:37 Guinea | 080:37 Haiti | 081:43 Hawaii | 082:43 Herzegovina
083:00 Holland | 084:00 Honduras | 085:43 Hong Kong | 086:01 Hungary | 087:3A Iceland | 088:00 Idonesia
089:00 India | 090:00 Iran | 091:30 Iraq | 092:30 Ireland | 093:01 Israel | 094:00 Italia | 095:0B Italien
096:0B Ivory Coast | 097:37 Jamaica | 098:43 Japan | 099:45 Jordan | 100:00 Kazakhstan | 101:3A Kenya
102:00 Korea,North | 103:0E Korea,South | 104:43 Kroatien | 105:00 Kuwait | 106:00 Laos | 107:43 Lativa
108:3A Lebanon | 109:30 Leeward Isl. | 110:00 Lesotho | 111:01 Liberia | 112:00 Libya | 113:30 Lituava
114:3A Luxemb. PAL | 115:00 Lux. SECAM | 116:32 Macau | 117:00 Madeira | 118:00 Malawi | 119:00 Malaysia
120:00 Maldive Isl. | 121:00 Mali | 122:37 Malta | 123:00 Mauritania | 124:30 Mauritius | 125:30 Mexiko
126:43 Mikronesia | 127:43 Monaco PAL | 128:00 Monaco SECAM | 129:32 Mongolia | 130:3A Montserrat
131:43 Morocco | 132:08 Mozambique | 133:00 NTSC Europa | 134:44 Namibia | 135:01 Nederland | 136:00 Nepal
137:00 N. Antilles | 138:43 Netherlands | 139:00 Nicaragua | 140:43 Niger | 141:37 Nigeria | 142:00 Norway
143:00 Österreich | 144:00 Oman | 145:00 PAL Europa | 146:00 Pakistan | 147:00 Panama | 148:43 Papua N.Gui.
149:00 Paraguay | 150:2D Peru | 151:43 Philippines | 152:43 Poland | 153:3A Portugal | 154:00 PuertoRico
155:43 Quatar | 156:00 Reunion | 157:37 Romania | 158:0E Russia | 159:3A Rwanda | 160:37 SECAM Ost
161:3A SECAM West | 162:30 Saudi Arabia | 163:30 Schweiz | 164:00 Senegal | 165:37 Seychelles
166:00 Sierra Leone | 167:00 Singapore | 168:00 Sloven. Rep. | 169:3A Somalia | 170:00 South Afrika
171:01 Spain | 172:00 Spanien | 173:00 SriLanka | 174:00 St.Lucia | 175:43 St.Vincent | 176:43 Sudan
177:00 Suisse | 178:00 Surinam | 179:43 Svizzera | 180:00 Swaziland | 181:00 Sweden | 182:00 Switzerland
183:00 Syria | 184:00 Tahiti | 185:37 Taiwan | 186:43 Tanzania | 187:00 Thailand | 188:00 Togo | 189:37 Tonga
190:00 Trnidad | 191:43 Tunisia | 192:00 Turkey | 193:00 USA | 194:43 Uganda | 195:00 Ukraine | 196:3A Ungarn
197:3A U.A.Emirates | 198:00 UpperVolta | 199:37 Uruguay | 200:2D Venezuela | 201:43 Vietnam
202:43 Virgin Isl. | 203:43 Yemen | 204:00 Re.Dem.Congo | 205:37 Zambia | 206:00 Zimbabwe | 207:00 PALBG 1
208:00 PALI 2 | 209:01 PALAUS 3 | 210:06 PALMAR 4 | 211:08 PALCHI 5 | 212:09 PALDK 6 | 213:0E PALITA 7
214:0B SECAMBG 8 | 215:30 SECAMFRA 9 | 216:32 SECFRA-U 10 | 217:37 SECAMEAST 11 | 218:3A NTSC-MAME 12
219:43 NTSC-MEUR 13 | 220:44 NTSC-MJAP 14 | 221:45 PAL-M 15 | 222:14 PAL-N 16 | 223:2D NTSC-N 17
```


## 6. Text in the OSD display lists


### Text drawn by the OSD display lists (0x004000-0x009C39)

FACT: all 37 blocks parsed with the RLE of `osd_format.md` section 2.3. Plane 0 (character) spans that are not 0xFF/0x20 are listed as `row,col: text` (row 0-24, col 0-39). Characters here use the same code set as above, but many spans are not text: they are frame/graphic glyphs (see below).

| Block | Readable text spans (row,col: text) | Notes |
|---|---|---|
| 0x004000 | 10,12: `RGB-Test`; 11,12: `RGB-Test`; 12,13: `LOEWE`; 13,13: `LOEWE.` | FACT: RGB test page, "RGB-Test" on rows 10-11, "LOEWE" / "LOEWE." on rows 12-13, colour bars in plane 2 |
| 0x0065AE | 7,12: `"$ "$ "$`; 8,11: `@1D@2D@3D`; 10,12: `"$ "$ "$`; 11,11: `@4D@5D@6D`; 13,12: `"$ "$ "$`; 14,11: `@7D@8D@9D`; 16,12: `"$ "$ "$ "$`; 17,11: `@CD@0D@#D@>D` | (guess) numeric keypad drawn with box glyphs: 1-9, C 0 # >; matches the PIN CODE screen |
| 0x006986 | 7,22: `"$ "$ "$`; 8,21: `@1D@2D@3D`; 10,22: `"$ "$ "$`; 11,21: `@4D@5D@6D`; 13,22: `"$ "$ "$`; 14,21: `@7D@8D@9D`; 16,16: `"$ "$ "$ "$ "$`; 17,15: `@<DC>D@CD@*D@0D@#D` | (guess) same keypad shifted right |
| 0x006DCA | 4,0: `YYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY`; 23,0: `--.--.18`; 23,20: `BB`; 23,26: `--:--`; 24,0: `--.--.18`; 24,20: `BB`; 24,26: `--:--` | FACT: placeholders "--.--.18" and "--:--" (date/time when no clock frame received); "BB" at col 20 = two glyph cells |
| 0x0076C2 | 2,4: `INFO`; 3,0: `<A3><A3><A3> INFO <A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3><A3>`; 23,0: `12.11.95 Donnerstag <06>`; 23,23: `12:12 AM`; 24,0: `12.11.95 Donnerstag <06>`; 24,23: `12:12 AM` | FACT: "INFO" title and a sample clock/date line "12.11.95 Donnerstag 12:12 AM" (placeholder, overwritten at run time; 0x06 after it = marker glyph) |
| 0x007F19 | 23,0: `12.11.95 Donnerstag <06>`; 23,23: `12:12 AM`; 24,0: `12.11.95 Donnerstag <06>`; 24,23: `12:12 AM` | FACT: same sample date line |
| 0x008106 | 23,0: `12.11.95 Donnerstag <06>`; 23,23: `12:12 AM`; 24,0: `12.11.95 Donnerstag <06>`; 24,23: `12:12 AM` | FACT: same sample date line |
| 0x0086AF | 4,0: `YYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY`; 23,0: `--.--.18`; 23,20: `BB`; 23,26: `--:--`; 24,0: `--.--.18`; 24,20: `BB`; 24,26: `--:--` | FACT: same placeholders |
| 0x0089AF | 6,2: `&( &( &( &( &( &( &(`; 7,2: `&( &( &( &( &( &( &(`; 8,2: `&( &( &( &( &( &( &(`; 9,2: `&( &( &( &( &( &( &(`; 9,25: `&( &(`; 10,2: `&( &( &( &( &( &( &(`; 10,25: `&( &(`; 11,2: `&(<D1>&(<D1>&(<D1>&(<D1>&(<D1>&(<D1>&(`; 11,25: `&( &(`; 12,2: `&( &( &( &( &( &( &(`; 12,25: `&( &(`; 13,2: `&( &( &( &( &( &( &(`; 13,25: `&( &(`; 14,2: `&( &( &( &( &( &( &(` | FACT: strings "80 NP nP 1k 2k 5k 12k" and "Ra Ha" between rows of `&(` glyph pairs (guess: a level or response grid of the DSP/tone page) |
| 0x008DDC | 6,9: `@ D`; 6,14: `GB`; 6,18: `F`; 6,21: `I`; 6,24: `E`; 6,27: `US D`; 8,9: `@ km`; 8,18: `miles`; 10,9: `@ l/100km`; 10,20: `MPG`; 10,25: `km/l D`; 12,9: `@ 0C`; 12,18: `0F` | FACT: "GB F I E US", "km", "miles", "l/100km", "MPG", "km/l", "0C", "0F" (guess: OBC unit selection page; the "0C"/"0F" are degree-glyph + C/F) |
| 0x0093BB | 6,2: `&( &( &( &( &(@`; 7,2: `&( &( &( &( &(@`; 8,2: `&( &( &( &( &(@`; 9,2: `&( &( &( &( &(@`; 10,2: `&( &( &( &( &(@`; 11,2: `&(<D1>&(<D1>&(<D1>&(<D1>&(@`; 12,2: `&( &( &( &( &(@`; 13,2: `&( &( &( &( &(@`; 14,2: `&( &( &( &( &(@`; 15,2: `&( &( &( &( &(@`; 16,2: `&( &( &( &( &(@`; 17,2: `80 NP nP 1k 2k@`; 18,2: `80 NP nP 1k 2k@` | FACT: same strings, narrower grid |

Glyph codes seen as plane-0 content that are **not** text (FACT for the code values, GUESS for the reading): 0x22 0x24 0x40 0x44 0x60 0x62 0x64 are the top/left/right/bottom edge and corner pieces of the boxes around menus (a box is `"` x N then `$`, then `@` ... `D` rows, then `` ` `` `b`... `d`); 0xAC rule line; 0xA3 row-19 separator; 0x7F, 0xD0-0xD2 markers (cursor and selection, see `osd_format.md` section 5.1); 0x08/0x09 blank. The blocks 0x00430A, 0x004884, 0x005348, 0x0056E2 and 0x0064B8 contain no readable text (cell updates and glyph/bitmap data).


## 7. Remaining strings (not in the CSV)

FACT: NUL-terminated strings at 0x010000-0x01DA00 that no five-language record points at. Many are language-independent labels in short pointer lists (3-4 pointers: `NO STAT./CHANNEL 1/CHANNEL 2` at 0x1AB80-0x1AB76, `FMA FM1 FM2 MW SW LW AMA AM` at 0x1AB8E.., `PTY RDS TP` at 0x01B0D2..), the fixed trap messages and test texts. `<09>`-style codes are as in section 1.


| Address | Text (decoded) |
|---|---|
| 0x011858 | `Mute` |
| 0x012122 | `21-30` |
| 0x01239F | `Scan` |
| 0x013E59 | `TRAP: undefined Trap-Number` |
| 0x013E75 | `Protection Fault ` |
| 0x013E87 | `Illegal  Instruction Acc ` |
| 0x013EA1 | `TRAP: STACK UNDERFLOW` |
| 0x013EB7 | `TRAP: NMI` |
| 0x013EC1 | `Illegal Opcode` |
| 0x013ED0 | `Illegal  Word Acc ` |
| 0x013EE3 | `Illegal Bus Acc.` |
| 0x013EF4 | `HW-TRAP ` |
| 0x013EFD | `TRAP: STACK OVERFLOW` |
| 0x0189F6 | ` km/h` |
| 0x019210 | ` MPH` |
| 0x019790 | `RT pT` |
| 0x019796 | `NP nP` |
| 0x01988C | ` "$&(*(&$" 2468:8642 ` |
| 0x01A53E | `T R A F F I C` |
| 0x01A54C | `TP-VOLUME` |
| 0x01A556 | `DSP` |
| 0x01A55A | `GAL` |
| 0x01A55E | `SERIAL NUMBER` |
| 0x01A56C | `SERVICE >>>                  ` |
| 0x01AB6C | `CHANNEL 2` |
| 0x01AB76 | `CHANNEL 1` |
| 0x01AB80 | `NO STAT. ` |
| 0x01AB9A | `MW ` |
| 0x01AB9E | `FM2` |
| 0x01ABA2 | `FM1` |
| 0x01ABA6 | `FMA` |
| 0x01ABB2 | `RDS` |
| 0x01ABCB | `AREA` |
| 0x01ABD3 | `SEEK LEVEL` |
| 0x01ABE7 | `SW-VERSION` |
| 0x01B050 | `N O   D I S C           ` |
| 0x01B069 | `C D       T r a c k     ` |
| 0x01B0A0 | `rt-C` |
| 0x01B0A5 | `rt-B` |
| 0x01B0D2 | `RDS           ` |
| 0x01B0E1 | `PTY           ` |
| 0x01B0F0 | `TP            ` |
| 0x01CA04 | ``bd` |
| 0x01CCBE | ` min` |
| 0x01D60A | `          BEI:                ` |
| 0x01D629 | `       FEHLER:                ` |
| 0x01D648 | `TESTDURCHLAUF:                ` |
| 0x01D667 | `        EEPROM TEST           ` |
| 0x01D686 | `          M3LTEST           ` |

Notes on the list above:
- 0x013E59-0x013EFD are printed by the C start-up trap handlers (the text is in English only): "TRAP: undefined Trap-Number", "Protection Fault", "Illegal Instruction Acc", "TRAP: STACK UNDERFLOW", "TRAP: NMI", "Illegal Opcode", "Illegal Word Acc", "Illegal Bus Acc.", "HW-TRAP", "TRAP: STACK OVERFLOW" (`DISASSEMBLY.md` section 8).
- 0x01D60A-0x01D686 are the German texts of a self-test screen: "BEI:", "FEHLER:", "TESTDURCHLAUF:", "EEPROM TEST", "M3LTEST" (M3L = the OSD bus mode, `sda5273_datasheet.md`); they are German only (service/test, not in the five-language tables). The adjacent "Farbset  1 2 3" and "Tag/Nacht  JA NEIN" are the five-language pair at 0x01D1BA (in the CSV).
- 0x01A53E-0x01A56C ("T R A F F I C", "TP-VOLUME", "DSP", "GAL", "SERIAL NUMBER", "SERVICE >>>") are the radio service-mode labels used by 0x038EB8 (section 8.3).
- 0x01AB6C-0x01ABE7 ("CHANNEL 1/2", "NO STAT.", "AREA", "SEEK LEVEL", "SW-VERSION", AM/FM band names) and 0x01B0A0-0x01B0F0 ("rt-B", "rt-C", "RDS", "PTY", "TP") are radio status strings also used by 0x038EB8 and 0x03A374 (`rt-B`/`rt-C` = tape noise reduction names, GUESS).
- 0x01B050 and 0x01B069 ("N O   D I S C", "C D       T r a c k") are CD status lines (section 8.3).
- Letter-spaced strings ("T A P E   1", "P A G E") exist ready-made in flash for the radio and teletext screens; the radio frames are letter-spaced at run time by 0x02C282 (section 8.2).


## 8. Event records and the radio / telephone text handlers

Frame bytes: 0 = SRC, 1 = LEN, 2 = DST, 3 = CMD, 4 = data0, 5 = data1, 6 and up = text (`rx_peek(i)`). FACT = read from `full.asm` / `dump-1.bin`; GUESS = inference or the usual BMW I-Bus meaning. Resolved by a separate pass over 0x038EB8, 0x03A374, 0x03D3A4 and the helpers they call; the case tables are `gapscan_functions.md` section 2.

### 8.1 Event tables (6-byte records `key1, key2, handler(off16, seg16)`, walker 0x02D07C, `peripherals.md` section 6.4)

| Table | Records (FACT) | Reached from |
|---|---|---|
| 0x01C076 (the +0x22 table of event page record 0x1C050) | `C8 21 -> 0x03CFC2`, `C8 23 -> 0x03D0A0`, `C8 2C -> 0x03C98C`, `C8 A5 -> 0x03D3A4`, `C8 A6 -> 0x03D7A0`, `50 3B -> 0x03D8F8`, `00 00 -> 0x02CBF0` (end) | page list at 0x13922 |
| 0x019C98 (+0x22 table of event page record 0x1A12A) | `68 21 -> 0x039942`, `68 23 -> 0x038EB8`, `68 24 -> 0x039850`, `68 36`, `68 37`, `68 46`, `68 02`, `68 A5 -> 0x03A374`, `F0 47` | page list at 0x13992 |
| 0x01C640 (text frames CMD 0x23/0x24, key2 = frame byte 4) | `C8 02 -> 0x03C72C`, `C8 52/53 -> 0x03C6A4`, `C8 61 -> 0x03C70E`, `C8 63 -> 0x03C678`, `C8 80 -> 0x03C6B6`, `C8 81/82 -> 0x03C68A`, `C8 91 -> 0x03C7DC`, `C8 93 -> 0x03C8C4`, `C8 94 -> 0x03C928`, `C8 96 -> 0x03CE72`, `C8 97 -> 0x03CF46`, `C8 C0 -> 0x03C704`, `C8 40/42/43 -> 0x03D7B6`, end | same page record |

key1 = frame SRC (0xFF = any), key2 = CMD (or byte 4 for text frames). Records for CMD 0x23/0x24 also reach the +0x22 tables (call at 0x02CFA6). SRC 0x68 = radio, 0xC8 = telephone (GUESS, usual BMW addresses; the texts "TELEPHONE", "DIRECTORY", "TAPE", "CD" support it). The module's own reply templates are set by start-up records: RAM 0x8612 = `05 68 22 00 00 00` (flash 0x376E0) and RAM 0x8670 = `04 C8 22 FF FF 00` (flash 0x37800).

### 8.2 Shared helpers (FACT)

| Helper | What it does |
|---|---|
| 0x038588(dst, n) | Copies frame bytes 6..min(LEN, 0x1D) to dst, at most n. Drops control codes 0x01, 0x02, 0x04, 0x05, 0x06; **0x03** sets 0x8636 = 2 x (characters copied so far) (a cursor into the letter-spaced buffer); **0x07** stops copying, **0x08** resumes. Everything else is copied unchanged. |
| 0x02C282(dst, src) | Letter-spacing: writes `c, ' '` per character, max 15 chars, drops the trailing space ("TAPE" becomes "T A P E"). Result in RAM 0xD00B. This is why the tape/CD strings in the flash tables are letter-spaced. |
| 0x02C264(dst, src) | Overlay: copies while both bytes are non-zero (overwrites in place, never changes the length; buffers are pre-filled with spaces). |
| 0x038432 | Clears 0xCFE3 (27 spaces, 0x1A5A8), 0xCFC2 and 0xCF94 (29 spaces, 0x1A58A); called when `data0 & 0xE0` differs from RAM 0x8633. |
| 0x038530 | Writes the 4-character indicator (status column 0x1A) into 0xCFDB, selected by 0x8648 (= data1 & 0x0C, set by CMD 0x21): 4 gives "  TP", 8 gives `"  <DF> "`, 0 gives "   T" if 0x864F else "  ST" if 0x8641 else "    ", 0x0C gives "    ". |
| 0x03816A | Draws the radio display (below). |

OSD layout drawn by 0x03816A (03D95E with page 0x8637, then 03DB78 flag 0 = text on rows y and y+1):

| Buffer (RAM) | Layout A (`0xFD0C.6` = 0) | Layout B (`0xFD0C.6` = 1) |
|---|---|---|
| 0xCFC2 status line | (col 1, row 3) | (1, 3) |
| 0xCFE3 main line | (2, 6), 25 chars | (5, 5), 21 chars |
| 0xCFAB | (6, 5), 22 chars | (6, 7) |
| 0xCF94 | (6, 8) | (6, 8), 22 chars |
| Marker cells | 0xCFDD = 0xDF: "T", "P" at (0x1C, 3) with attribute 0xA1 (else 0xA0); 0xCFCD = 'r': attribute 0x22 at (0x0C, 3/4) | scans 0xCFDA-0xCFE0 for 'r': attribute 0x22 on 2 cells at that column |

Layout B is selected by data0 = 0x62, every `68 A5` frame and CMD 0x21 with data0 0x60/0x61. GUESS: plane-1 values 0x0C/0x08/0x1C/0x18 = top/bottom half of double-height text, 0xA0/0xA1 = flash attribute.

### 8.3 0x038EB8: SRC 0x68, CMD 0x23 (and CMD 0x24 through 0x039850)

R15 = CMD, R14 = data0, [R0+2] = data1. data1 bit 0x20 clears the main line first. For CMD 0x23 the text overlays from cell 0; for CMD 0x24 from the cell in 0x8636 (the 0x03 code position; GUESS: partial update). Dispatch on data0 (FACT, 038F1A-03900A):

| data0 | Path | Main line 0xCFE3 | Status line 0xCFC2 | Next screen id (0x8647) | Meaning |
|---|---|---|---|---|---|
| exactly 0x62 | 038F22 | frame text, 12 chars (0x863C = 0x0B), letter-spaced, layout B | - | - | GUESS: title / large text |
| 0x40-0x5F | 03900E | text (0x863C + 1 chars), letter-spaced | table 0x2372[data0 & 7] at 0xCFCF | 0x11 | tuner (GUESS: station/frequency) |
| 0x80-0x9F | 039128 | table 0x2030 | table 0x249C at 0xCFC3 | 0x0E | tape (FACT from strings) |
| 0xC0-0xDF | 039248 | table 0x1E08 | table 0x21E6 | 0x04 | CD changer (FACT from strings) |
| 0xA0-0xBF | 0397C2 | "T R A F F I C" (0x1A53E) | table 0x1FCE[data0 & 7] | - | traffic |
| 0x00-0x1F | 0393C0 | service values | "SERVICE >>>" (0x1A56C) | - | radio service mode |
| 0x20, 0x60 (not 0x62), 0xE0 | 039844 | nothing drawn | | | ignored |

**Tuner (0x40).** bit 3 sets 0x864F (indicator "   T"), bit 4 sets 0x8641 (indicator "  ST"); data0 & 7 selects table 0x2372: 0 "    ", 1 " m  ", 2 "SCAN", 3 " II ", 4 " I  ", 5-7 blank. If 0x863C == 8 "   " is written at index 9; if 0x863C == 0x0B and neither tolower(text[10]) == 'z' nor tolower(text[7]) == 'r', "   " is written at index 8. 0x863C is 8 or 0x0B, set by CMD 0x21 from data1 >> 5. GUESS: the 'z' test protects "MHz"/"kHz", ST = stereo, T = TP, m = manual/mono, I/II = memory banks.

**Tape (0x80).** Side: `data0 & 0x18` in {0, 8} = side 0, in {0x10, 0x18} = side 1. RAM 0x8629 selects the naming: 1 gives "TAPE 1/TAPE 2" (table index 0/1), 0 gives "TAPE A/TAPE B" (index 5/6); it is set when `data0 & 7 == 2` to 0 if bit 3 else 1. Case table 0x0391B6 on `data0 & 0xF`:

| data0 & 0xF | Main text (table 0x2030 index) | Symbol (table 0x249C index) |
|---|---|---|
| 0 | 4 "T A P E   E R R O R" | 0 blank |
| 1 | 2 "N O   T A P E" | 0 |
| 2 | side name | 0 |
| 3 | side | 2 " >> " |
| 4 | side | 4 "<<R " |
| 5 | side | 5 "SCAN" |
| 6 | side | 1 " >  " |
| 7 | side | 3 " <R " |
| 8 | 3 "T A P E   C L E A N" | 0 |
| 9 | side | 6 "<<>> " |
| 0xA-0xF | side | 0 (no case) |

GUESS: "R" = reverse, "<<>>" = music search, "SCAN" = intro scan. 0x8641 (ST) is cleared on entry.

**CD (0xC0).** Case table 0x039278 on `data0 & 0xF`:

| data0 & 0xF | Main (table 0x1E08) | Symbol (table 0x21E6) |
|---|---|---|
| 0 | 4 "CD ERROR" | - |
| 1 | 2 "NO MAGAZINE" | - |
| 2 | 1 "NO DISC" | - |
| 3 | 3 "CD CHECK" | - |
| 4 | 0 "C D       T r a c k" | blank |
| 5 | 0 | 1 " >>" |
| 6 | 0 | 2 "<<R" |
| 7 | 0 | 3 "SCAN" |
| 8 | 0 | 4 "RND" |
| 9 | 6 "H I G H   T E M P" | - |
| 0xA | 0 | 6 "<<>>" |
| 0xB | 5 "NO DISCS" | - |

When the main index is 0 (039326) up to 8 text characters go to 0xCE02; the first digit run (CD number) is letter-spaced into cell 6 (0xCFE9), the second (track) into cell 22 (0xCFF9).

**Traffic (0xA0).** Table 0x1FCE: 0 "NO STAT.", 1 "CHANNEL 1", 2 "CHANNEL 2", 3 blank; indexes 4-7 point at garbage (no range check).

**Service mode (0x00).** Case table 0x03945C on `(data0 & 0xF) - 2` (< 9). For CMD 0x23 it first spaces 0xCFE3 (26), 0xCFC2 (29), 0xCFAB (22), 0xCF94 (22); up to 21 text characters go to 0xCE02; V = text[0] is stored raw in 0xCFE3 cell 0.

| data0 & 0xF | Label at 0xCFCF | Value |
|---|---|---|
| 2 | "SERIAL NUMBER" | V, then text[1..] letter-spaced at 0xCFE5 |
| 3 | "SW-VERSION" | same |
| 4 | "GAL" | V only |
| 5 | - | text[9..16] to 0xCFCE, text[1..8] to 0xCFD7, text[17..20] to 0xCF94 (if text[1] is non-zero); then 'F', V >> 4 and 'Q', V & 0xF as 2-digit decimals (GUESS: field strength and quality) |
| 6 | "DSP" | V |
| 7 | "SEEK LEVEL" | V |
| 8 | "TP-VOLUME" | V plus rx_peek(7) at 0xCFE5 |
| 9 | "AF" | V, then text[1..] letter-spaced at 0xCFE5 |
| 0xA | "AREA" | same |

**Tail (0397FC).** Draws with 0x03816A; unless 0x851F equals 0x8647, 0x8647 + 1, 0x24, 0x25, 2 or [R0], it calls 0x038CFA([R0]). GUESS: the pairs 0x11/0x12, 0x0E/0x0F, 0x04/0x05 are the tuner, tape and CD screens.

### 8.4 0x03A374: SRC 0x68, CMD 0xA5 (field text)

FACT: data0 must be 0x60, 0x61 or 0x62 (else exit, no reply). byte6 & 0x1F = field number, byte6 bit 0x20 = pad the field with spaces, bit 0x40 = suppress the reply. 0x864E counts frames; `0xFD0C.6` is set (layout B). Text = frame bytes 7..LEN. Field start columns come from the table at 0x1A1C8 (`00 00 06 0C 12 18 ...`). Case table 0x03A3F6 on `byte6 & 0x1F` (< 0xB):

| Field | Max chars | Target RAM | OSD |
|---|---|---|---|
| 0 | - | only if LEN == 6: data0 0x60 gives `0x02BBD4(0x24)`, 0x61 gives `0x02BBD4(0x25)`, 0x62 nothing; skipped while 0x851F is 0x1E-0x20; if `0xFD0C.7` and 0x851F == 0x26 then 0x863D = 0x24 | screen switch |
| 1, 2, 3, 4 | 5 (+ pad to 6) | 0xCFC2 + 0 / 6 / 0x0C / 0x12 | status line columns 1, 7, 13, 19 |
| 5 | 5 | 0xCFDA; text starting "D" then "o"/"O" becomes `r t - <byte13> ' '` | status column 0x19 |
| 6 | 20 | 0xCFAB | layout B (6, 7) |
| 7 | 20 | 0xCF94 | (6, 8) |
| 8 | - | nothing | redraw only |
| 9 | 22 | 0xCE1E (0xCE34 = 0) | page 0x25, (1, 0x0B), flag 0; no reply |
| 10 | 8 | 0xCF8B (0xCF93 = 0) | page 0x25, (0x17, 0x0B); no reply |
| 11 and up | - | nothing | redraw only |

Reply (03A804), unless bit 0x40: `3B 05 68 22 00 nn` with nn = 0x864E - 1 (frames since the last reply), counter reset, then 0x03816A. GUESS: CMD 0x22 = "text displayed" acknowledgement; field 5 "Dolby B"/"Dolby C" becomes "rt-B"/"rt-C" (CMD 0x21 writes the same strings from table 0x24CE).

### 8.5 0x03D3A4: SRC 0xC8, CMD 0xA5

FACT: data0 0xF0 selects screen 0x21, 0xF1 screen 0x22, 0xF2 screen 0x23, anything else exits. 0x86A2 counts frames. byte6 & 0x1F = field (< 7), byte5 & 0x3F = start column (1-based, stored minus 1), data0 & 1 picks the title buffer, bits 0x20/0x40 as above. Case table 0x03D43E (field 0 = 0x03D45C, fields 1-6 = 0x03D544):

| Field | Target RAM | OSD |
|---|---|---|
| 0 (title) | if bit 0x20: blank 29 spaces from 0x1C9CE; text goes to 0xD1F6 + 0x1E x (data0 & 1) + col (< 0x1D chars, byte +0x1D = 0) | page R14, (1, 2), flag 0, then `0x02C328(R14, 0, 2, 0x1E)` and `0x02BBD4(R14)` |
| 1-6 (list items, only when R14 = 0x22, data0 0xF1) | bit 0x20: all 6 items blanked from 0x1CC6A (31 spaces). Item k = field - 1 goes to 0xD4A2 + 0x21 k + col (max 0x20 chars) | x = flash[0x1C0A1 + 6k], y = flash[0x1C0A4 + 6k] = (0,7), (0,9), (0,0x0B), (0,0x0D), (0,0x0F), (0,0x11); `0x02C328` width 0x20 |

Tail: without bit 0x40 it calls 0x02C1EC if R14 == 0x868F == 0x851F, then 0x02C124(R14), sets 0x86A4 = 1, sends `3B 05 C8 22 FF nn` (nn = 0x86A2 - 1) and calls 0x03AE44. 0xD4A2 = 0xD358 + 0x14A, the second 10-item text page (`peripherals.md` section 6.5). GUESS: 0xC8 = telephone, screen 0x22 = directory list, 0x21 and 0x23 other phone screens.

### 8.6 Text translation tables

| Where | Rule (FACT) |
|---|---|
| 0x03C41C (one caller, 0x03C4C4: the 38-byte buffer 0xD192, drawn at page 0x15, (1, 4)). Not used by the three handlers. | 0xA0 to 0xDF, 0xA1 to 0xC4, 0xA2 to 0xD6, 0xA3 to 0xDC, 0xA4 to 0xE4, 0xA5 to 0xF6, 0xA6 to 0xFC (case bodies 0x03C44A-0x03C4B4, no flash table). GUESS: incoming codes for ß Ä Ö Ü ä ö ü, translated to the Latin-1 values (ß=0xDF, Ä=0xC4, Ö=0xD6, Ü=0xDC, ä=0xE4, ö=0xF6, ü=0xFC). |
| 0x02C328 (called by 0x03D3A4 for title/items and by 0x03C4C4) | Reads each cell back with 0x03DADE. '$' (0x24): attribute 0x0D (row y) / 0x09 (row y+1). c <= 0x20 or 0x7F..0x9F: treated as 0xA0. c < 0x7F or c in {0xD0, 0xD1, 0xC7, 0xD2}: left unchanged (markers). Otherwise (0xA0-0xFF): the cell is rewritten with RAM[0xC9AA + 2c] (via 0x03D9DA), and if RAM[0xC9AB + 2c] is non-zero it gets attribute 0x0D/0x09. |
| 0x038588, 0x02D166, 0x02D0D0 | control codes only (0x01-0x08 as above, 0x03 start, 0x04 end for CMD 0x23); no remapping |
| 0x03DB78, 0x01FF30, 0x01FF52, 0x02C264 | no compares on character values |

OPEN: the 0x02C328 table (RAM 0xCAEA-0xCBA9, two bytes per code 0xA0-0xFF) is not filled by any start-up record (0x36006, 0x37000) or by code I found, so there is no "incoming byte to chip code" list for text frames. Consequence: the mapping of incoming radio/phone text codes 0xA0-0xFF to chip glyphs is runtime-built; the label-table decode in section 2 is for the flash strings only. No 0xAC fill compare exists anywhere in the listing; 0x7F is only a marker compare.


## 9. Open points and where the text is not decoded

1. OPEN: the 0x02C328 table for incoming codes 0xA0-0xFF (section 8.6). A bench capture of a radio or phone text frame with accented characters, displayed on the real module, would give the mapping.
2. OPEN: which screen uses which label list (the lists are found and decoded; the screen record that points at each list is known only for the lists reached through `peripherals.md` section 6.2). The `flash_addr` and `ptr_addr` columns allow the reverse lookup: search the dump for the 4-byte pointer `off16, page16` of `ptr_addr`.
3. GUESS: the codes 0x10/0x11 are both "à" in Italian ("Luminosità" 0x10, "Velocità" 0x11) while 0x11 is "á" in "Sábado"; either two glyphs share a meaning or "Velocità" is a typo in the firmware. 0x0A as "ú" rests on one word ("Búsqueda").
4. FACT: the label strings use no graphic characters other than 0xAC (rule), 0x08/0x09 and the letters above; the box glyphs (0x22, 0x24, 0x40, 0x44, 0x60, 0x62, 0x64, 0xA3) occur only in the display lists, not in the label tables.
