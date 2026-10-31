// esp32-camera on the Tinker Fox HAL: frames come from the simulated sensor wired to the SCCB pins.
#include <Arduino.h>
#include "esp_camera.h"
#include <stdlib.h>
#include <string.h>
#include "tf_hal.h"

extern "C" {

const resolution_info_t resolution[FRAMESIZE_INVALID] = {
    {96, 96, ASPECT_RATIO_1X1},     {160, 120, ASPECT_RATIO_4X3},   {128, 128, ASPECT_RATIO_1X1},   {176, 144, ASPECT_RATIO_5X4},
    {240, 176, ASPECT_RATIO_3X2},   {240, 240, ASPECT_RATIO_1X1},   {320, 240, ASPECT_RATIO_4X3},   {320, 320, ASPECT_RATIO_1X1},
    {400, 296, ASPECT_RATIO_4X3},   {480, 320, ASPECT_RATIO_3X2},   {640, 480, ASPECT_RATIO_4X3},   {800, 600, ASPECT_RATIO_4X3},
    {1024, 768, ASPECT_RATIO_4X3},  {1280, 720, ASPECT_RATIO_16X9}, {1280, 1024, ASPECT_RATIO_5X4}, {1600, 1200, ASPECT_RATIO_4X3},
    {1920, 1080, ASPECT_RATIO_16X9}, {720, 1280, ASPECT_RATIO_9X16}, {864, 1536, ASPECT_RATIO_9X16}, {2048, 1536, ASPECT_RATIO_4X3},
    {2560, 1440, ASPECT_RATIO_16X9}, {2560, 1600, ASPECT_RATIO_16X10}, {1080, 1920, ASPECT_RATIO_9X16}, {2560, 1920, ASPECT_RATIO_4X3},
    {2592, 1944, ASPECT_RATIO_4X3},
};

const camera_sensor_info_t camera_sensor[CAMERA_MODEL_MAX] = {
    {CAMERA_OV7725, "OV7725", OV7725_SCCB_ADDR, OV7725_PID, FRAMESIZE_VGA, false},
    {CAMERA_OV2640, "OV2640", OV2640_SCCB_ADDR, OV2640_PID, FRAMESIZE_UXGA, true},
    {CAMERA_OV3660, "OV3660", OV3660_SCCB_ADDR, OV3660_PID, FRAMESIZE_QXGA, true},
    {CAMERA_OV5640, "OV5640", OV5640_SCCB_ADDR, OV5640_PID, FRAMESIZE_QSXGA, true},
    {CAMERA_OV7670, "OV7670", OV7670_SCCB_ADDR, OV7670_PID, FRAMESIZE_VGA, false},
    {CAMERA_NT99141, "NT99141", (camera_sccb_addr_t)0x2A, NT99141_PID, FRAMESIZE_HD, true},
    {CAMERA_GC2145, "GC2145", (camera_sccb_addr_t)0x3C, GC2145_PID, FRAMESIZE_UXGA, false},
    {CAMERA_GC032A, "GC032A", (camera_sccb_addr_t)0x21, GC032A_PID, FRAMESIZE_VGA, false},
    {CAMERA_GC0308, "GC0308", (camera_sccb_addr_t)0x21, GC0308_PID, FRAMESIZE_VGA, false},
    {CAMERA_BF3005, "BF3005", (camera_sccb_addr_t)0x6E, BF3005_PID, FRAMESIZE_VGA, false},
    {CAMERA_BF20A6, "BF20A6", (camera_sccb_addr_t)0x6E, BF20A6_PID, FRAMESIZE_VGA, false},
    {CAMERA_SC101IOT, "SC101IOT", (camera_sccb_addr_t)0x68, SC101IOT_PID, FRAMESIZE_HD, false},
    {CAMERA_SC030IOT, "SC030IOT", (camera_sccb_addr_t)0x68, SC030IOT_PID, FRAMESIZE_VGA, false},
    {CAMERA_SC031GS, "SC031GS", (camera_sccb_addr_t)0x30, SC031GS_PID, FRAMESIZE_VGA, false},
};

camera_sensor_info_t *esp_camera_sensor_get_info(sensor_id_t *id) {
  for (int i = 0; i < CAMERA_MODEL_MAX; i++)
    if (camera_sensor[i].pid == id->PID) return (camera_sensor_info_t *)&camera_sensor[i];
  return NULL;
}

}  // extern "C"

