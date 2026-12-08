"""
Builds src/renderer/public/images/shiny-reference/: PokeAPI's official artwork and official shiny
artwork of each species (national dex 1-809), as `<dex>.webp` and `<dex>-shiny.webp`, both cropped
to the normal picture's box. core/shiny/reference.ts moves the shiny's colours onto the overlay's
1280 px art (which is the same official artwork), and core/shiny/shinyArt.ts falls back to the
recolour where there's no pair here or the art is a different drawing.

A species is left out when PokeAPI's shiny artwork isn't the same drawing as its normal artwork
(their silhouettes overlap under 97%): for some newer species the shiny is a different render.

Usage (Python 3 with Pillow and NumPy; downloads about 1,600 PNGs from raw.githubusercontent.com
the first time, cached in --cache, which is gitignored by default):

    python tools/shiny/build-shiny-reference.py [--cache <folder>] [--last <dex>]
"""
import argparse, os, urllib.request
import concurrent.futures as cf
from collections import Counter

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'src', 'renderer', 'public', 'images', 'shiny-reference')
ARTWORK = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/'


def artwork(cache, dex, shiny):
    path = os.path.join(cache, f'{dex}{"s" if shiny else ""}.png')
    if not os.path.exists(path):
        try:
            with urllib.request.urlopen(ARTWORK + ('shiny/' if shiny else '') + f'{dex}.png', timeout=60) as r:
                data = r.read()
        except Exception:
            return None
        with open(path, 'wb') as f:
            f.write(data)
    try:
        return Image.open(path).convert('RGBA')
    except Exception:
        return None


def build(dex, cache):
    normal, shiny = artwork(cache, dex, False), artwork(cache, dex, True)
    if normal is None or shiny is None:
        return 'no artwork'
    a = np.asarray(normal)[..., 3] > 128
    b = np.asarray(shiny)[..., 3] > 128
    if a.shape != b.shape or (a & b).sum() / max(1, (a | b).sum()) < 0.97:
        return 'shiny is a different drawing'
    box = normal.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
    normal.crop(box).save(os.path.join(OUT, f'{dex}.webp'), 'WEBP', quality=92, method=4)
    shiny.crop(box).save(os.path.join(OUT, f'{dex}-shiny.webp'), 'WEBP', quality=92, method=4)
    return 'ok'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', default=os.path.join(ROOT, 'tools', 'shiny', '.cache'))
    parser.add_argument('--last', type=int, default=809)
    args = parser.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    dexes = range(1, args.last + 1)
    with cf.ThreadPoolExecutor(16) as pool:
        results = dict(zip(dexes, pool.map(lambda d: build(d, args.cache), dexes)))
    print(Counter(results.values()))
    for dex, r in results.items():
        if r != 'ok':
            print(f'  {dex}: {r}')


if __name__ == '__main__':
    main()
