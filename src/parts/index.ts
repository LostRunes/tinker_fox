import type { ComponentDef } from './types';
import { breadboardFull, breadboardHalf, breadboardMini } from './breadboard';
import { PROTOBOARDS } from './protoboards';
import { arduinoLeonardo, arduinoMega, arduinoMicro, arduinoNano, arduinoProMini, arduinoUno, proMicro } from './arduino';
import { raspberryPiPico, raspberryPiPicoMicroPython, raspberryPiPicoWMicroPython } from './pico';
import { attiny85, digispark } from './attiny';
import { esp32DevKit } from './esp32';
import { RASPBERRY_PIS } from './rpi';
import { STM32_BOARDS } from './stm32';
import { AVR_EXTRA } from './avr-extra';
import { AVR_CLASSIC_PARTS } from './avr-classic';
import { MICROBIT_PARTS } from './microbit';
import { nanoRp2040Connect } from './nano-rp2040';
import { SNAP_CIRCUITS } from './snap-circuits';
import { pyboard } from './pyboard';
import { FPGA_BOARDS } from './fpga-boards';
import { MCS51_PARTS } from './mcs51-boards';
import { STM8_PARTS } from './stm8-boards';
import { API_BOARD_PARTS } from './api-boards';
import { STM32_BOARD_PARTS } from './stm32-boards';
import { ESP32_FAMILY } from './esp32-family';
import { ESP32_COMPOSITE } from './esp32-composite';
import * as analog from './analog';
import * as instruments from './instruments';
import * as digital from './digital';
import { LOGIC_ICS } from './logic-ics';
import { analogTrainer, digitalTrainer } from './trainer';
import { DISPLAY_MODULES } from './modules/displays';
import { SENSORS } from './modules/sensors';
import { SENSORS_4 } from './modules/sensors4';
import { SENSORS_5 } from './modules/sensors5';
import { SENSORS_6 } from './modules/sensors6';
import { SEMIS_2 } from './semis2';
import { LEDS_2 } from './leds2';
import { DISPLAYS_3 } from './modules/displays3';
import { ACTUATORS_3 } from './modules/actuators3';
import { POWER_2 } from './modules/power2';
import { SWITCHING } from './modules/switching';
import { ICS_2 } from './ics2';
import { PASSIVES_2 } from './passives2';
import { SWITCHES_2 } from './switches2';
import { MODULES_4 } from './modules/modules4';
import { IO_CHIPS } from './modules/io-chips';
import { SENSORS_WAVE6 } from './modules/sensors-wave6';
import { SENSORS_WAVE7 } from './modules/sensors-wave7';
import { SENSORS_WAVE8 } from './modules/sensors-wave8';
import { DISPLAYS_4 } from './modules/displays4';
import { COMMS_2 } from './modules/comms2';
import { INSTRUMENTS_2 } from './modules/instruments2';
import { EXTRAS } from './modules/extras';
import { MISC_2 } from './misc2';
import { RF433 } from './modules/rf433';
import { WAVE_8B } from './modules/wave8b';
import { SHIELDS } from './modules/shields';
import { BATCH_9 } from './modules/batch9';
import { BATCH_10 } from './modules/batch10';
import { BATCH_11 } from './modules/batch11';
import { BATCH_12 } from './modules/batch12';
import { BATCH_12B } from './modules/batch12b';
import { BATCH_15 } from './modules/batch15';
import { BATCH_16 } from './modules/batch16';
import { BATCH_17 } from './modules/batch17';
import { BATCH_18 } from './modules/batch18';
import { BATCH_19 } from './modules/batch19';
import { BATCH_20 } from './modules/batch20';
import { ETHERNET_PARTS } from './modules/ethernet';
import { AT_WIFI_PARTS } from './modules/at-wifi';
import { ENC28J60_PARTS } from './modules/enc28j60';
import { USB_HOST_PARTS } from './modules/usb-host';
import { CAMERA_PARTS } from './modules/cameras';
import { FLIGHT_CONTROLLERS } from './modules/flight';
import { DRONE2_PARTS } from './modules/drone2';
import { CH376_PARTS } from './modules/ch376';
import { PI_DISPLAYS } from './modules/pi-displays';
import { BLE_BEACONS } from './modules/ble-beacons';
import { I2C_SENSORS, max6675 } from './modules/sensors-i2c';
import { I2C_SENSORS_2 } from './modules/sensors-i2c2';
import { I2C_SENSORS_3, max31865 } from './modules/sensors-i2c3';
import { COMBO_BOARDS, I2C_SENSORS_4 } from './modules/sensors-i2c4';
import { ACTUATORS } from './modules/actuators';
import { ACTUATORS2 } from './modules/actuators2';
import { BUS_DEVICES } from './modules/bus-devices';
import { POWER_MODULES } from './modules/power';
import { TFTS } from './modules/tft';
import { UART_MODULES } from './modules/uart';
import { IR_PARTS } from './modules/ir';
import { RFID_PARTS } from './modules/rfid';
import { AUDIO_PARTS } from './modules/audio';
import { SENSORS3 } from './modules/sensors3';
import { STORAGE_PARTS } from './modules/sd';
import { RF_PARTS } from './modules/rf24';
import {
  batteryAA,
  batteryCoin,
  battery9v,
  batteryAA2,
  batteryLiion,
  buzzer,
  ldr,
  led,
  potentiometer,
  pushbutton,
  resistor,
  rgbLed,
  slideSwitch,
} from './basic';