static bool s_ready = false;
static camera_config_t s_cfg;
static sensor_t s_sensor;
static framesize_t s_max = FRAMESIZE_UXGA;
static bool s_jpeg = true;

static int set_pixformat(sensor_t *s, pixformat_t f) {
  if (f == PIXFORMAT_JPEG && !s_jpeg) return -1;
  s->pixformat = f;
  return 0;
}
static int set_framesize(sensor_t *s, framesize_t f) {
  if (f >= FRAMESIZE_INVALID || f > s_max) return -1;
  s->status.framesize = f;
  return 0;
}
#define SETTER(name, field)                   \
  static int name(sensor_t *s, int v) {       \
    s->status.field = v;                      \
    return 0;                                 \
  }
SETTER(set_contrast, contrast)
SETTER(set_brightness, brightness)
SETTER(set_saturation, saturation)
SETTER(set_sharpness, sharpness)
SETTER(set_denoise, denoise)
SETTER(set_quality, quality)
SETTER(set_colorbar, colorbar)
SETTER(set_whitebal, awb)
SETTER(set_gain_ctrl, agc)
SETTER(set_exposure_ctrl, aec)
SETTER(set_hmirror, hmirror)
SETTER(set_vflip, vflip)
SETTER(set_aec2, aec2)
SETTER(set_awb_gain, awb_gain)
SETTER(set_agc_gain, agc_gain)
SETTER(set_aec_value, aec_value)
SETTER(set_special_effect, special_effect)
SETTER(set_wb_mode, wb_mode)
SETTER(set_ae_level, ae_level)
SETTER(set_dcw, dcw)
SETTER(set_bpc, bpc)
SETTER(set_wpc, wpc)
SETTER(set_raw_gma, raw_gma)
SETTER(set_lenc, lenc)
static int set_gainceiling(sensor_t *s, gainceiling_t g) {
  s->status.gainceiling = g;
  return 0;
}
static int init_status(sensor_t *) { return 0; }
static int reset(sensor_t *) { return 0; }
static int get_reg(sensor_t *, int, int) { return 0; }
static int set_reg(sensor_t *, int, int, int) { return 0; }
static int set_res_raw(sensor_t *, int, int, int, int, int, int, int, int, int, int, bool, bool) { return 0; }
static int set_pll(sensor_t *, int, int, int, int, int, int, int, int) { return 0; }
static int set_xclk(sensor_t *s, int, int xclk) {
  s->xclk_freq_hz = xclk * 1000000;
  return 0;
}

