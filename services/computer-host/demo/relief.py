"""Draws a shaded relief map, one row after the other, and can be stopped at any row.
It looks at /workspace/season before each row, so a copy of this computer can go another way.

The finished rows go to /workspace, SAVE at a time. What was drawn since then is in memory alone.
Only Python's standard library is used. The same seed always gives the same picture.
"""
import hashlib, math, os, struct, sys, zlib

W, H, FINE, SEED, SAVE = 1280, 720, 3, 21, 16
FOLDER = sys.argv[1] if len(sys.argv) > 1 else "/workspace"
PART, MAP, SEASON = (os.path.join(FOLDER, name) for name in ("relief.part", "relief.png", "season"))
MASK = 0xFFFFFFFF


def corner(x, y):
    n = (x * 374761393 + y * 668265263 + SEED * 1274126177) & MASK
    n = ((n ^ (n >> 13)) * 1274126177) & MASK
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


corners = {}


def noise(x, y):
    i, j = math.floor(x), math.floor(y)
    u, v = x - i, y - j
    u, v = u * u * u * (u * (u * 6 - 15) + 10), v * v * v * (v * (v * 6 - 15) + 10)
    four = corners.get((i, j))
    if four is None:
        four = corners[(i, j)] = (corner(i, j), corner(i + 1, j), corner(i, j + 1), corner(i + 1, j + 1))
    a, b, c, d = four
    top, low = a + (b - a) * u, c + (d - c) * u
    return top + (low - top) * v


def height(px, py):
    x, y = px / (200.0 * FINE), py / (200.0 * FINE)
    wx, wy = noise(x * 0.9 + 9.2, y * 0.9 + 1.7) - 0.5, noise(x * 0.9 + 3.1, y * 0.9 + 7.3) - 0.5
    x, y = x + wx * 0.8, y + wy * 0.8
    land = noise(x * 0.55 + 20, y * 0.55 + 20)
    total, size, gain, before = 0.0, 1.0, 0.5, 1.0
    for _ in range(7):
        ridge = 1.0 - abs(2.0 * noise(x * size, y * size) - 1.0)
        ridge *= ridge
        total += ridge * gain * before
        before, size, gain = ridge, size * 2.03, gain * 0.52
    return land * 0.75 + total * 0.62 - 0.28


TINTS = {
    "summer": [(-0.30, (6, 26, 40)), (0.10, (10, 60, 78)), (0.199, (28, 116, 122)), (0.20, (58, 104, 74)), (0.34, (104, 140, 84)),
               (0.47, (172, 164, 104)), (0.60, (160, 116, 78)), (0.74, (136, 104, 92)), (0.84, (214, 212, 208)), (1.40, (255, 255, 255))],
    "winter": [(-0.30, (70, 104, 140)), (0.10, (118, 156, 188)), (0.199, (176, 208, 228)), (0.20, (166, 180, 196)), (0.34, (206, 216, 228)),
               (0.47, (228, 234, 242)), (0.60, (196, 202, 220)), (0.74, (168, 172, 200)), (0.84, (246, 248, 252)), (1.40, (255, 255, 255))],
}
season = "summer"


def tint(h):
    tints = TINTS[season]
    h = min(max(h, tints[0][0]), tints[-1][0])
    for (low, a), (high, b) in zip(tints, tints[1:]):
        if h <= high:
            t = (h - low) / (high - low)
            return [a[i] + (b[i] - a[i]) * t for i in range(3)]


def fine_row(y, heights, above):
    """One row of FINE times as many dots as the picture has."""
    out = []
    for x in range(W * FINE):
        h = heights[x + 1]
        color = tint(h)
        if h > 0.20:
            dx, dy = (heights[x + 2] - heights[x]) * 40.0 * FINE, (h - above[x + 1]) * 80.0 * FINE
            light = (dx * 0.55 + dy * 0.62 + 0.72) / math.sqrt(dx * dx + dy * dy + 1.0)
            light = 0.34 + 0.95 * max(0.0, light)
            light *= 0.72 if abs((h * 16.0) % 1.0 - 0.5) > 0.475 else 1.0
        else:
            light = 1.35 if h > 0.19 else 0.92 + 0.10 * noise(x / (12.0 * FINE), y / (4.0 * FINE))
        out.append([color[0] * light, color[1] * light, color[2] * light])
    return out


def heights_of(y):
    return [height(x - 1, y) for x in range(W * FINE + 2)]


def row(y, above):
    """One row of the picture: every dot is the mean of FINE x FINE."""
    sums = [0.0] * (W * 3)
    for fine in range(FINE):
        heights = heights_of(y * FINE + fine)
        for x, (r, g, b) in enumerate(fine_row(y * FINE + fine, heights, above)):
            at = x // FINE * 3
            sums[at] += min(r, 255.0)
            sums[at + 1] += min(g, 255.0)
            sums[at + 2] += min(b, 255.0)
        above = heights
    return bytes(int(one / (FINE * FINE)) for one in sums), above


def png(rows):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    raw = b"".join(b"\0" + one for one in rows)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def look():
    try:
        with open(SEASON) as one:
            said = one.read().strip()
        return said if said in TINTS else "summer"
    except OSError:
        return "summer"


def main():
    global season
    rows, turned = [], []
    if os.path.exists(PART):
        with open(PART, "rb") as part:
            data = part.read()
        rows = [data[i:i + W * 3] for i in range(0, len(data) - len(data) % (W * 3), W * 3)]
    secret = os.urandom(32)  # in memory alone: it is written nowhere, and only its hash is shown
    token = lambda: hashlib.sha256(secret).hexdigest()[:12]
    saved = len(rows)
    print(f"start row {saved} of {H} pid {os.getpid()} memory {token()}", flush=True)
    above = heights_of(saved * FINE - 1)
    with open(PART, "ab") as part:
        part.truncate(saved * W * 3)
        for y in range(saved, H):
            now = look()
            if now != season:
                season = now
                turned.append(f"{season}:{y}")
                print(f"season {season} from row {y}", flush=True)
            drawn, above = row(y, above)
            rows.append(drawn)
            if (y + 1) % SAVE == 0 or y + 1 == H:
                part.write(b"".join(rows[saved:]))
                part.flush()
                os.fsync(part.fileno())
                saved = len(rows)
            print(f"row {y + 1} saved {saved} memory {token()}", flush=True)
    picture = png(rows)
    with open(MAP + ".new", "wb") as out:
        out.write(picture)
    os.replace(MAP + ".new", MAP)
    print(f"done {W}x{H} pixels {hashlib.sha256(b''.join(rows)).hexdigest()} {','.join(turned) or 'summer'}", flush=True)


main()
