"""Pack screen RAM, colour RAM, used glyphs and sprite bytes for the browser.

Usage: python3 graphics/pack-playfield.py GAMEPLAY_RAM_DUMP CHARGEN_ROM
Take a 64 KiB RAM dump at $3230, immediately before the first round starts.
The ROM is used for extraction only.
"""
from pathlib import Path
import sys

ram = Path(sys.argv[1]).read_bytes()
rom = Path(sys.argv[2]).read_bytes()
if len(ram) != 65536 or len(rom) < 2048:
    raise ValueError("Expected a 64 KiB C64 gameplay dump and uppercase character data")

screen = ram[0x0400:0x07e8]
colors = bytes(color & 15 for color in ram[0xd800:0xdbe8])
# Include the countdown glyph and the replacement face glyphs from the IRQ.
used = set(screen) | {58, 0xFC, 0xFE, 0xAD, 0xEC, 0xFB, 0xD1}
glyphs = b''.join(rom[code*8:code*8+8] if code in used else bytes(8) for code in range(256))
sprite = b''.join(ram[start:start+63] for start in (832,896,704))
Path('public/c64-scene.bin').write_bytes(screen+colors+glyphs+sprite)
