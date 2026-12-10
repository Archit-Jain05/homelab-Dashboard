"""Run: python3 -m unittest test_homelab_dash   (no root needed)."""
import importlib.machinery, importlib.util, os, unittest
from unittest import mock

loader = importlib.machinery.SourceFileLoader("homelab_dash", os.path.join(os.path.dirname(os.path.abspath(__file__)), "homelab-dash"))
hd = importlib.util.module_from_spec(importlib.util.spec_from_loader("homelab_dash", loader))
loader.exec_module(hd)
SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"   # RFC 6238 test secret "12345678901234567890"


class Totp(unittest.TestCase):
    def test_rfc_6238_vectors(self):   # same digits as web/lib/server/totp.test.ts
        self.assertEqual(hd.totp(SECRET, 59 // 30), "287082")
        self.assertEqual(hd.totp(SECRET, 1111111109 // 30), "081804")
        self.assertEqual(hd.totp(SECRET, 1234567890 // 30), "005924")

    def test_a_step_either_side_is_accepted(self):
        now = 1234567890
        self.assertTrue(hd.code_ok(SECRET, hd.totp(SECRET, now // 30 - 1), now))
        self.assertFalse(hd.code_ok(SECRET, hd.totp(SECRET, now // 30 - 2), now))

    def test_backup_codes_hash_like_the_web_app(self):
        self.assertEqual(hd.backup_hash("A1B2C-3D4E5"), hd.backup_hash("a1b2c3d4e5"))

    def test_a_new_password_keeps_the_authenticator(self):
        saved = {}
        with mock.patch.object(hd, "load", lambda: {"hash": "old", "totp": SECRET, "backup": ["x"]}), \
             mock.patch.object(hd, "save", saved.update), mock.patch.object(hd.getpass, "getpass", lambda _: "a long password"):
            hd.set_password()
        self.assertEqual((saved["totp"], saved["backup"]), (SECRET, ["x"]))
        self.assertNotEqual(saved["hash"], "old")
