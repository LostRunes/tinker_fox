// TFT and SH1106 with real libraries.
import { check, circuit, finish, measure } from './testkit';

const run = (build: Parameters<typeof circuit>[0], code: string, seconds: number) => measure(circuit((add, wire) => { add('uno', 'arduino-uno'); build(add, wire); }, { uno: code }), seconds);

// ST7735 over hardware SPI: fill screen blue, then a red 10×10 square at (0,0) in rotation 0.
{
  const r = await run((add, wire) => {
    add('t', 'st7735-tft');
    wire('t:VCC', 'uno:5V'); wire('t:GND', 'uno:GND.1'); wire('t:LED', 'uno:5V');
    wire('t:CS', 'uno:10'); wire('t:A0', 'uno:9'); wire('t:RESET', 'uno:8');
    wire('t:SDA', 'uno:11'); wire('t:SCK', 'uno:13');
  }, `#include <Adafruit_ST7735.h>
Adafruit_ST7735 tft(10, 9, 8);
void setup(){ tft.initR(INITR_BLACKTAB); tft.fillScreen(ST77XX_BLUE); tft.fillRect(0, 0, 10, 10, ST77XX_RED); }
void loop(){}`, 1.5);
  const v = r.view('t');
  const fb = v?.fb as Uint16Array | undefined;
  check('ST7735 display on', v?.on ? 1 : 0, 1);
  check('ST7735 top-left pixel red', fb ? fb[0] : -1, 0xf800);
  check('ST7735 bottom-right pixel blue', fb ? fb[128 * 160 - 1] : -1, 0x001f);
}

// ILI9341 over hardware SPI: green fill, white pixel at (5,7)
{
  const r = await run((add, wire) => {
    add('t', 'ili9341-tft');
    wire('t:VCC', 'uno:5V'); wire('t:GND', 'uno:GND.1'); wire('t:LED', 'uno:5V');
    wire('t:CS', 'uno:10'); wire('t:DC', 'uno:9'); wire('t:RESET', 'uno:8');
    wire('t:SDI', 'uno:11'); wire('t:SCK', 'uno:13');
  }, `#include <Adafruit_ILI9341.h>
Adafruit_ILI9341 tft(10, 9, 8);
void setup(){ tft.begin(); tft.fillScreen(ILI9341_GREEN); tft.drawPixel(5, 7, ILI9341_WHITE); }
void loop(){}`, 3.0);
  const v = r.view('t');
  const fb = v?.fb as Uint16Array | undefined;
  check('ILI9341 display on', v?.on ? 1 : 0, 1);
  check('ILI9341 pixel (5,7) white', fb ? fb[7 * 240 + 5] : -1, 0xffff);
  check('ILI9341 pixel (100,200) green', fb ? fb[200 * 240 + 100] : -1, 0x07e0);
}

// SH1106 with Adafruit_SH110X
{
  const r = await run((add, wire) => {
    add('o', 'sh1106');
    wire('o:VCC', 'uno:5V'); wire('o:GND', 'uno:GND.2'); wire('o:SDA', 'uno:A4'); wire('o:SCL', 'uno:A5');
  }, `#include <Adafruit_SH110X.h>
Adafruit_SH1106G d(128, 64, &Wire, -1);
void setup(){ d.begin(0x3C, true); d.clearDisplay(); d.fillRect(0, 0, 4, 8, SH110X_WHITE); d.display(); }
void loop(){}`, 1.0);
  const v = r.view('o');
  const ram = v?.ram as Uint8Array | undefined;
  const lit = ram ? Array.from(ram).reduce((a, b) => a + [...b.toString(2)].filter((c) => c === '1').length, 0) : 0;
  check('SH1106 on', v?.on ? 1 : 0, 1);
  check('SH1106 4×8 block = 32 lit pixels', lit, 32);
}

finish('display');
