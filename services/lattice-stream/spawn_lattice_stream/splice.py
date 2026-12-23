"""Joins pieces of video from different senders into one stream whose clock never jumps, without encoding again.

Everything that goes out was made by `encoder.command` with the same settings, so the pieces fit. They travel as
MPEG-TS, which FFmpeg writes with a fixed layout. A piece is one keyframe and everything up to the next one.
"""

from __future__ import annotations

from dataclasses import dataclass, field

PACKET = 188
VIDEO, AUDIO = 256, 257
TABLES = (0, 4096)  # which streams there are
CLOCK = 90_000
WRAP = 1 << 33
SAME = CLOCK // 10  # a jump smaller than this is only rounding


@dataclass
class Piece:
    first: int  # when its keyframe is shown, on the sender's clock
    frames: int = 0
    packets: list[bytes] = field(default_factory=list)

    def bytes(self) -> bytes:
        return b"".join(self.packets)


def _starts(packet: bytes) -> bool:
    return bool(packet[1] & 0x40)


def _pid(packet: bytes) -> int:
    return (packet[1] & 0x1F) << 8 | packet[2]


def _body(packet: bytes) -> int:
    """Where the content begins, after the optional field."""
    kind = packet[3] >> 4 & 3
    return PACKET if kind == 2 else 4 if kind == 1 else min(PACKET, 5 + packet[4])


def _is_keyframe(packet: bytes) -> bool:
    return packet[3] & 0x20 != 0 and packet[4] > 0 and packet[5] & 0x40 != 0


def _read(data, at: int) -> int:
    return (data[at] >> 1 & 7) << 30 | data[at + 1] << 22 | (data[at + 2] >> 1) << 15 | data[at + 3] << 7 | data[at + 4] >> 1


def _write(data: bytearray, at: int, value: int) -> None:
    data[at] = data[at] & 0xF1 | (value >> 30 & 7) << 1
    data[at + 1] = value >> 22 & 255
    data[at + 2] = (value >> 15 & 127) << 1 | 1
    data[at + 3] = value >> 7 & 255
    data[at + 4] = (value & 127) << 1 | 1


def _shown_at(packet: bytes) -> int | None:
    at = _body(packet)
    if at + 14 > PACKET or packet[at:at + 3] != b"\0\0\1" or not packet[at + 7] & 0x80:
        return None
    return _read(packet, at + 9)


class Cutter:
    """Cuts one sender's bytes into whole pieces. What comes before its first keyframe is left out."""

    def __init__(self):
        self.rest, self.piece = b"", None

    def push(self, data: bytes) -> list[Piece]:
        data, done = self.rest + data, []
        whole = len(data) - len(data) % PACKET
        self.rest = data[whole:]
        for at in range(0, whole, PACKET):
            packet = data[at:at + PACKET]
            if packet[0] != 0x47:
                raise ValueError("this is not MPEG-TS")
            pid = _pid(packet)
            if pid == VIDEO and _starts(packet) and (shown := _shown_at(packet)) is not None:
                if _is_keyframe(packet):
                    if self.piece:
                        done.append(self.piece)
                    self.piece = Piece(shown)
                if self.piece:
                    self.piece.frames += 1
            if self.piece and pid in (VIDEO, AUDIO):
                self.piece.packets.append(packet)
        return done


class Joiner:
    """Puts pieces on one clock, one after another."""

    def __init__(self, tables: bytes, fps: int):
        self.tables, self.step = tables, CLOCK // fps
        self.next = CLOCK  # where the next keyframe goes
        self.shift: int | None = None
        self.heard = 0  # the latest sound already sent
        self.counts: dict[int, int] = {}

    @property
    def seconds(self) -> float:
        return self.next / CLOCK - 1

    def join(self, piece: Piece) -> bytes:
        if self.shift is None or abs((piece.first + self.shift - self.next + WRAP // 2) % WRAP - WRAP // 2) > SAME:
            self.shift = self.next - piece.first
        out = bytearray()
        for at in range(0, len(self.tables), PACKET):
            out += self._numbered(bytearray(self.tables[at:at + PACKET]))
        skipping = True  # sound is left out until a sound begins inside this piece
        for packet in piece.packets:
            pid, packet = _pid(packet), bytearray(packet)
            if packet[3] & 0x20 and packet[4] >= 7 and packet[5] & 0x10:
                clock = packet[6] << 25 | packet[7] << 17 | packet[8] << 9 | packet[9] << 1 | packet[10] >> 7
                clock = max(0, clock + self.shift) % WRAP
                packet[6:10] = (clock >> 1).to_bytes(4, "big")
                packet[10] = packet[10] & 0x7F | (clock & 1) << 7
            if _starts(packet) and (shown := _shown_at(packet)) is not None:
                shown = (shown + self.shift) % WRAP
                if pid == AUDIO:
                    skipping = shown <= self.heard or shown > self.next + 60 * CLOCK
                    if not skipping:
                        self.heard = shown
                at = _body(packet)
                _write(packet, at + 9, shown)
                if packet[at + 7] & 0x40:
                    _write(packet, at + 14, (_read(packet, at + 14) + self.shift) % WRAP)
            if pid == AUDIO and skipping:
                continue
            out += self._numbered(packet)
        self.next = (piece.first + self.shift) % WRAP + piece.frames * self.step
        return bytes(out)

    def _numbered(self, packet: bytearray) -> bytearray:
        """Each stream counts its packets, and a receiver takes a wrong count for a loss."""
        pid = _pid(packet)
        if packet[3] & 0x10:
            self.counts[pid] = (self.counts.get(pid, 15) + 1) % 16
        packet[3] = packet[3] & 0xF0 | self.counts.get(pid, 0)
        return packet


def tables(data: bytes) -> bytes:
    """The two packets that say which streams there are. The same for everything `encoder` makes."""
    found: dict[int, bytes] = {}
    for at in range(0, len(data) - PACKET + 1, PACKET):
        found.setdefault(_pid(data[at:at + PACKET]), data[at:at + PACKET])
        if all(pid in found for pid in TABLES):
            return b"".join(found[pid] for pid in TABLES)
    raise ValueError("this is not MPEG-TS from FFmpeg")
