"""The pinned connection uses the resolver's preferred address, not a sorted one."""
import socket
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx

from spawn_clipper import importer
from spawn_clipper.importer import pinned_target, resolve_public
from spawn_clipper.policy import PolicyError

IPV4 = "93.184.215.14"
IPV6 = "2606:2800:21f:cb07:6820:80da:af6b:8b2c"


def answers(*addresses):
    # getaddrinfo order is the RFC 6724 destination preference of this host.
    return [
        (socket.AF_INET6, socket.SOCK_STREAM, 6, "", (address, 443, 0, 0))
        if ":" in address
        else (socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 443))
        for address in addresses
    ]


class ResolverOrderTest(unittest.TestCase):
    def test_connects_to_the_first_address_the_resolver_prefers(self):
        cases = (
            ((IPV4, IPV6), f"https://{IPV4}/v.mp4?sig=a"),
            ((IPV6, IPV4), f"https://[{IPV6}]/v.mp4?sig=a"),
        )
        for order, expected in cases:
            with self.subTest(order=order), mock.patch("socket.getaddrinfo", return_value=answers(*order)):
                self.assertEqual(pinned_target("https://media.example.com/v.mp4?sig=a"), (expected, "media.example.com"))

    def test_keeps_order_and_drops_repeated_answers(self):
        repeated = answers(IPV4, IPV6, IPV4, IPV6)
        with mock.patch("socket.getaddrinfo", return_value=repeated):
            self.assertEqual(resolve_public("media.example.com"), [IPV4, IPV6])

    def test_direct_fetch_falls_back_to_the_next_pinned_address(self):
        # Pinning must not discard the rest of the resolver's answer: an
        # ordinary HTTP client tries the next address when the first
        # refuses the connection, so a host whose preferred address is
        # down but whose second address serves must still import. Only a
        # connect failure falls back; the request never reached a server.
        ok_response = mock.MagicMock(status_code=200, headers={})
        ok_response.iter_bytes.return_value = [b"video-bytes"]
        with (
            tempfile.TemporaryDirectory() as tmpdir,
            mock.patch.object(importer, "resolve_public", return_value=[IPV4, IPV6]),
            mock.patch.object(
                httpx.Client,
                "send",
                side_effect=[httpx.ConnectError("connection refused"), ok_response],
            ) as send,
        ):
            dest = Path(tmpdir) / "out.mp4"
            result = importer._fetch_direct("https://media.example.com/v.mp4", dest)
            self.assertEqual(result, dest)
            self.assertEqual(dest.read_bytes(), b"video-bytes")
            self.assertEqual(send.call_count, 2)
            targets = [call.args[0].url.host for call in send.call_args_list]
            self.assertEqual(targets, [IPV4, IPV6])

    def test_put_file_falls_back_to_the_next_pinned_address(self):
        # The upload PUT is the same pinned connection: a connect failure
        # means no bytes reached a server, so the next checked address
        # may be tried with a fresh body stream.
        ok_response = mock.MagicMock(status_code=200)
        with (
            tempfile.TemporaryDirectory() as tmpdir,
            mock.patch.object(importer, "resolve_public", return_value=[IPV4, IPV6]),
            mock.patch.object(
                httpx.Client,
                "send",
                side_effect=[httpx.ConnectTimeout("connect timed out"), ok_response],
            ) as send,
        ):
            path = Path(tmpdir) / "out.mp4"
            path.write_bytes(b"video-bytes")
            importer._put_file("https://media.example.com/out.mp4?sig=a", path, path.stat().st_size)
            self.assertEqual(send.call_count, 2)
            targets = [call.args[0].url.host for call in send.call_args_list]
            self.assertEqual(targets, [IPV4, IPV6])

    def test_every_answer_is_still_checked(self):
        for order in ((IPV4, "10.0.0.5"), ("10.0.0.5", IPV4), (IPV6, "::1")):
            with self.subTest(order=order), mock.patch("socket.getaddrinfo", return_value=answers(*order)):
                with self.assertRaises(PolicyError) as caught:
                    pinned_target("https://media.example.com/v.mp4")
                self.assertEqual(caught.exception.code, "IMPORT_URL_PRIVATE")


if __name__ == "__main__":
    unittest.main()