export const ALL_PARTS: ComponentDef[] = [
  arduinoUno,
  arduinoNano,
  arduinoMega,
  arduinoProMini,
  arduinoLeonardo,
  arduinoMicro,
  proMicro,
  esp32DevKit,
  ...ESP32_FAMILY,
  ...ESP32_COMPOSITE,
  ...RASPBERRY_PIS,
  ...STM32_BOARDS,
  ...AVR_EXTRA,
  ...AVR_CLASSIC_PARTS,
  ...MICROBIT_PARTS,
  nanoRp2040Connect,
  ...SNAP_CIRCUITS,
  pyboard,
  ...FPGA_BOARDS,
  ...MCS51_PARTS,
  ...STM8_PARTS,
  ...API_BOARD_PARTS,
  ...STM32_BOARD_PARTS,
  raspberryPiPico,
  raspberryPiPicoMicroPython,
  raspberryPiPicoWMicroPython,
  attiny85,
  digispark,
  breadboardFull,
  breadboardHalf,
  breadboardMini,
  ...PROTOBOARDS,
  led,
  rgbLed,
  resistor,
  pushbutton,
  slideSwitch,
  potentiometer,
  buzzer,
  ldr,
  batteryAA,
  batteryAA2,
  battery9v,
  batteryLiion,
  batteryCoin,
  analog.ceramicCap,
  analog.electrolyticCap,
  analog.inductor,
  analog.diode1n4007,
  analog.diode1n4148,
  analog.diode1n5819,
  analog.zener,
  analog.bc547,
  analog.bc557,
  analog.pn2222,
  analog.n2907,
  analog.tip120,
  analog.n2n7000,
  analog.irfz44n,
  analog.irf540n,
  analog.irf9540n,
  ...SEMIS_2,
  ...LEDS_2,
  ...DISPLAYS_3,
  ...ACTUATORS_3,
  ...POWER_2,
  ...SWITCHING,
  ...ICS_2,
  ...PASSIVES_2,
  ...SWITCHES_2,
  ...MODULES_4,
  ...IO_CHIPS,
  ...SENSORS_WAVE6,
  ...SENSORS_WAVE7,
  ...SENSORS_WAVE8,
  ...DISPLAYS_4,
  ...COMMS_2,
  ...INSTRUMENTS_2,
  ...EXTRAS,
  ...MISC_2,
  ...RF433,
  ...WAVE_8B,
  ...SHIELDS,
  ...BATCH_9,
  ...BATCH_10,
  ...BATCH_11,
  ...BATCH_12,
  ...BATCH_12B,
  ...BATCH_15,
  ...BATCH_16,
  ...BATCH_17,
  ...BATCH_18,
  ...BATCH_19,
  ...BATCH_20,
  ...ETHERNET_PARTS,
  ...AT_WIFI_PARTS,
  ...ENC28J60_PARTS,
  ...USB_HOST_PARTS,
  ...CAMERA_PARTS,
  ...FLIGHT_CONTROLLERS,
  ...DRONE2_PARTS,
  ...CH376_PARTS,
  ...PI_DISPLAYS,
  ...BLE_BEACONS,
  analog.ne555,
  analog.lm358,
  analog.lm324,
  analog.lm741,
  analog.reg7805,
  analog.reg7812,
  analog.lm317,
  analog.ams1117,
  instruments.multimeter,
  instruments.powerSupply,
  instruments.functionGenerator,
  instruments.oscilloscope,
  digitalTrainer,
  analogTrainer,
  digital.logicAnalyzer,
  digital.clockModule,
  digital.sevenSegment,
  digital.ledBarGraph,
  digital.dipSwitch,
  ...LOGIC_ICS,
  ...DISPLAY_MODULES,
  ...SENSORS,
  ...SENSORS_4,
  ...SENSORS_5,
  ...SENSORS_6,
  ...I2C_SENSORS,
  ...I2C_SENSORS_2,
  ...I2C_SENSORS_3,
  max31865,
  ...I2C_SENSORS_4,
  ...COMBO_BOARDS,
  max6675,
  ...ACTUATORS,
  ...ACTUATORS2,
  ...BUS_DEVICES,
  ...POWER_MODULES,
  ...TFTS,
  ...UART_MODULES,
  ...IR_PARTS,
  ...RFID_PARTS,
  ...AUDIO_PARTS,
  ...SENSORS3,
  ...STORAGE_PARTS,
  ...RF_PARTS,
];

export const CATEGORIES = [
  'Instruments',
  'Trainer kits',
  'Microcontrollers',
  'Breadboards',
  'Basic',
  'Passive',
  'Semiconductors',
  'ICs',
  'Logic ICs (74xx)',
  'Logic ICs (CD4000)',
  'Displays',
  'Sensors',
  'Input',
  'Actuators',
  'Communication',
  'Modules',
  'Audio',
  'Storage',
  'Signal sources',
  'RC',
  'Power',
];

const registry = new Map(ALL_PARTS.map((d) => [d.type, d]));

export function getDef(type: string): ComponentDef | undefined {
  return registry.get(type);
}
