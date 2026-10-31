// USB Host Shield (MAX3421E) with the USB Host Shield 2.0 library on an Uno: a virtual boot keyboard enumerates,
// types its text and takes LED reports; a virtual boot mouse reports movement and buttons.
import { check, circuit, finish, measure } from './testkit';

const wire3421 = (wire: (a: string, b: string) => void) => {
  for (const p of ['9', '10', '11', '12', '13']) wire(`usb:D${p}`, `uno:${p}`);
  wire('usb:5V', 'uno:5V');
  wire('usb:GND', 'uno:GND.1');
};

const KEYBOARD = `#include <hidboot.h>
#include <SPI.h>
USB Usb;
HIDBoot<USB_HID_PROTOCOL_KEYBOARD> HidKeyboard(&Usb);
bool lit = false;
class Parser : public KeyboardReportParser {
  void OnKeyDown(uint8_t mod, uint8_t key) {
    uint8_t c = OemToAscii(mod, key);
    if (c) Serial.print((char)c);
    if (key == 0x28) Serial.println();
  }
} parser;
void setup() {
  Serial.begin(115200);
  Serial.println(Usb.Init() == -1 ? "no chip" : "host up");
  HidKeyboard.SetReportParser(0, &parser);
}
void loop() {
  Usb.Task();
  if (!lit && Usb.getUsbTaskState() == USB_STATE_RUNNING) {
    uint8_t leds = 0x02; // Caps Lock
    Serial.print("leds ");
    Serial.println(HidKeyboard.SetReport(0, 0, 2, 0, 1, &leds));
    lit = true;
  }
}`;

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('usb', 'usb-host-shield', { keys: 'Hello, USB! 42\n' });
        wire3421(wire);
      },
      { uno: KEYBOARD },
    ),
    // HIDBoot's Init waits two seconds around SET_CONFIGURATION, as on the real board.
    3.6,
  );
  const out = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
  check('USB Host Shield: MAX3421E answers Usb.Init()', out[0] ?? '', 'host up');
  check('USB Host Shield: keyboard enumerates and SET_REPORT succeeds', out[1] ?? out.join('|'), 'leds 0');
  check('USB Host Shield: typed text arrives as key presses', out[2] ?? out.join('|'), 'Hello, USB! 42');
  check('USB Host Shield: keyboard Caps Lock LED lit by the sketch', r('usb', 'leds'), 2);
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('uno', 'arduino-uno');
        add('usb', 'usb-host-shield', { device: 'mouse', mouse: '300,-20,1,1' });
        wire3421(wire);
      },
      {
        uno: `#include <hidboot.h>
#include <SPI.h>
USB Usb;
HIDBoot<USB_HID_PROTOCOL_MOUSE> HidMouse(&Usb);
long x = 0, y = 0;
class Parser : public MouseReportParser {
  void OnMouseMove(MOUSEINFO *mi) { x += mi->dX; y += mi->dY; }
  void OnLeftButtonDown(MOUSEINFO *mi) { Serial.println("left down"); }
} parser;
void setup() { Serial.begin(115200); Usb.Init(); HidMouse.SetReportParser(0, &parser); }
void loop() {
  Usb.Task();
  static bool shown = false;
  if (!shown && millis() > 3300) { Serial.print(x); Serial.print(','); Serial.println(y); shown = true; }
}`,
      },
    ),
    3.5,
  );
  const out = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
  check('USB Host Shield: mouse button press reported', out[0] ?? out.join('|'), 'left down');
  check('USB Host Shield: mouse movement summed over split reports', out[1] ?? out.join('|'), '300,-20');
}

finish('usb-host');
