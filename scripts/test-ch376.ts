// CH376S with the Ch376msc library: UART (Mega Serial1) and SPI (Uno) — mount, read README.TXT, write a file
// and read it back.
import { check, circuit, finish, measure } from './testkit';

const SKETCH = (ctor: string, extra: string) => `#include <Ch376msc.h>
${extra}
Ch376msc flash(${ctor});
char buf[48];
void setup() {
  Serial.begin(115200);
  ${extra ? '' : 'Serial1.begin(9600);'}
  flash.init();
  Serial.println(flash.driveReady() ? "ready" : "no drive");
  flash.setFileName("README.TXT");
  if (flash.openFile() == ANSW_USB_INT_SUCCESS) {
    Serial.print("size "); Serial.println(flash.getFileSize());
    while (!flash.getEOF()) { memset(buf, 0, sizeof buf); flash.readFile(buf, sizeof buf); Serial.print(buf); }
    Serial.println();
  }
  flash.closeFile();
  flash.setFileName("LOG.TXT");
  flash.openFile();
  const char *line = "temp=21.5\\r\\n";
  flash.writeFile((char *)line, strlen(line));
  flash.closeFile();
  flash.setFileName("LOG.TXT");
  if (flash.openFile() == ANSW_USB_INT_SUCCESS) {
    Serial.print("log "); Serial.println(flash.getFileSize());
    memset(buf, 0, sizeof buf); flash.readFile(buf, sizeof buf); Serial.print(buf);
  }
  flash.closeFile();
}
void loop() {}`;

for (const [label, board, iface, wires, ctor, extra] of [
  ['UART (Mega Serial1)', 'arduino-mega', 'uart', [['TXD', '19'], ['RXD', '18']], 'Serial1, 9600', ''],
  ['SPI (Uno)', 'arduino-uno', 'spi', [['CS', '10'], ['INT', '9'], ['MOSI', '11'], ['MISO', '12'], ['SCK', '13']], '10, 9', '#include <SPI.h>'],
] as const) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('mcu', board);
        add('usb', 'ch376s', { interface: iface, readme: 'Hello from the USB stick!' });
        wire('usb:VCC', 'mcu:5V');
        wire('usb:GND', 'mcu:GND.1');
        for (const [a, b] of wires) wire(`usb:${a}`, `mcu:${b}`);
      },
      { mcu: SKETCH(ctor, extra) },
    ),
    3,
  );
  const out = r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
  check(`CH376S ${label}: drive mounts`, out[0] ?? '', 'ready');
  check(`CH376S ${label}: README.TXT size and text`, `${out[1]} | ${out[2]}`, 'size 25 | Hello from the USB stick!');
  check(`CH376S ${label}: written file reads back`, `${out[3]} | ${out[4]}`, 'log 11 | temp=21.5');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('mcu', 'arduino-mega');
        add('usb', 'ch376s', { stick: false });
        wire('usb:VCC', 'mcu:5V');
        wire('usb:GND', 'mcu:GND.1');
        wire('usb:TXD', 'mcu:19');
        wire('usb:RXD', 'mcu:18');
      },
      { mcu: `#include <Ch376msc.h>\nCh376msc flash(Serial1, 9600);\nvoid setup(){ Serial.begin(115200); flash.init(); Serial.println(flash.getCHpresence() ? (flash.driveReady() ? "ready" : "no drive") : "no chip"); }\nvoid loop(){}` },
    ),
    2,
  );
  check('CH376S without a stick: chip answers, no drive', r.serial().trim(), 'no drive');
}

finish('ch376');
