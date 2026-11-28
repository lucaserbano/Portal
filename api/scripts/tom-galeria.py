# Fotos da galeria no vermelho do πύλη (#FF0006): máx. 1600 px, WebP.
# Cada matiz da família quente/rosa (até ~45° do vermelho) é trazido quase todo para o vermelho;
# de 45° a 80° o efeito diminui aos poucos; verdes, azuis e amarelos ficam como estão.
#
# Uso: python3 api/scripts/tom-galeria.py <pasta de referências> <saída> [manifest atual]
# Com o manifest atual, cada foto já publicada mantém o número (pyle-23 é a do login e do widget)
# e só as fotos novas da pasta ganham números novos, no fim. A saída traz só as fotos novas e o manifest completo.
import sys, os, json
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
old = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else []
VIBE = {'cosmos_470762718', 'cosmos_478350059', 'cosmos_817524502', 'cosmos_824229850', 'cosmos_947267813', 'cosmos_1423997005'}
U = 256 / 360
TARGET = 358.6 * U
def circ(a, b):
    d = (b - a) % 256
    return d - 256 if d >= 128 else d
lut = []
for h in range(256):
    d = circ(TARGET, h)
    a = abs(d) / U
    k = 1.0 if a <= 45 else max(0.0, 1 - (a - 45) / 35)
    lut.append(int(round(TARGET + d * (1 - 0.85 * k))) % 256)
known = {p['src'] for p in old if 'src' in p}
manifest = list(old)
n = len(old)
for name in sorted(f for f in os.listdir(src) if f.endswith('.webp')):
    key = os.path.splitext(name)[0]
    if key in known:
        continue
    n += 1
    im = Image.open(os.path.join(src, name)).convert('RGB')
    im.thumbnail((1600, 1600), Image.LANCZOS)
    H, S_, V = im.convert('HSV').split()
    im = Image.merge('HSV', (H.point(lut), S_, V)).convert('RGB')
    fn = f'pyle-{n:02d}.webp'
    im.save(os.path.join(out, fn), 'WEBP', quality=82, method=6)
    manifest.append({'file': fn, 'src': key, 'w': im.width, 'h': im.height, 'vibe': key in VIBE})
    print(fn, key)
json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w'), indent=1, ensure_ascii=False)