esp_err_t esp_camera_init(const camera_config_t *config) {
  // Power the sensor up and release its reset, as the real driver does.
  if (config->pin_pwdn >= 0) {
    pinMode(config->pin_pwdn, OUTPUT);
    digitalWrite(config->pin_pwdn, LOW);
  }
  if (config->pin_reset >= 0) {
    pinMode(config->pin_reset, OUTPUT);
    digitalWrite(config->pin_reset, HIGH);
  }
  delay(10);
  int pid = tf_cam_probe(config->pin_sccb_sda, config->pin_sccb_scl);
  if (pid < 0) {
    Serial.println("E (camera) Camera probe failed with error 0x105(ESP_ERR_NOT_FOUND)");
    return ESP_ERR_CAMERA_NOT_DETECTED;
  }
  s_cfg = *config;
  memset(&s_sensor, 0, sizeof s_sensor);
  s_sensor.id.PID = pid;
  s_sensor.id.MIDH = 0x7f;
  s_sensor.id.MIDL = 0xa2;
  camera_sensor_info_t *info = esp_camera_sensor_get_info(&s_sensor.id);
  s_max = info ? info->max_size : FRAMESIZE_UXGA;
  s_jpeg = info ? info->support_jpeg : true;
  if (info) s_sensor.slv_addr = info->sccb_addr;
  if (config->pixel_format == PIXFORMAT_JPEG && !s_jpeg) return ESP_ERR_CAMERA_NOT_SUPPORTED;
  s_sensor.xclk_freq_hz = config->xclk_freq_hz;
  s_sensor.pixformat = config->pixel_format;
  s_sensor.status.framesize = config->frame_size;
  s_sensor.status.quality = config->jpeg_quality;
  s_sensor.status.awb = s_sensor.status.aec = s_sensor.status.agc = 1;
  s_sensor.init_status = init_status;
  s_sensor.reset = reset;
  s_sensor.set_pixformat = set_pixformat;
  s_sensor.set_framesize = set_framesize;
  s_sensor.set_contrast = set_contrast;
  s_sensor.set_brightness = set_brightness;
  s_sensor.set_saturation = set_saturation;
  s_sensor.set_sharpness = set_sharpness;
  s_sensor.set_denoise = set_denoise;
  s_sensor.set_gainceiling = set_gainceiling;
  s_sensor.set_quality = set_quality;
  s_sensor.set_colorbar = set_colorbar;
  s_sensor.set_whitebal = set_whitebal;
  s_sensor.set_gain_ctrl = set_gain_ctrl;
  s_sensor.set_exposure_ctrl = set_exposure_ctrl;
  s_sensor.set_hmirror = set_hmirror;
  s_sensor.set_vflip = set_vflip;
  s_sensor.set_aec2 = set_aec2;
  s_sensor.set_awb_gain = set_awb_gain;
  s_sensor.set_agc_gain = set_agc_gain;
  s_sensor.set_aec_value = set_aec_value;
  s_sensor.set_special_effect = set_special_effect;
  s_sensor.set_wb_mode = set_wb_mode;
  s_sensor.set_ae_level = set_ae_level;
  s_sensor.set_dcw = set_dcw;
  s_sensor.set_bpc = set_bpc;
  s_sensor.set_wpc = set_wpc;
  s_sensor.set_raw_gma = set_raw_gma;
  s_sensor.set_lenc = set_lenc;
  s_sensor.get_reg = get_reg;
  s_sensor.set_reg = set_reg;
  s_sensor.set_res_raw = set_res_raw;
  s_sensor.set_pll = set_pll;
  s_sensor.set_xclk = set_xclk;
  s_ready = true;
  return ESP_OK;
}

esp_err_t esp_camera_deinit(void) {
  s_ready = false;
  return ESP_OK;
}

sensor_t *esp_camera_sensor_get(void) { return s_ready ? &s_sensor : NULL; }

static camera_fb_t *grab(pixformat_t format, int quality) {
  const camera_status_t &st = s_sensor.status;
  const resolution_info_t &r = resolution[st.framesize];
  int flags = (st.vflip ? 1 : 0) | (st.hmirror ? 2 : 0) | (st.colorbar ? 4 : 0);
  int len = tf_cam_capture(s_cfg.pin_sccb_sda, s_cfg.pin_sccb_scl, r.width, r.height, format, quality, flags, st.brightness);
  if (len <= 0) return NULL;
  camera_fb_t *fb = (camera_fb_t *)malloc(sizeof(camera_fb_t));
  if (!fb) return NULL;
  fb->buf = (uint8_t *)malloc(len);
  if (!fb->buf) {
    free(fb);
    return NULL;
  }
  tf_cam_copy(fb->buf, len);
  fb->len = len;
  fb->width = r.width;
  fb->height = r.height;
  fb->format = format;
  unsigned long us = micros();
  fb->timestamp.tv_sec = us / 1000000;
  fb->timestamp.tv_usec = us % 1000000;
  return fb;
}

