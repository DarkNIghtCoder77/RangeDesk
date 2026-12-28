"""Independent reference for the standard and large loopback fixtures."""
import argparse
from hashlib import sha256

parser = argparse.ArgumentParser()
parser.add_argument("--large", action="store_true", help="hash the 128 MiB speed fixture")
size_mib = 128 if parser.parse_args().large else 32
h = sha256()
for block in range(size_mib * 16):
    start = block << 16
    h.update(bytes((31*i + i//251 + block) & 255 for i in range(start,start+65536)))
print(h.hexdigest())
