// ILI9225 (TFT_22_ILI9225), SSD1680 e-paper (GxEPD2, paged) and a two-board CC1101 link.
import { type Add, type Connect, check, circuit, finish, measure } from './testkit';

type Build = (add: Add, wire: Connect) => void;
const run = (build: Build, code: string, seconds: number) =>
  measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);
const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().split('\n').slice(0, -1).pop()?.trim() ?? '';

{
  const r = await run((add, wire) => {
    add('t', 'ili9225-tft');
    wire('t:VCC', 'uno:5V');
    wire('t:GND', 'uno:GND.1');
    wire('t:RST', 'uno:8');
    wire('t:RS', 'uno:9');
    wire('t:CS', 'uno:10');
    wire('t:SDI', 'uno:11');
    wire('t:CLK', 'uno:13');
    wire('t:LED', 'uno:7');
  }, `#include <TFT_22_ILI9225.h>
TFT_22_ILI9225 tft(8, 9, 10, 7, 200);
void setup(){ tft.begin(); tft.clear(); tft.fillRectangle(10, 20, 29, 39, COLOR_RED); tft.drawPixel(100, 150, COLOR_BLUE); }
void loop(){}`, 1.5);
  const fb: number[] = Array.from(r.view('t')?.fb ?? []);
  check('ILI9225: 20×20 red block (RGB565 0xF800)', fb.filter((c) => c === 0xf800).length, 400);
  check('ILI9225: block at (10, 20)', fb[20 * 176 + 10], 0xf800);
  check('ILI9225: blue pixel at (100, 150)', fb[150 * 176 + 100], 0x001f);
  check('ILI9225 display on', r.view('t')?.on ? 1 : 0, 1);
}

{
  const r = await run((add, wire) => {
    add('e', 'epaper-2.9');
    wire('e:VCC', 'uno:5V');
    wire('e:GND', 'uno:GND.1');
    wire('e:CS', 'uno:10');
    wire('e:DC', 'uno:9');
    wire('e:RST', 'uno:8');
    wire('e:BUSY', 'uno:7');
    wire('e:DIN', 'uno:11');
    wire('e:CLK', 'uno:13');
  }, `#include <GxEPD2_BW.h>
GxEPD2_BW<GxEPD2_290_T94, GxEPD2_290_T94::HEIGHT / 8> display(GxEPD2_290_T94(10, 9, 8, 7));
void setup(){ display.init(); display.setFullWindow(); display.firstPage();
  do { display.fillScreen(GxEPD_WHITE); display.fillRect(0, 0, 16, 16, GxEPD_BLACK); display.fillRect(100, 200, 8, 8, GxEPD_BLACK); } while (display.nextPage());
  display.hibernate(); }
void loop(){}`, 3);
  const shown: number[] = Array.from(r.view('e')?.shown ?? []);
  const black = shown.reduce((n, b) => n + (8 - (b.toString(2).split('1').length - 1)), 0);
  check('E-paper: two black squares = 320 pixels after refresh', black, 320);
  check('E-paper: top-left square (row 0, bytes 0–1 black)', `${shown[0]} ${shown[1]} ${shown[2]}`, '0 0 255');
}

{
  const SETUP = `#include <ELECHOUSE_CC1101_SRC_DRV.h>
void radio(){ ELECHOUSE_cc1101.Init(); ELECHOUSE_cc1101.setGDO0(2); ELECHOUSE_cc1101.setCCMode(1); ELECHOUSE_cc1101.setModulation(0);
  ELECHOUSE_cc1101.setMHZ(433.92); ELECHOUSE_cc1101.setSyncMode(2); ELECHOUSE_cc1101.setCrc(1); }`;
  const r = await measure(
    circuit(
      (add, wire) => {
        for (const id of ['a', 'b']) {
          add(id, 'arduino-uno');
          add(`${id}cc`, 'cc1101');
          wire(`${id}cc:VCC`, `${id}:3.3V`);
          wire(`${id}cc:GND`, `${id}:GND.1`);
          wire(`${id}cc:CSN`, `${id}:10`);
          wire(`${id}cc:SI`, `${id}:11`);
          wire(`${id}cc:SO`, `${id}:12`);
          wire(`${id}cc:SCK`, `${id}:13`);
          wire(`${id}cc:GDO0`, `${id}:2`);
        }
      },
      {
        a: `${SETUP}
byte n = 0;
void setup(){ radio(); }
void loop(){ byte msg[6] = {'H', 'e', 'l', 'l', 'o', (byte)('0' + (n++ % 10))}; ELECHOUSE_cc1101.SendData(msg, 6); delay(40); }`,
        b: `${SETUP}
byte buf[64];
void setup(){ Serial.begin(115200); if (!ELECHOUSE_cc1101.getCC1101()) Serial.println("no chip"); radio(); }
void loop(){ if (ELECHOUSE_cc1101.CheckReceiveFlag()) { if (ELECHOUSE_cc1101.CheckCRC()) { int len = ELECHOUSE_cc1101.ReceiveData(buf); buf[len] = 0;
  Serial.print((char *)buf); Serial.print(' '); Serial.println(ELECHOUSE_cc1101.getRssi()); } } }`,
      },
    ),
    1.2,
  );
  const line = lastLine(r);
  check('CC1101: board B receives "HelloN" with RSSI', /^Hello\d -55$/.test(line) ? 'ok' : line, 'ok');
}

finish('wave 8b');
