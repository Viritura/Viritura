import unittest

from transcribe import decode_abc


class DecodeTests(unittest.TestCase):
    def test_retains_fallback_text_but_removes_control_tokens(self):
        class Tokenizer:
            all_special_tokens = ["<|begin_of_abc|>", "<|end_of_abc|>", "<0x4A>", "<0xC3>"]

            def decode(self, tokens, skip_special_tokens):
                if skip_special_tokens:
                    raise AssertionError("Byte-fallback tokens must not be discarded")
                return "<|begin_of_abc|>T:José\nJ<|end_of_abc|>"

        self.assertEqual(decode_abc(Tokenizer(), [1, 2]), "T:José\nJ")


if __name__ == "__main__":
    unittest.main()
