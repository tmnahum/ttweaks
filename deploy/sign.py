from argparse import ArgumentParser
from pathlib import Path
from struct import pack
from hashlib import sha256
from cryptography.hazmat.primitives import serialization as ser, hashes
from cryptography.hazmat.primitives.asymmetric import rsa, padding

parser = ArgumentParser()
parser.add_argument('project', nargs='?', choices=['ttweaks', 'ttweaks-test'], default='ttweaks')
keyfile = Path.home()/'.local/share'/parser.parse_args().project/'signing.pem'
keyfile.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
if not keyfile.exists():
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    with keyfile.open('xb') as f:
        keyfile.chmod(0o600)
        f.write(key.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()))
key = ser.load_pem_private_key(keyfile.read_bytes(), None)
pub = key.public_key().public_bytes(ser.Encoding.DER, ser.PublicFormat.SubjectPublicKeyInfo)

# CRX3 uses length-delimited protobuf fields.
def varint(n):
    return bytes([n]) if n < 128 else bytes([128 | (n & 127)]) + varint(n >> 7)
def field(number, data):
    return varint(number * 8 + 2) + varint(len(data)) + data

archive = Path('ttweaks.zip').read_bytes()
signed = field(1, sha256(pub).digest()[:16])
message = b'CRX3 SignedData\0' + pack('<I', len(signed)) + signed + archive
signature = key.sign(message, padding.PKCS1v15(), hashes.SHA256())
key.public_key().verify(signature, message, padding.PKCS1v15(), hashes.SHA256())
header = field(2, field(1, pub) + field(2, signature)) + field(10000, signed)
Path('ttweaks.crx').write_bytes(pack('<4sII', b'Cr24', 3, len(header)) + header + archive)