camera_fb_t *esp_camera_fb_get(void) {
  if (!s_ready) return NULL;
  return grab(s_sensor.pixformat, s_sensor.status.quality);
}

void esp_camera_fb_return(camera_fb_t *fb) {
  if (!fb) return;
  free(fb->buf);
  free(fb);
}

void esp_camera_return_all(void) {}
esp_err_t esp_camera_save_to_nvs(const char *) { return ESP_OK; }
esp_err_t esp_camera_load_from_nvs(const char *) { return ESP_OK; }

// ── Converters ──────────────────────────────────────────────────────────────
bool fmt2rgb888(const uint8_t *src, size_t len, pixformat_t format, uint8_t *rgb) {
  // esp32-camera writes BGR (it feeds BMP files).
  if (format == PIXFORMAT_RGB565) {
    for (size_t i = 0; i + 1 < len; i += 2) {
      uint16_t v = (src[i] << 8) | src[i + 1];
      *rgb++ = (v & 0x1f) << 3;
      *rgb++ = ((v >> 5) & 0x3f) << 2;
      *rgb++ = (v >> 11) << 3;
    }
    return true;
  }
  if (format == PIXFORMAT_GRAYSCALE) {
    for (size_t i = 0; i < len; i++) {
      *rgb++ = src[i];
      *rgb++ = src[i];
      *rgb++ = src[i];
    }
    return true;
  }
  if (format == PIXFORMAT_RGB888) {
    memcpy(rgb, src, len);
    return true;
  }
  return false;
}

bool frame2jpg(camera_fb_t *fb, uint8_t quality, uint8_t **out, size_t *out_len) {
  if (fb->format == PIXFORMAT_JPEG) {
    *out = (uint8_t *)malloc(fb->len);
    if (!*out) return false;
    memcpy(*out, fb->buf, fb->len);
    *out_len = fb->len;
    return true;
  }
  // The simulated sensor encodes: capture the same view again as JPEG (quality 0–100 → sensor 0–63).
  camera_fb_t *j = grab(PIXFORMAT_JPEG, (100 - quality) * 63 / 100);
  if (!j) return false;
  *out = j->buf;
  *out_len = j->len;
  free(j);
  return true;
}

bool fmt2jpg(uint8_t *, size_t, uint16_t, uint16_t, pixformat_t, uint8_t, uint8_t **, size_t *) { return false; }

bool frame2jpg_cb(camera_fb_t *fb, uint8_t quality, jpg_out_cb cb, void *arg) {
  uint8_t *buf;
  size_t len;
  if (!frame2jpg(fb, quality, &buf, &len)) return false;
  for (size_t i = 0; i < len; i += 1024) cb(arg, i, buf + i, len - i < 1024 ? len - i : 1024);
  free(buf);
  return true;
}

bool fmt2bmp(uint8_t *src, size_t src_len, uint16_t width, uint16_t height, pixformat_t format, uint8_t **out, size_t *out_len) {
  size_t row = width * 3, size = 54 + row * height;
  uint8_t *b = (uint8_t *)calloc(1, size);
  if (!b) return false;
  uint8_t *rgb = (uint8_t *)malloc(width * height * 3);
  if (!rgb || !fmt2rgb888(src, src_len, format, rgb)) {
    free(b);
    free(rgb);
    return false;
  }
  b[0] = 'B';
  b[1] = 'M';
  memcpy(b + 2, &size, 4);
  b[10] = 54;
  b[14] = 40;
  int32_t w = width, h = -(int32_t)height;
  memcpy(b + 18, &w, 4);
  memcpy(b + 22, &h, 4);
  b[26] = 1;
  b[28] = 24;
  memcpy(b + 54, rgb, row * height);
  free(rgb);
  *out = b;
  *out_len = size;
  return true;
}

bool frame2bmp(camera_fb_t *fb, uint8_t **out, size_t *out_len) { return fmt2bmp(fb->buf, fb->len, fb->width, fb->height, fb->format, out, out_len); }
