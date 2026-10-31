// Non-standard integer conversions the Arduino String class uses (not in wasi-libc).
#include <stdlib.h>
#include <string.h>

static char *reverse(char *begin, char *end) {
  char *s = begin;
  while (begin < --end) {
    char t = *begin;
    *begin++ = *end;
    *end = t;
  }
  return s;
}

char *ultoa(unsigned long value, char *out, int radix) {
  if (radix < 2 || radix > 36) {
    *out = 0;
    return out;
  }
  char *p = out;
  do {
    unsigned digit = value % radix;
    *p++ = (char)(digit < 10 ? '0' + digit : 'a' + digit - 10);
    value /= radix;
  } while (value);
  *p = 0;
  return reverse(out, p);
}

char *utoa(unsigned value, char *out, int radix) { return ultoa(value, out, radix); }

char *ltoa(long value, char *out, int radix) {
  if (value < 0 && radix == 10) {
    *out = '-';
    ultoa(-(unsigned long)value, out + 1, radix);
    return out;
  }
  return ultoa((unsigned long)value, out, radix);
}

char *itoa(int value, char *out, int radix) { return ltoa(value, out, radix); }
