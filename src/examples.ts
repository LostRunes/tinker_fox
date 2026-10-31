import { getDef } from './parts';
import { defaultProps } from './parts/types';
import type { PartInstance, Project, Rotation, Wire } from './types';
import { orthogonalRoute } from './ui/wiring';

type Add = (id: string, type: string, x: number, y: number, props?: Record<string, unknown>, rot?: Rotation) => void;
type Connect = (a: string, b: string, color?: string, points?: [number, number][]) => void;

function build(fn: (add: Add, wire: Connect) => void, code: Record<string, string> = {}): Project {
  const parts: PartInstance[] = [];
  const wires: Wire[] = [];
  fn(
    (id, type, x, y, props = {}, rot = 0) => parts.push({ id, type, x, y, rot, props: { ...defaultProps(getDef(type)!), ...props } }),
    (a, b, color = '#2e9e44', points = []) => {
      const [pa, ...ra] = a.split(':');
      const [pb, ...rb] = b.split(':');
      wires.push({ id: `w${wires.length}`, from: { part: pa, pin: ra.join(':') }, to: { part: pb, pin: rb.join(':') }, points, color });
    },
  );
  // Wires without hand-placed bends are routed with right angles.
  wires.forEach((w, i) => {
    if (!w.points.length) w.points = orthogonalRoute(parts, w, i);
  });
  for (const p of parts) if (getDef(p.type)?.board && !code[p.id]) code[p.id] = getDef(p.type)!.board!.defaultCode;
  return { version: 1, parts, wires, code };
}

const RED = '#d32f2f';
const BLACK = '#222';

