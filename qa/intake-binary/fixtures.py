"""Generate a legible synthetic PDF receipt and a camera-style raster fixture."""
from pathlib import Path

content = b"BT /F1 20 Tf 26 180 Td (CEDAR DEPOT - RECEIPT) Tj 0 -36 Td /F1 12 Tf (Receipt A-104: 2 filter packs) Tj 0 -24 Td (Total: USD 24.00) Tj ET"
objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 220] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
]
document = b"%PDF-1.4\n"
offsets = []
for index, value in enumerate(objects, 1):
    offsets.append(len(document))
    document += f"{index} 0 obj\n".encode() + value + b"\nendobj\n"
xref = len(document)
document += b"xref\n0 6\n0000000000 65535 f \n"
document += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
document += f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
Path("cedar-A104.pdf").write_bytes(document)

width, height = 400, 280
pixels = bytearray()
for y in range(height):
    for x in range(width):
        left = 76 + y // 18
        paper = 25 < y < 253 and left < x < left + 232
        ink = paper and ((52 <= y <= 58 and left+24 < x < left+183) or
                        (90 < y < 208 and y % 23 < 4 and left+25 < x < left+215-(y%37)))
        level = (64 if ink else 220 if paper else 75) + (x+y)%13
        pixels.extend((level, max(0, level-5), max(0, level-11)))
Path("camera.ppm").write_bytes(f"P6\n{width} {height}\n255\n".encode() + pixels)
