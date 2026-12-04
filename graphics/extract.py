"""Extract PETSCII pixels and the VIC sprite bytes from the original BASIC listing.

Usage: python3 graphics/extract.py STROKES2.bas.txt chargen.bin
Requires the uppercase/graphics C64 character set at the start of chargen.bin.
"""
from pathlib import Path
import re
import sys

src = Path(sys.argv[1]).read_text().splitlines()
rom = Path(sys.argv[2]).read_bytes()
if len(rom) < 2048:
    raise ValueError("The C64 character ROM needs at least 2048 bytes")

COLORS = {
    0x90:0, 0x05:1, 0x1C:2, 0x9F:3, 0x9C:4, 0x1E:5, 0x1F:6, 0x9E:7,
    0x81:8, 0x95:9, 0x96:10, 0x97:11, 0x98:12, 0x99:13, 0x9A:14, 0x9B:15,
}

def draw_listing(numbers, initial_color=1):
    screen = [(32,1)] * 1000
    x = y = 0
    color = initial_color
    reverse = False

    def put(c):
        nonlocal x, y, color, reverse
        if c in COLORS:
            color = COLORS[c]
        elif c in (0x12, 0x92):
            reverse = c == 0x12
        elif c in (0x13, 0x93):
            x = y = 0
        elif c == 0x11:
            y = min(24,y+1)
        elif c == 0x91:
            y = max(0,y-1)
        elif c == 0x1D:
            x += 1
        elif c == 0x9D:
            if x:
                x -= 1
            elif y:
                y -= 1
                x = 39
        elif c == 13:
            x,y,reverse = 0,min(24,y+1),False
        elif c >= 32:
            offset = (0 if c<64 else 64 if c<96 else 32 if c<128 else 64 if c<192 else 128)
            screen[y*40+x] = ((c-offset)%128+128*reverse,color)
            x += 1
        if x >= 40:
            x = 0
            y = min(24,y+1)

    for line in src:
        match = re.match(r'(\d+) PRINT(.*)',line)
        if not match or int(match[1]) not in numbers:
            continue
        body = match[2]
        if int(match[1]) == 130:
            body = body.split(';',1)[0]+';'
        for literal, command, value in re.findall(r'"([^"]*)"?|(SPC|TAB)\((\d+)\)',body):
            if command:
                n = int(value)
                for _ in range(n if command=='SPC' else (n-x)%40):
                    put(0x1D)
            else:
                for token in re.findall(r'\{\$[0-9A-F]{2}\}|.',literal):
                    put(int(token[2:4],16) if len(token)>1 else ord(token))
        if not body.endswith(';'):
            put(13)
    return screen

def pixels(screen, start_row=0, rows=25):
    output = bytearray(320*8*rows)
    for n,(code,color) in enumerate(screen[start_row*40:(start_row+rows)*40]):
        row,col = divmod(n,40)
        for j,bits in enumerate(rom[code*8:code*8+8]):
            offset = (row*8+j)*320 + col*8
            for k in range(8):
                if bits & (128>>k):
                    output[offset+k] = color
    return output

sprites = bytearray()
for line in src:
    match = re.fullmatch(r'(\d+) DATA(.*)',line)
    if match and 580 <= int(match[1]) <= 900:
        sprites.extend(map(int,match[2].split(',')))
if len(sprites)!=189:
    raise ValueError("Expected three 63-byte C64 sprites")

scene = draw_listing({*range(250,441,10),1150,1160,1170})
for row in range(2,18):
    for col in range(14,22):
        scene[row*40+col] = (scene[row*40+col][0],10)
scene[959] = (75,3) # POKE 1983,75 and POKE 56255,3.
Path('public/c64-scene.bin').write_bytes(pixels(scene)+sprites)

title = draw_listing({*range(140,181,10)}, initial_color=10)
Path('public/c64-title.bin').write_bytes(pixels(title,0,5))