export const EXAMPLES: { id: string; name: string; build(): Project }[] = [
  {
    id: 'weather',
    name: 'DHT22 weather station on an I²C LCD',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('lcd', 'lcd16x2-i2c', 330, 0);
          add('dht', 'dht22', 360, 150, { temperature: 26.4, humidity: 58 });
          wire('lcd:GND', 'uno:GND.2', BLACK);
          wire('lcd:VCC', 'uno:5V', RED);
          wire('lcd:SDA', 'uno:A4', '#1e63c4');
          wire('lcd:SCL', 'uno:A5', '#f2c218');
          wire('dht:VCC', 'uno:5V', RED);
          wire('dht:GND', 'uno:GND.3', BLACK);
          wire('dht:DATA', 'uno:2', '#2e9e44');
        },
        {
          uno: `// Reads a DHT22 every 2 s and shows it on a 16x2 I2C LCD.
// Change temperature/humidity on the sensor in the inspector while it runs.
#include <DHT.h>
#include <LiquidCrystal_I2C.h>

DHT dht(2, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(9600);
  dht.begin();
  lcd.init();
  lcd.backlight();
  lcd.print("Tinker Fox");
  lcd.setCursor(0, 1);
  lcd.print("Weather station");
}

void loop() {
  delay(2000);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) return;
  lcd.clear();
  lcd.print("Temp: "); lcd.print(t, 1); lcd.print((char)223); lcd.print("C");
  lcd.setCursor(0, 1);
  lcd.print("Hum:  "); lcd.print(h, 1); lcd.print(" %");
  Serial.print("temp:"); Serial.print(t); Serial.print(",hum:"); Serial.println(h);
}
`,
        },
      ),
  },
  {
    id: 'servo-pot',
    name: 'Potentiometer controls a servo',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('pot', 'potentiometer', 330, 150);
          add('servo', 'servo-sg90', 330, 20);
          wire('pot:1', 'uno:GND.2', BLACK);
          wire('pot:2', 'uno:5V', RED);
          wire('pot:W', 'uno:A0', '#8e44ad');
          wire('servo:GND', 'uno:GND.1', BLACK);
          wire('servo:V+', 'uno:5V', RED);
          wire('servo:PWM', 'uno:9', '#f57c00');
        },
        {
          uno: `// Turn the knob (drag it while simulating) to move the servo.
#include <Servo.h>

Servo servo;

void setup() {
  servo.attach(9);
}

void loop() {
  int angle = map(analogRead(A0), 0, 1023, 0, 180);
  servo.write(angle);
  delay(15);
}
`,
        },
      ),
  },
  {
    id: 'neopixel',
    name: 'NeoPixel ring rainbow',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('ring', 'neopixel-ring-16', 330, 20);
          wire('ring:GND', 'uno:GND.2', BLACK);
          wire('ring:VCC', 'uno:5V', RED);
          wire('ring:DIN', 'uno:6', '#2e9e44');
        },
        {
          uno: `// Rainbow on a 16-LED WS2812B ring.
#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel ring(16, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  ring.begin();
  ring.setBrightness(80);
}

void loop() {
  for (long hue = 0; hue < 65536; hue += 1024) {
    ring.rainbow(hue);
    ring.show();
    delay(20);
  }
}
`,
        },
      ),
  },
  {
    id: 'oled',
    name: 'OLED graphics (SSD1306)',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('oled', 'ssd1306-64', 330, 20);
          wire('oled:GND', 'uno:GND.2', BLACK);
          wire('oled:VCC', 'uno:5V', RED);
          wire('oled:SCL', 'uno:A5', '#f2c218');
          wire('oled:SDA', 'uno:A4', '#1e63c4');
        },
        {
          uno: `// Text and a bouncing ball on a 128x64 SSD1306 OLED.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
int x = 10, y = 30, dx = 3, dy = 2;

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
}

void loop() {
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(4, 2);
  display.print("TinkerFox");
  display.drawRect(0, 20, 128, 44, SSD1306_WHITE);
  display.fillCircle(x, y, 4, SSD1306_WHITE);
  display.display();
  x += dx; y += dy;
  if (x < 6 || x > 121) dx = -dx;
  if (y < 25 || y > 58) dy = -dy;
}
`,
        },
      ),
  },
  {
    id: 'counter',
    name: 'Trainer kit: 7490 decade counter + logic analyzer',
    build: () =>
      build((add, wire) => {
        add('kit', 'trainer-digital', 0, 0, { clock: '10' });
        // 7490 straddling the centre gap at columns 20–26 (pin 14 on row e, pin 1 on row f).
        add('u1', '7490', 250, 230);
        add('la', 'logic-analyzer', 800, 160, { timeDiv: '0.2', threshold: 2.5 });
        const bb = (hole: string) => `kit:bb.${hole}`;
        wire('kit:CLK.1', bb('20a'), '#f2c218');
        wire(bb('22b'), bb('20j'), '#2e9e44');
        wire(bb('22c'), 'kit:A1.1', '#1e63c4');
        wire(bb('25a'), 'kit:B1.1', '#1e63c4');
        wire(bb('26a'), 'kit:C1.1', '#1e63c4');
        wire(bb('23a'), 'kit:D1.1', '#1e63c4');
        wire(bb('24a'), 'kit:GND.1', BLACK);
        wire(bb('24j'), 'kit:+5V.1', RED);
        wire('kit:GND.2', bb('bn.0'), BLACK);
        wire(bb('21j'), bb('bn.15'), BLACK);
        wire(bb('22i'), bb('bn.16'), BLACK);
        wire(bb('25j'), bb('bn.19'), BLACK);
        wire(bb('26j'), bb('bn.20'), BLACK);
        wire('la:D0', 'kit:CLK.2', '#f2c218');
        wire('la:D1', bb('22d'), '#8e44ad');
        wire('la:D2', bb('25b'), '#8e44ad');
        wire('la:D3', bb('26b'), '#8e44ad');
        wire('la:D4', bb('23b'), '#8e44ad');
        wire('la:GND', 'kit:GND.3', BLACK);
      }),
  },
  {
    id: '555',
    name: '555 LED flasher + oscilloscope',
    build: () =>
      build((add, wire) => {
        add('psu', 'power-supply', 0, 0, { voltage: 9 });
        add('u1', 'ne555', 300, 220);
        add('r1', 'resistor', 290, 150, { resistance: 1000 }, 90);
        add('r2', 'resistor', 360, 150, { resistance: 47000 }, 90);
        add('c1', 'electrolytic', 240, 300, { capacitance: 10e-6 });
        add('r3', 'resistor', 380, 290, { resistance: 470 });
        add('led1', 'led', 440, 240, { color: 'green' });
        add('scope', 'oscilloscope', 520, 0, { timeDiv: '0.2', ch1Div: '5', ch2Div: '5', trigLevel: 4 });
        wire('psu:+', 'u1:VCC', RED);
        wire('psu:+', 'u1:RESET', RED);
        wire('psu:-', 'u1:GND', BLACK);
        wire('psu:+', 'r1:1', RED);
        wire('r1:2', 'u1:DIS');
        wire('u1:DIS', 'r2:1');
        wire('r2:2', 'u1:THR');
        wire('u1:THR', 'u1:TRIG');
        wire('u1:TRIG', 'c1:+');
        wire('c1:-', 'psu:-', BLACK);
        wire('u1:OUT', 'r3:1', '#f57c00');
        wire('r3:2', 'led1:A', '#f57c00');
        wire('led1:C', 'psu:-', BLACK);
        wire('scope:CH1', 'u1:OUT', '#f2c218');
        wire('scope:CH2', 'c1:+', '#1e63c4');
        wire('scope:GND', 'psu:-', BLACK);
      }),
  },
  {
    id: 'pwm-rc',
    name: 'Arduino PWM through an RC filter',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('r1', 'resistor', 330, 60, { resistance: 1000 });
          add('c1', 'electrolytic', 420, 90, { capacitance: 10e-6 });
          add('scope', 'oscilloscope', 500, 0, { timeDiv: '0.002', ch1Div: '2', ch2Div: '2', trigLevel: 2.5 });
          add('pot', 'potentiometer', 200, 260);
          wire('uno:9', 'r1:1');
          wire('r1:2', 'c1:+');
          wire('c1:-', 'uno:GND.1', BLACK);
          wire('scope:CH1', 'uno:9', '#f2c218');
          wire('scope:CH2', 'c1:+', '#1e63c4');
          wire('scope:GND', 'uno:GND.2', BLACK);
          wire('pot:1', 'uno:GND.3', BLACK);
          wire('pot:2', 'uno:5V', RED);
          wire('pot:W', 'uno:A0', '#8e44ad');
        },
        {
          uno: `// Turn the potentiometer to change the PWM duty cycle.
// The RC filter turns the PWM into a smooth DC voltage (yellow vs blue trace).
void setup() {
  Serial.begin(115200);
}

void loop() {
  int duty = analogRead(A0) / 4;
  analogWrite(9, duty);
  Serial.println(duty);
  delay(50);
}
`,
        },
      ),
  },
  {
    id: 'opamp',
    name: 'Op-amp inverting amplifier (gain −4.7)',
    build: () =>
      build((add, wire) => {
        add('psu', 'power-supply', 0, 0, { voltage: 15 });
        add('psu2', 'power-supply', 0, 160, { voltage: 15 });
        add('fg', 'function-generator', 0, 320, { frequency: 500, amplitude: 2 });
        add('u1', 'lm741', 300, 220);
        add('rin', 'resistor', 240, 300, { resistance: 10000 });
        add('rf', 'resistor', 300, 150, { resistance: 47000 });
        add('scope', 'oscilloscope', 460, 60, { timeDiv: '0.0005', ch1Div: '1', ch2Div: '5', trigLevel: 0 });
        // psu (+15 V) and psu2 (inverted) form a ±15 V split supply around earth.
        wire('psu:-', 'psu:GND', BLACK);
        wire('psu2:+', 'psu2:GND', BLACK);
        wire('psu:+', 'u1:V+', RED);
        wire('psu2:-', 'u1:V-', '#1e63c4');
        wire('fg:OUT', 'rin:1', '#f2c218');
        wire('rin:2', 'u1:IN-');
        wire('u1:IN-', 'rf:1');
        wire('rf:2', 'u1:OUT');
        wire('u1:IN+', 'fg:COM', BLACK);
        wire('scope:CH1', 'fg:OUT', '#f2c218');
        wire('scope:CH2', 'u1:OUT', '#1e63c4');
        wire('scope:GND', 'fg:COM', BLACK);
      }),
  },
  {
    id: 'regulator',
    name: '7805 regulator with multimeters',
    build: () =>
      build((add, wire) => {
        add('psu', 'power-supply', 0, 0, { voltage: 12 });
        add('u1', '7805', 260, 140);
        add('c1', 'electrolytic', 230, 230, { capacitance: 100e-6 });
        add('c2', 'electrolytic', 330, 230, { capacitance: 10e-6 });
        add('rl', 'resistor', 360, 180, { resistance: 220 }, 90);
        add('led1', 'led', 420, 230);
        add('rled', 'resistor', 380, 290, { resistance: 330 });
        add('dmm', 'multimeter', 480, 0);
        wire('psu:+', 'u1:IN', RED);
        wire('psu:-', 'u1:GND', BLACK);
        wire('u1:IN', 'c1:+', RED);
        wire('c1:-', 'u1:GND', BLACK);
        wire('u1:OUT', 'c2:+', '#f57c00');
        wire('c2:-', 'u1:GND', BLACK);
        wire('u1:OUT', 'rl:1', '#f57c00');
        wire('rl:2', 'u1:GND', BLACK);
        wire('u1:OUT', 'rled:1', '#f57c00');
        wire('rled:2', 'led1:A', '#f57c00');
        wire('led1:C', 'u1:GND', BLACK);
        wire('dmm:V', 'u1:OUT', RED);
        wire('dmm:COM', 'u1:GND', BLACK);
      }),
  },
  {
    id: 'esp32-fade',
    name: 'ESP32: blink, fade and read a knob',
    build: () =>
      build(
        (add, wire) => {
          add('esp', 'esp32-devkit', 0, 0);
          add('r1', 'resistor', 260, 140, { resistance: 220 });
          add('led1', 'led', 330, 150);
          add('pot', 'potentiometer', 240, -110);
          wire('esp:D18', 'r1:1', '#f57c00');
          wire('r1:2', 'led1:A', '#f57c00');
          wire('led1:C', 'esp:GND.2', BLACK);
          wire('pot:1', 'esp:GND.1', BLACK);
          wire('pot:2', 'esp:3V3', RED);
          wire('pot:W', 'esp:D34', '#1e63c4');
        },
        {
          esp: `// ESP32: the knob on GPIO34 sets the brightness of the LED on GPIO18 (LEDC PWM),
// while the on-board LED (GPIO2) blinks. Turn the knob in the inspector while it runs.
const int LED = 18, KNOB = 34;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  ledcAttach(LED, 5000, 12);  // 5 kHz, 12-bit
}

void loop() {
  int raw = analogRead(KNOB);  // 0-4095
  ledcWrite(LED, raw);
  digitalWrite(LED_BUILTIN, (millis() / 500) % 2);
  Serial.printf("knob %4d  (%u mV)\\n", raw, analogReadMilliVolts(KNOB));
  delay(200);
}
`,
        },
      ),
  },
  {
    id: 'esp32-web',
    name: 'ESP32: Wi-Fi web server switching an LED',
    build: () =>
      build(
        (add, wire) => {
          add('esp', 'esp32-devkit', 0, 0);
          add('r1', 'resistor', 260, 140, { resistance: 220 });
          add('led1', 'led', 330, 150);
          wire('esp:D18', 'r1:1', '#f57c00');
          wire('r1:2', 'led1:A', '#f57c00');
          wire('led1:C', 'esp:GND.2', BLACK);
        },
        {
          esp: `// A web page that switches the LED on GPIO18. Start the simulation, then open the
// address shown in the Serial Monitor in your browser.
#include <WiFi.h>
#include <WebServer.h>

WebServer server(80);
bool ledOn = false;

void page() {
  String html = "<h1>Tinker Fox ESP32</h1><p>LED is ";
  html += ledOn ? "<b>on</b>" : "<b>off</b>";
  html += "</p><p><a href='/on'>Turn on</a> | <a href='/off'>Turn off</a></p>";
  server.send(200, "text/html", html);
}

void setup() {
  Serial.begin(115200);
  pinMode(18, OUTPUT);
  WiFi.begin("TinkerFox-WiFi", "password");
  Serial.print("Connecting");
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print(".");
  }
  Serial.print("\\nConnected, IP ");
  Serial.println(WiFi.localIP());

  server.on("/", page);
  server.on("/on", []() { ledOn = true; digitalWrite(18, HIGH); page(); });
  server.on("/off", []() { ledOn = false; digitalWrite(18, LOW); page(); });
  server.begin();
}

void loop() {
  server.handleClient();
  delay(2);
}
`,
        },
      ),
  },
  {
    id: 'rpi-button',
    name: 'Raspberry Pi: Python button and LED (gpiozero)',
    build: () =>
      build(
        (add, wire) => {
          add('pi', 'rpi-4b', 0, 0);
          add('r1', 'resistor', 330, 60, { resistance: 330 });
          add('led1', 'led', 400, 70);
          add('btn', 'pushbutton', 330, 160);
          wire('pi:GPIO17', 'r1:1', '#f57c00');
          wire('r1:2', 'led1:A', '#f57c00');
          wire('led1:C', 'pi:GND.3', BLACK);
          wire('btn:1.l', 'pi:GPIO27', '#1e63c4');
          wire('btn:1.r', 'pi:GND.4', BLACK);
        },
        {
          pi: `# Press the button (GPIO27) to light the LED (GPIO17). Runs as Python on the Pi.
from gpiozero import LED, Button
from signal import pause

led = LED(17)
button = Button(27)
presses = 0

def pressed():
    global presses
    presses += 1
    led.on()
    print(f"Pressed {presses} time(s)")

button.when_pressed = pressed
button.when_released = led.off
print("Ready - press the button")
pause()
`,
        },
      ),
  },
  {
    id: 'kit-37in1',
    name: 'Kit: 37-in-1 sensor kit sampler (KY modules)',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('joy', 'joystick', 330, -10);
          add('enc', 'ky-040', 420, -10);
          add('dht', 'dht11', 510, -10, { temperature: 24, humidity: 52 });
          add('ldr', 'ldr-module', 330, 110, { value: 0.6 });
          add('mic', 'sound-sensor', 420, 110);
          add('tilt', 'tilt-switch', 510, 110);
          add('rgb', 'rgb-led', 330, 220);
          add('laser', 'laser-ky008', 420, 220);
          add('bz', 'buzzer', 510, 220);
          for (const m of ['joy:+5V', 'enc:+', 'dht:VCC', 'ldr:VCC', 'mic:VCC', 'tilt:VCC']) wire(m, 'uno:5V', RED);
          for (const m of ['joy:GND', 'enc:GND', 'dht:GND', 'ldr:GND', 'mic:GND', 'tilt:GND', 'rgb:COM', 'laser:-', 'bz:-']) wire(m, 'uno:GND.2', BLACK);
          wire('joy:VRx', 'uno:A0');
          wire('joy:VRy', 'uno:A1');
          wire('joy:SW', 'uno:2');
          wire('enc:CLK', 'uno:3');
          wire('enc:DT', 'uno:4');
          wire('enc:SW', 'uno:5');
          wire('dht:DATA', 'uno:6');
          wire('ldr:AO', 'uno:A2');
          wire('mic:AO', 'uno:A3');
          wire('tilt:DO', 'uno:7');
          wire('rgb:R', 'uno:9');
          wire('rgb:G', 'uno:10');
          wire('rgb:B', 'uno:11');
          wire('laser:S', 'uno:12');
          wire('bz:+', 'uno:8');
        },
        {
          uno: `// A tour of the KY sensor-kit modules: the joystick mixes the RGB LED colour, the encoder
// counts detents, tilting the board fires the laser and beeps, and everything is printed.
#include <DHT.h>

DHT dht(6, DHT11);
int count = 0;
int lastClk = HIGH;

void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  pinMode(5, INPUT_PULLUP);
  pinMode(3, INPUT);
  pinMode(4, INPUT);
  pinMode(7, INPUT);
  pinMode(12, OUTPUT);
  pinMode(8, OUTPUT);
  dht.begin();
}

void loop() {
  int clk = digitalRead(3);
  if (clk != lastClk && clk == LOW) count += digitalRead(4) != clk ? 1 : -1;
  lastClk = clk;

  int x = analogRead(A0), y = analogRead(A1);
  analogWrite(9, x / 4);
  analogWrite(10, y / 4);
  analogWrite(11, digitalRead(2) == LOW ? 255 : 0);

  bool tilted = digitalRead(7) == HIGH;
  digitalWrite(12, tilted);
  if (tilted) tone(8, 880, 50);

  static unsigned long last = 0;
  if (millis() - last > 500) {
    last = millis();
    Serial.print("joy "); Serial.print(x); Serial.print(','); Serial.print(y);
    Serial.print("  enc "); Serial.print(count);
    Serial.print("  light "); Serial.print(analogRead(A2));
    Serial.print("  sound "); Serial.print(analogRead(A3));
    Serial.print("  temp "); Serial.print(dht.readTemperature(), 0);
    Serial.print("  tilt "); Serial.println(tilted);
  }
}
`,
        },
      ),
  },
  {
    id: 'kit-uno-starter',
    name: 'Kit: Arduino Uno starter kit (traffic light, button, knob, buzzer, LCD)',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('lcd', 'lcd16x2-i2c', 330, -20);
          ['#e53935', '#fdd835', '#43a047'].forEach((color, i) => {
            add(`led${i}`, 'led', 330 + i * 40, 120, { color });
            add(`r${i}`, 'resistor', 330 + i * 40, 180, { resistance: 220 });
            wire(`led${i}:A`, `r${i}:1`);
            wire(`led${i}:C`, 'uno:GND.2', BLACK);
            wire(`r${i}:2`, `uno:${11 - i}`);
          });
          add('btn', 'pushbutton', 470, 120);
          add('pot', 'potentiometer', 470, 200, { value: 0.5 });
          add('bz', 'buzzer', 540, 120);
          wire('lcd:GND', 'uno:GND.2', BLACK);
          wire('lcd:VCC', 'uno:5V', RED);
          wire('lcd:SDA', 'uno:A4', '#1e63c4');
          wire('lcd:SCL', 'uno:A5', '#f2c218');
          wire('btn:1.l', 'uno:2');
          wire('btn:2.l', 'uno:GND.3', BLACK);
          wire('pot:1', 'uno:GND.3', BLACK);
          wire('pot:2', 'uno:5V', RED);
          wire('pot:W', 'uno:A0');
          wire('bz:+', 'uno:6');
          wire('bz:-', 'uno:GND.3', BLACK);
        },
        {
          uno: `// Starter-kit project: a traffic light that turns green faster with the knob, a pedestrian
// button that beeps and forces red, and the phase shown on the I2C LCD.
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);
const int RED_LED = 11, YELLOW_LED = 10, GREEN_LED = 9;

void show(int pin, const char *name) {
  digitalWrite(RED_LED, pin == RED_LED);
  digitalWrite(YELLOW_LED, pin == YELLOW_LED);
  digitalWrite(GREEN_LED, pin == GREEN_LED);
  lcd.clear();
  lcd.print("Light: "); lcd.print(name);
  lcd.setCursor(0, 1);
  lcd.print("Knob: "); lcd.print(analogRead(A0));
  Serial.println(name);
}

void wait(int ms) {
  for (int t = 0; t < ms; t += 10) {
    if (digitalRead(2) == LOW) { tone(6, 1000, 100); return; }
    delay(10);
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(RED_LED, OUTPUT);
  pinMode(YELLOW_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);
  pinMode(2, INPUT_PULLUP);
  lcd.init();
  lcd.backlight();
}

void loop() {
  show(GREEN_LED, "GREEN");
  wait(500 + analogRead(A0) * 2);
  show(YELLOW_LED, "YELLOW");
  wait(700);
  show(RED_LED, "RED");
  wait(1500);
}
`,
        },
      ),
  },
  {
    id: 'kit-esp8266-iot',
    name: 'Kit: ESP8266 IoT starter (NodeMCU, DHT11, OLED, LDR, relay)',
    build: () =>
      build(
        (add, wire) => {
          add('mcu', 'nodemcu-esp8266', 0, 0);
          add('oled', 'ssd1306-64', 330, -20);
          add('dht', 'dht11', 330, 110, { temperature: 29, humidity: 65 });
          add('ldr', 'ldr-module', 420, 110, { value: 0.4 });
          add('relay', 'relay-module', 330, 200);
          wire('oled:GND', 'mcu:GND.1', BLACK);
          wire('oled:VCC', 'mcu:3V3.1', RED);
          wire('oled:SDA', 'mcu:IO4', '#1e63c4');
          wire('oled:SCL', 'mcu:IO5', '#f2c218');
          wire('dht:VCC', 'mcu:3V3.2', RED);
          wire('dht:GND', 'mcu:GND.3', BLACK);
          wire('dht:DATA', 'mcu:IO14');
          wire('ldr:VCC', 'mcu:3V3.3', RED);
          wire('ldr:GND', 'mcu:GND.4', BLACK);
          wire('ldr:AO', 'mcu:A0');
          wire('relay:VCC', 'mcu:VIN', RED);
          wire('relay:GND', 'mcu:GND.2', BLACK);
          wire('relay:IN', 'mcu:IO12');
        },
        {
          mcu: `// IoT starter kit: shows temperature, humidity and light on the OLED and switches the relay
// (a lamp) on when it gets dark. Change the DHT11 and LDR values in the inspector.
#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
DHT dht(14, DHT11);

void setup() {
  Serial.begin(115200);
  pinMode(12, OUTPUT);
  dht.begin();
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  int light = analogRead(A0);  // the LDR module's AO rises as it gets darker
  bool dark = light > 700;
  digitalWrite(12, dark ? LOW : HIGH);  // the relay module switches on LOW
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.print(t, 1); display.print(" C");
  display.setCursor(0, 22);
  display.print(h, 0); display.print(" %");
  display.setTextSize(1);
  display.setCursor(0, 48);
  display.print("dark "); display.print(light); display.print(dark ? "  lamp ON" : "");
  display.display();
  Serial.printf("t=%.1f h=%.0f light=%d lamp=%d\\n", t, h, light, dark);
  delay(2000);
}
`,
        },
      ),
  },
  {
    id: 'kit-microbit-go',
    name: 'Kit: micro:bit GO (reaction game)',
    build: () =>
      build(
        (add) => {
          add('mb', 'bbc-microbit-v2', 0, 0);
        },
        {
          mb: `// micro:bit GO kit: the board on its battery pack. A reaction game — wait for the heart, then press A
// as fast as you can. Press A in the inspector (or click the button) while it runs.
#include <Adafruit_Microbit.h>
Adafruit_Microbit_Matrix matrix;

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_A, INPUT);
  matrix.begin();
  Serial.println("get ready");
}

void loop() {
  matrix.clear();
  delay(random(300, 900));
  matrix.show(matrix.HEART);
  tone(PIN_SPEAKER, 880, 80);
  unsigned long start = millis();
  while (digitalRead(BUTTON_A) == HIGH && millis() - start < 2000) delay(1);
  unsigned long ms = millis() - start;
  if (ms < 2000) {
    Serial.print("reaction ");
    Serial.print(ms);
    Serial.println(" ms");
    matrix.show(matrix.YES);
  } else {
    Serial.println("too slow");
    matrix.show(matrix.NO);
  }
  delay(700);
}
`,
        },
      ),
  },
  {
    id: 'kit-microbit-climate',
    name: 'Kit: micro:bit smart science climate (DHT11, soil, OLED, pump relay)',
    build: () =>
      build(
        (add, wire) => {
          add('mb', 'bbc-microbit-v2', 0, 0);
          add('oled', 'ssd1306-64', 300, -20);
          add('dht', 'dht11', 300, 110, { temperature: 26, humidity: 58 });
          add('soil', 'soil-moisture', 390, 110, { value: 20 });
          add('relay', 'relay-module', 300, 200);
          wire('oled:GND', 'mb:GND', BLACK);
          wire('oled:VCC', 'mb:3V', RED);
          wire('oled:SDA', 'mb:20', '#1e63c4');
          wire('oled:SCL', 'mb:19', '#f2c218');
          wire('dht:VCC', 'mb:3V', RED);
          wire('dht:GND', 'mb:GND', BLACK);
          wire('dht:DATA', 'mb:1');
          wire('soil:VCC', 'mb:3V', RED);
          wire('soil:GND', 'mb:GND', BLACK);
          wire('soil:AO', 'mb:0');
          wire('relay:VCC', 'mb:3V', RED);
          wire('relay:GND', 'mb:GND', BLACK);
          wire('relay:IN', 'mb:8');
        },
        {
          mb: `// Smart science climate kit: temperature, humidity and soil moisture on the OLED; the pump relay waters
// the plant while the soil is dry. Change the DHT11 and soil sensor in the inspector.
#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
DHT dht(1, DHT11);

void setup() {
  Serial.begin(115200);
  pinMode(8, OUTPUT);
  dht.begin();
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  // The probe's AO falls from 3.3 V (dry) to about 0.8 V (wet).
  int raw = analogRead(0);
  int soil = constrain(map(raw, 1023, 256, 0, 100), 0, 100);
  bool pump = soil < 30;
  digitalWrite(8, pump ? HIGH : LOW);

  display.clearDisplay();
  display.setCursor(0, 0);
  display.setTextSize(2);
  display.print(t, 1); display.println(" C");
  display.print(h, 0); display.println(" %RH");
  display.print("soil "); display.println(soil);
  display.display();

  Serial.print("t="); Serial.print(t, 1);
  Serial.print(" h="); Serial.print(h, 0);
  Serial.print(" soil="); Serial.print(soil);
  Serial.print(" pump="); Serial.println(pump);
  delay(1000);
}
`,
        },
      ),
  },
  {
    id: 'kit-microbit-blocks',
    name: 'Kit: micro:bit building-block sensors (mini PIR, light, LED, buzzer)',
    build: () =>
      build(
        (add, wire) => {
          add('mb', 'bbc-microbit-v2', 0, 0);
          add('pir', 'am312', 300, 0, { motion: true });
          add('ldr', 'ldr-module', 390, 0, { value: 0.8 });
          add('r', 'resistor', 300, 110, { resistance: 220 });
          add('led', 'led', 350, 110, { color: 'red' });
          add('bz', 'buzzer', 420, 110);
          wire('pir:VCC', 'mb:3V', RED);
          wire('pir:GND', 'mb:GND', BLACK);
          wire('pir:OUT', 'mb:1');
          wire('ldr:VCC', 'mb:3V', RED);
          wire('ldr:GND', 'mb:GND', BLACK);
          wire('ldr:AO', 'mb:2');
          wire('mb:8', 'r:1');
          wire('r:2', 'led:A');
          wire('led:C', 'mb:GND', BLACK);
          wire('bz:+', 'mb:0');
          wire('bz:-', 'mb:GND', BLACK);
        },
        {
          mb: `// Building-block sensor kit: a night guard. When it is dark and the PIR sees motion, the LED lights
// and the buzzer sounds. Toggle motion and darkness in the inspector.
void setup() {
  Serial.begin(115200);
  pinMode(1, INPUT);
  pinMode(8, OUTPUT);
}

void loop() {
  bool motion = digitalRead(1);
  int light = analogRead(2);  // the light module's AO rises as it gets darker
  bool dark = light > 600;
  bool alarm = motion && dark;
  digitalWrite(8, alarm);
  if (alarm) tone(0, 1000, 100);
  Serial.print("motion="); Serial.print(motion);
  Serial.print(" dark="); Serial.print(dark);
  Serial.print(" alarm="); Serial.println(alarm);
  delay(250);
}
`,
        },
      ),
  },
  {
    id: 'stm8-pwm',
    name: 'STM8S103: knob to PWM dimmer (SDCC C)',
    build: () =>
      build(
        (add, wire) => {
          add('b', 'stm8s103f3-board', 0, 0);
          add('pot', 'potentiometer', 40, 160);
          add('r1', 'resistor', 160, 160, { resistance: 220 });
          add('led', 'led', 230, 150);
          wire('pot:1', 'b:GND', BLACK);
          wire('pot:2', 'b:3V3', RED);
          wire('pot:W', 'b:PD3', '#8e44ad');
          wire('b:PD4', 'r1:1');
          wire('r1:2', 'led:A');
          wire('led:C', 'b:GND', BLACK);
        },
        {
          b: `// STM8S103 dimmer: the ADC reads the knob on PD3 (AIN4) and TIM2 channel 1 on PD4 dims the LED.
// Registers come from stm8s.h; the Serial Monitor shows the reading (UART1, 9600 baud).
#include <stm8s.h>
#include <stdio.h>

int putchar(int c) {
  while (!(UART1_SR & (1 << UART_SR_TXE)));
  UART1_DR = c;
  return c;
}

uint16_t read_adc(uint8_t channel) {
  uint8_t lo, hi;
  ADC_CSR = channel;
  ADC_CR2 = 1 << ADC_CR2_ALIGN;      // right-aligned result
  ADC_CR1 |= 1 << ADC_CR1_ADON;       // start a conversion
  while (!(ADC_CSR & (1 << ADC_CSR_EOC)));
  lo = ADC_DRL;                       // low byte first when right-aligned
  hi = ADC_DRH;
  ADC_CSR &= ~(1 << ADC_CSR_EOC);
  return (hi << 8) | lo;
}

void delay_ms(uint16_t ms) {        // a rough busy-wait at 16 MHz
  while (ms--) {
    uint16_t i;
    for (i = 0; i < 3200; i++) nop();
  }
}

void main(void) {
  CLK_CKDIVR = 0;                     // 16 MHz
  UART1_BRR2 = 0x03;                  // 9600 baud
  UART1_BRR1 = 0x68;
  UART1_CR2 = 1 << UART_CR2_TEN;

  ADC_CR1 = 1 << ADC_CR1_ADON;        // power up the ADC

  // TIM2: 16 MHz / 1024 counts = 15.6 kHz PWM mode 1 on channel 1 (PD4)
  TIM2_PSCR = 0;
  TIM2_ARRH = 1023 >> 8;
  TIM2_ARRL = 1023 & 0xff;
  TIM2_CCMR1 = 0x60;
  TIM2_CCER1 = 1;
  TIM2_CR1 = 1 << TIM_CR1_CEN;

  while (1) {
    uint16_t knob = read_adc(4);
    TIM2_CCR1H = knob >> 8;
    TIM2_CCR1L = knob & 0xff;
    printf("knob %u\\r\\n", knob);
    delay_ms(100);
  }
}
`,
        },
      ),
  },
  {
    id: 'usb-keyboard',
    name: 'Uno + USB Host Shield: read a USB keyboard',
    build: () =>
      build(
        (add, wire) => {
          add('uno', 'arduino-uno', 0, 0);
          add('usb', 'usb-host-shield', 360, 40, { keys: 'Hello from a USB keyboard!\n' });
          for (const p of ['9', '10', '11', '12', '13']) wire(`usb:D${p}`, `uno:${p}`);
          wire('usb:5V', 'uno:5V', RED);
          wire('usb:GND', 'uno:GND.1', BLACK);
        },
        {
          uno: `// A USB keyboard on the USB Host Shield: keys print in the Serial Monitor. Type into "Keyboard text"
// in the inspector while it runs; Caps Lock follows the keyboard's LED.
#include <hidboot.h>
#include <SPI.h>

USB Usb;
HIDBoot<USB_HID_PROTOCOL_KEYBOARD> HidKeyboard(&Usb);

class KeyPrinter : public KeyboardReportParser {
  void OnKeyDown(uint8_t mod, uint8_t key) {
    uint8_t c = OemToAscii(mod, key);
    if (key == 0x28) Serial.println();
    else if (c) Serial.print((char)c);
  }
} printer;

void setup() {
  Serial.begin(115200);
  if (Usb.Init() == -1) Serial.println("USB host shield not found");
  else Serial.println("Waiting for a keyboard...");
  HidKeyboard.SetReportParser(0, &printer);
}

void loop() {
  Usb.Task();
}
`,
        },
      ),
  },
];
