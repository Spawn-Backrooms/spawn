import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const ascii = (text: string) => [...new TextEncoder().encode(text)];
const u32le = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  (value >> 16) & 0xff,
  (value >> 24) & 0xff,
];

function chunk(type: string, payload: number[]): number[] {
  const pad = payload.length % 2 ? [0] : [];
  return [...ascii(type), ...u32le(payload.length), ...payload, ...pad];
}

function webp(...chunks: number[][]): Uint8Array {
  const body = chunks.flat();
  return Uint8Array.from([
    ...ascii("RIFF"),
    ...u32le(body.length + 4),
    ...ascii("WEBP"),
    ...body,
  ]);
}

const vp8x = (flags: number) =>
  chunk("VP8X", [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const vp8l = () => chunk("VP8L", [0x2f, ...u32le(0), 0]);
const XMP = 0x04;

const PACKET =
  '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
  '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
  '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>' +
  "</x:xmpmeta>" +
  '<?xpacket end="w"?>';

describe("WebP XMP chunk", () => {
  it("accepts a readable XMP packet on either side of the frame", () => {
    for (const bytes of [
      webp(vp8x(XMP), vp8l(), chunk("XMP ", ascii(PACKET))),
      webp(vp8x(XMP), chunk("XMP ", ascii(PACKET)), vp8l()),
      // A bare xmpmeta serialization is the same packet without the
      // xpacket processing instructions around it.
      webp(
        vp8x(XMP),
        vp8l(),
        chunk(
          "XMP ",
          ascii(
            '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
              '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>' +
              "</x:xmpmeta>",
          ),
        ),
      ),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/webp",
        width: 1,
        height: 1,
      });
  });

  it("rejects an XMP chunk that is not a readable packet", () => {
    for (const payload of [
      // Binary garbage satisfies the VP8X flag while naming no packet.
      [5, 6],
      // Plain text is not an XMP packet either.
      ascii("not xmp metadata"),
      // A packet opener with no xmpmeta inside it.
      ascii('<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>'),
      // Not UTF-8, so no XML reader could read it.
      [0x3c, 0xff, 0xfe, 0x3e],
      // An element whose name merely starts with xmpmeta is not the
      // xmpmeta element, even with a closing xmpmeta tag behind it.
      ascii(
        '<x:xmpmetafoo xmlns:x="adobe:ns:meta/"></x:xmpmeta>',
      ),
      // The closing tag before a malformed body: ordered exact-tag
      // matching refuses it, substring checks do not.
      ascii(
        '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
          "</x:xmpmeta><x:xmpmeta><rdf:RDF>",
      ),
      // The inner RDF element is never closed before xmpmeta closes.
      ascii(
        '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
          '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
          "</x:xmpmeta>",
      ),
      // Mismatched inner tags are not well-formed XML either.
      ascii(
        '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
          "<rdf:RDF><rdf:Description></rdf:RDF></rdf:Description>" +
          "</x:xmpmeta>",
      ),
    ])
      expect(() =>
        inspectGeneratedMediaBytes(
          webp(vp8x(XMP), vp8l(), chunk("XMP ", payload)),
        ),
      ).toThrow(SocialMediaError);
  });
});
