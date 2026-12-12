"""用 Python 标准库生成扩展图标 PNG（无需第三方依赖）。
运行：python make_icons.py
"""
import struct
import zlib

BLUE = (34, 158, 217, 255)   # #229ED9 Telegram 蓝
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)
CENTER = (0.5, 0.5)
RADIUS = 0.48

# 纸飞机多边形（归一化坐标，机头朝右）
PLANE = [(0.95, 0.50), (0.08, 0.10), (0.33, 0.50), (0.08, 0.90)]


def in_poly(x, y, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def pixel(x, y, size):
    nx = (x + 0.5) / size
    ny = (y + 0.5) / size
    dx, dy = nx - CENTER[0], ny - CENTER[1]
    if dx * dx + dy * dy > RADIUS * RADIUS:
        return CLEAR
    if in_poly(nx, ny, PLANE):
        return WHITE
    return BLUE


def write_png(path, size):
    raw = bytearray()
    for y in range(size):
        raw.append(0)  # PNG filter: none
        for x in range(size):
            raw.extend(pixel(x, y, size))

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data +
                struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)
    print('generated', path)


if __name__ == '__main__':
    for s in (16, 48, 128):
        write_png('icon%d.png' % s, s)
