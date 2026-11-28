"""Regenerate the shareable QR Code from dashboard/share-url.txt."""

from pathlib import Path

import qrcode


DASHBOARD = Path(__file__).resolve().parents[1] / "dashboard"


if __name__ == "__main__":
    url = (DASHBOARD / "share-url.txt").read_text(encoding="utf-8").strip()
    code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=12, border=4)
    code.add_data(url)
    code.make(fit=True)
    code.make_image(fill_color="black", back_color="white").save(DASHBOARD / "share-qr.png")
