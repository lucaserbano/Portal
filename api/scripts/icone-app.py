# Ícone do Πύλη: fundo preto, portal (A com porta) vermelho em relevo, com luz em cima e sombra embaixo
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops
N = 1024
def lerp(a, b, t): return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
def vgrad(stops):
    g = Image.new('RGB', (1, N))
    for y in range(N):
        t = y / (N - 1)
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if t0 <= t <= t1:
                g.putpixel((0, y), lerp(c0, c1, (t - t0) / (t1 - t0))); break
    return g.resize((N, N))
def mask_of(dx=0, dy=0):
    k = 4; s = N * k / 512 * 3.56; ox = (N * k - 92 * s) / 2 - 4 * s; oy = (N * k - 90 * s) / 2 - 4 * s
    pts = [(4, 94), (41, 94), (41, 56), (59, 56), (59, 94), (96, 94), (50, 4)]
    m = Image.new('L', (N * k, N * k), 0)
    ImageDraw.Draw(m).polygon([(ox + x * s + dx * k, oy + y * s + dy * k) for x, y in pts], fill=255)
    return m.resize((N, N), Image.LANCZOS)
M = mask_of()
# fundo: preto com um pouco de luz no alto
bg = vgrad([(0, (40, 38, 38)), (0.45, (16, 15, 15)), (1, (4, 4, 4))])
glow = Image.new('L', (N, N), 0)
ImageDraw.Draw(glow).ellipse((-N * 0.2, -N * 0.75, N * 1.2, N * 0.35), fill=60)
glow = glow.filter(ImageFilter.GaussianBlur(N * 0.08))
bg = Image.composite(Image.new('RGB', (N, N), (90, 86, 86)), bg, glow)
# sombra do portal sobre o fundo
sh = mask_of(0, 22).filter(ImageFilter.GaussianBlur(26)).point(lambda v: int(v * 0.75))
bg = Image.composite(Image.new('RGB', (N, N), (0, 0, 0)), bg, sh)
# brilho vermelho que o portal joga no fundo (luz própria, bem leve)
halo = M.filter(ImageFilter.GaussianBlur(60)).point(lambda v: int(v * 0.22))
bg = Image.composite(Image.new('RGB', (N, N), (255, 0, 6)), bg, halo)
# o portal: vermelho com degradê vertical
red = vgrad([(0, (255, 70, 60)), (0.35, (255, 0, 6)), (1, (150, 0, 4))])
out = Image.composite(red, bg, M)
# chanfro: luz nas bordas de cima, sombra nas de baixo (só dentro do portal)
top_edge = ImageChops.subtract(M, mask_of(0, 9)).filter(ImageFilter.GaussianBlur(4))
bot_edge = ImageChops.subtract(M, mask_of(0, -9)).filter(ImageFilter.GaussianBlur(5))
top_edge = ImageChops.multiply(top_edge, M).point(lambda v: int(v * 0.75))
bot_edge = ImageChops.multiply(bot_edge, M).point(lambda v: int(v * 0.55))
out = Image.composite(Image.new('RGB', (N, N), (255, 215, 205)), out, top_edge)
out = Image.composite(Image.new('RGB', (N, N), (60, 0, 0)), out, bot_edge)
# reflexo suave no alto do portal
spec = Image.new('L', (N, N), 0)
ImageDraw.Draw(spec).ellipse((N * 0.3, N * 0.1, N * 0.7, N * 0.5), fill=70)
spec = ImageChops.multiply(spec.filter(ImageFilter.GaussianBlur(N * 0.06)), M)
out = Image.composite(Image.new('RGB', (N, N), (255, 255, 255)), out, spec)
dest = sys.argv[1]
out.save(f'{dest}/icon-1024.png')
for name, s in [('apple-touch-icon', 180), ('icon-192', 192), ('icon-512', 512)]:
    out.resize((s, s), Image.LANCZOS).save(f'{dest}/{name}.png', optimize=True)
