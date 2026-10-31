// Cameras: esp_camera on the ESP32-CAM's OV2640 and on wired DVP modules (OV5640, OV7670), and picamera2 on a
// Raspberry Pi with a CSI camera.
import { check, circuit, finish, measure } from './testkit';

const lastLine = (r: Awaited<ReturnType<typeof measure>>) => r.serial().trim().split('\n').pop()?.trim() ?? '';

const AI_THINKER = `camera_config_t c = {};
  c.pin_pwdn = 32; c.pin_reset = -1; c.pin_xclk = 0; c.pin_sccb_sda = 26; c.pin_sccb_scl = 27;
  c.pin_d7 = 35; c.pin_d6 = 34; c.pin_d5 = 39; c.pin_d4 = 36; c.pin_d3 = 21; c.pin_d2 = 19; c.pin_d1 = 18; c.pin_d0 = 5;
  c.pin_vsync = 25; c.pin_href = 23; c.pin_pclk = 22; c.xclk_freq_hz = 20000000;
  c.pixel_format = PIXFORMAT_JPEG; c.frame_size = FRAMESIZE_QVGA; c.jpeg_quality = 12; c.fb_count = 1;`;

// ESP32-CAM: JPEG at QVGA, then RGB565 and grayscale at 96×96, and flipping changes the picture.
{
  const r = await measure(
    circuit((add) => add('cam', 'esp32-cam', { scene: 'face' }), {
      cam: `#include "esp_camera.h"
uint32_t sum(camera_fb_t *fb) { uint32_t s = 0; for (size_t i = 0; i < fb->len; i++) s = s * 31 + fb->buf[i]; return s; }
void setup() {
  Serial.begin(115200);
  ${AI_THINKER}
  Serial.printf("init %d\\n", esp_camera_init(&c));
  sensor_t *s = esp_camera_sensor_get();
  Serial.printf("pid %x\\n", s->id.PID);
  camera_fb_t *fb = esp_camera_fb_get();
  Serial.printf("jpeg %dx%d %d %02x%02x %02x%02x\\n", fb->width, fb->height, fb->len > 1000, fb->buf[0], fb->buf[1], fb->buf[fb->len - 2], fb->buf[fb->len - 1]);
  esp_camera_fb_return(fb);
  s->set_pixformat(s, PIXFORMAT_RGB565); s->set_framesize(s, FRAMESIZE_96X96);
  fb = esp_camera_fb_get(); uint32_t a = sum(fb);
  Serial.printf("rgb565 %d\\n", fb->len); esp_camera_fb_return(fb);
  s->set_vflip(s, 1);
  fb = esp_camera_fb_get(); Serial.printf("vflip %s\\n", sum(fb) != a ? "differs" : "same"); esp_camera_fb_return(fb);
  s->set_pixformat(s, PIXFORMAT_GRAYSCALE);
  fb = esp_camera_fb_get(); Serial.printf("gray %d\\n", fb->len); esp_camera_fb_return(fb);
  s->set_colorbar(s, 1); s->set_vflip(s, 0); s->set_pixformat(s, PIXFORMAT_RGB565);
  fb = esp_camera_fb_get(); Serial.printf("bar0 %02x%02x\\n", fb->buf[0], fb->buf[1]); esp_camera_fb_return(fb);
}
void loop() {}`,
    }),
    2,
  );
  const out = r.serial();
  check('ESP32-CAM: esp_camera_init finds the OV2640', /init 0\s+pid 26/.test(out) ? 'ok' : out.slice(0, 120), 'ok');
  check('ESP32-CAM: QVGA JPEG frame (SOI … EOI)', /jpeg 320x240 1 ffd8 ffd9/.test(out) ? 'ok' : out, 'ok');
  check('ESP32-CAM: RGB565 96×96 is 18432 bytes', /rgb565 18432/.test(out) ? 'ok' : out, 'ok');
  check('ESP32-CAM: set_vflip changes the picture', /vflip differs/.test(out) ? 'ok' : out, 'ok');
  check('ESP32-CAM: grayscale 96×96 is 9216 bytes', /gray 9216/.test(out) ? 'ok' : out, 'ok');
  check('ESP32-CAM: colour bar starts white (RGB565 big-endian)', /bar0 ffff/.test(out) ? 'ok' : out, 'ok');
}

