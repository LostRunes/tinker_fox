/** Wire palette; number keys 1–9 and 0 pick colours in order. */
export const WIRE_COLORS = [
  { name: 'Green', color: '#2e9e44' },
  { name: 'Red', color: '#d32f2f' },
  { name: 'Black', color: '#222222' },
  { name: 'Blue', color: '#1e63c4' },
  { name: 'Yellow', color: '#f2c218' },
  { name: 'Orange', color: '#f57c00' },
  { name: 'Purple', color: '#8e44ad' },
  { name: 'White', color: '#f4f4f4' },
  { name: 'Brown', color: '#8d6e63' },
  { name: 'Grey', color: '#9e9e9e' },
];

/** Default colour by what the wire starts on: red power, black ground, green signal. */
export function autoWireColor(pin: string) {
  const id = pin.toUpperCase();
  if (id.startsWith('GND') || id === '-' || id === 'COM' || /^[TB]N\./.test(id)) return '#222222';
  if (/^(5V|3\.3V|VIN|VCC|V\+|\+|[TB]P\.)/.test(id)) return '#d32f2f';
  return '#2e9e44';
}
