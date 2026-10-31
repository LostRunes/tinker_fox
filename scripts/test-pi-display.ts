// Raspberry Pi screens: pygame drawing on an HDMI display (checked in the framebuffer), touch events, the DSI
// 7" display, and the error with no screen.
import { check, circuit, finish, measure } from './testkit';

type Result = Awaited<ReturnType<typeof measure>>;
const lines = (r: Result) => r.serial().split('\n').map((l) => l.trim()).filter(Boolean);
/** Pixel of the part's (downscaled) picture at screen coordinates, as "r,g,b". */
const px = (r: Result, id: string, x: number, y: number, screenW: number) => {
  const v = r.view(id) as { w: number; h: number; rgb: Uint8Array } | undefined;
  if (!v) return 'no view';
  const k = screenW / v.w;
  const i = (Math.floor(y / k) * v.w + Math.floor(x / k)) * 3;
  return `${v.rgb[i]},${v.rgb[i + 1]},${v.rgb[i + 2]}`;
};

const DRAW = `import pygame
pygame.init()
screen = pygame.display.set_mode((0, 0))
info = pygame.display.Info()
print("size", info.current_w, info.current_h)
screen.fill((0, 0, 255))
pygame.draw.rect(screen, (255, 0, 0), (100, 100, 200, 100))
pygame.draw.circle(screen, "green", (600, 240), 50)
font = pygame.font.Font(None, 32)
screen.blit(font.render("Hi", True, (255, 255, 255)), (10, 10))
pygame.display.flip()
for e in pygame.event.get():
    if e.type == pygame.MOUSEBUTTONDOWN:
        print("tap", e.pos[0], e.pos[1])
`;

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pi', 'rpi-4b');
        add('lcd', 'hdmi-touch-display', { size: '5', tap: 'down,150,150,1' });
        wire('lcd:HDMI', 'pi:HDMI');
      },
      { pi: DRAW },
    ),
    1,
  );
  const out = lines(r);
  check('HDMI display: pygame sees 800×480', out[0] ?? '', 'size 800 480');
  check('HDMI display: background blue', px(r, 'lcd', 700, 400, 800), '0,0,255');
  check('HDMI display: red rectangle', px(r, 'lcd', 200, 150, 800), '255,0,0');
  check('HDMI display: green circle', px(r, 'lcd', 600, 240, 800), '0,255,0');
  const v = r.view('lcd') as { w: number; rgb: Uint8Array };
  // Text at (10, 10), 4× scale: some white pixels in its 48×32 box.
  let white = 0;
  for (let y = 10; y < 42; y += 2) for (let x = 10; x < 58; x += 2) if (px(r, 'lcd', x, y, 800) === '255,255,255') white++;
  check('HDMI display: font text drawn', white > 10 ? 'text' : String(white), 'text');
  check('HDMI display: a tap arrives as MOUSEBUTTONDOWN at screen coordinates', out.find((l) => l.startsWith('tap')) ?? out.join('|'), 'tap 150 150');
  check('HDMI display: view is downscaled to ≤ 320 px', v.w <= 320 ? 'ok' : String(v.w), 'ok');
}

{
  const r = await measure(
    circuit(
      (add, wire) => {
        add('pi', 'rpi-4b');
        add('lcd', 'rpi-7in-display');
        wire('lcd:DSI', 'pi:DSI');
      },
      { pi: `import pygame\nscreen = pygame.display.set_mode((0, 0))\nprint("size", *screen.get_size())\nscreen.fill("yellow")\npygame.display.flip()\n` },
    ),
    1,
  );
  check('DSI 7" display: picked without HDMI, 800×480', lines(r)[0] ?? '', 'size 800 480');
  check('DSI 7" display: filled yellow', px(r, 'lcd', 400, 240, 800), '255,255,0');
}

{
  const r = await measure(circuit((add) => add('pi', 'rpi-4b'), { pi: `import pygame\ntry:\n    pygame.display.set_mode((640, 480))\nexcept pygame.error as e:\n    print("error", str(e).split(":")[0])\n` }), 1);
  check('No screen wired: pygame.error', lines(r)[0] ?? '', 'error No available video device');
}

finish('pi display');