// A wired OV5640 module on a DevKit; PWDN high hides it.
for (const [pwdn, want] of [
  ['low', 'pid 5640'],
  ['high', 'init 131073'],
] as const) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('esp', 'esp32-devkitc');
        add('cm', 'ov2640-camera', { model: 'ov5640' });
        wire('cm:3V3', 'esp:3V3');
        wire('cm:GND', 'esp:GND.1');
        wire('cm:SIOD', 'esp:IO21');
        wire('cm:SIOC', 'esp:IO22');
        wire('cm:PWDN', pwdn === 'low' ? 'esp:GND.2' : 'esp:3V3');
      },
      {
        esp: `#include "esp_camera.h"
void setup() {
  Serial.begin(115200);
  camera_config_t c = {}; c.pin_pwdn = -1; c.pin_reset = -1; c.pin_sccb_sda = 21; c.pin_sccb_scl = 22;
  c.pixel_format = PIXFORMAT_JPEG; c.frame_size = FRAMESIZE_SVGA; c.jpeg_quality = 10;
  esp_err_t e = esp_camera_init(&c);
  if (e) { Serial.printf("init %d\\n", e); return; }
  camera_fb_t *fb = esp_camera_fb_get();
  Serial.printf("pid %x %dx%d\\n", esp_camera_sensor_get()->id.PID, fb->width, fb->height);
}
void loop() {}`,
      },
    ),
    1,
  );
  check(`OV5640 module with PWDN ${pwdn}`, lastLine(r).startsWith(want) ? 'ok' : lastLine(r), 'ok');
}

// OV7670: no JPEG, but RGB565 / YUV422 frames.
{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('esp', 'esp32-devkitc');
        add('cm', 'ov7670-camera');
        wire('cm:3V3', 'esp:3V3');
        wire('cm:GND', 'esp:GND.1');
        wire('cm:SIOD', 'esp:IO21');
        wire('cm:SIOC', 'esp:IO22');
        wire('cm:PWDN', 'esp:GND.2');
      },
      {
        esp: `#include "esp_camera.h"
void setup() {
  Serial.begin(115200);
  camera_config_t c = {}; c.pin_pwdn = -1; c.pin_reset = -1; c.pin_sccb_sda = 21; c.pin_sccb_scl = 22;
  c.pixel_format = PIXFORMAT_JPEG; c.frame_size = FRAMESIZE_QQVGA;
  Serial.printf("jpeg %d\\n", esp_camera_init(&c) == ESP_OK);
  c.pixel_format = PIXFORMAT_YUV422;
  esp_camera_init(&c);
  camera_fb_t *fb = esp_camera_fb_get();
  Serial.printf("yuv %d\\n", fb ? fb->len : -1);
}
void loop() {}`,
      },
    ),
    1,
  );
  check('OV7670: refuses JPEG, delivers QQVGA YUV422 (bytes)', r.serial().replace(/\s+/g, ' ').trim(), 'jpeg 0 yuv 38400');
}

// Raspberry Pi + Camera Module 3 over CSI: picamera2 detection, arrays in libcamera's byte order, JPEG files.
for (const [cam, props, model] of [
  ['rpi-camera-module-3', { scene: 'colorbars' }, 'imx708'],
  ['rpi-camera-v2', { scene: 'colorbars', variant: 'noir' }, 'imx219'],
  ['rpi-hq-camera', { scene: 'colorbars' }, 'imx477'],
  ['rpi-camera-ov5647', { scene: 'colorbars' }, 'ov5647'],
] as const) {
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pi', 'rpi-4b');
        add('c', cam, props);
        wire('c:CSI', 'pi:CSI');
      },
      {
        pi: `from picamera2 import Picamera2
print(Picamera2.global_camera_info()[0]["Model"])
cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"size": (64, 48), "format": "RGB888"}))
cam.start()
a = cam.capture_array()
print(tuple(a.shape), tuple(int(v) for v in a[0][0]), tuple(int(v) for v in a[0][12]))
cam.capture_file("shot.jpg")
data = open("shot.jpg", "rb").read()
print(len(data) > 300, data[:2] == b"\\xff\\xd8")
`,
      },
    ),
    2,
  );
  const lines = r.serial().trim().split('\n').map((l) => l.trim());
  check(`${cam}: picamera2 sees the ${model}`, lines[0] ?? '', model);
  // Colour bars: white, then yellow (R=G=255) stored B,G,R — NoIR tints it.
  if (!('variant' in props)) check(`${cam}: 64×48 array, white then yellow in BGR order`, lines[1] ?? lines.join('|'), '(48, 64, 3) (255, 255, 255) (0, 255, 255)');
  else check(`${cam}: NoIR frames are tinted`, /\(48, 64, 3\) \(255, 216, 255\)/.test(lines[1] ?? '') ? 'ok' : (lines[1] ?? lines.join('|')), 'ok');
  check(`${cam}: capture_file writes a JPEG`, lines[2] ?? lines.join('|'), 'True True');
}
{
  const r = await measure(circuit((add) => add('pi', 'rpi-4b'), { pi: `from picamera2 import Picamera2\nprint(len(Picamera2.global_camera_info()))\n` }), 1);
  check('Raspberry Pi without a camera: no cameras listed', r.serial().trim().split('\n')[0].trim(), '0');
}

finish('camera');
