import {
  NEMU_LINK_ADDRESS_SIZE,
  NEMU_LINK_KEY_SIZE,
  NEMU_LINK_RF_REPORT_ID,
  NEMU_LINK_RF_REPORT_SIZE,
  RF_SURVEY_CMD,
  buildRfSurveyCommandReport,
  computeKeyChallengeParams,
  decodeRfSurveyReport,
  formatBytesHex,
  formatHexDump,
  formatNemuLinkError,
  formatUint32Hex,
  generateRandomAddress,
  generateRandomKey,
  isValidRadioAddress,
  parseEvenChannels,
  parseHexBytes,
  recommendQuietEvenChannels,
} from "../nemuLink";

describe("nemuLink helpers", () => {
  describe("hex parsing and formatting", () => {
    it("parses hex strings with separators and 0x prefixes", () => {
      const parsed = parseHexBytes("0xAA:bb-CC 01");
      expect(parsed).toEqual(new Uint8Array([0xaa, 0xbb, 0xcc, 0x01]));
      expect(formatBytesHex(parsed!, ":")).toBe("AA:BB:CC:01");
    });

    it("rejects odd-length or non-hex strings", () => {
      expect(parseHexBytes("abc")).toBeNull();
      expect(parseHexBytes("ZZZZ")).toBeNull();
      expect(parseHexBytes("   ")).toEqual(new Uint8Array(0));
    });

    it("formats uint32 and multi-line hex dumps", () => {
      expect(formatUint32Hex(0x1234abcd)).toBe("0x1234ABCD");
      const dump = formatHexDump(new Uint8Array([0x7c, 0x01, 0x20]));
      expect(dump).toBe("00: 7C 01 20");
    });
  });

  describe("key and radio address generation / validation", () => {
    it("generates 16-byte keys and valid 4-byte radio addresses", () => {
      expect(generateRandomKey()).toHaveLength(NEMU_LINK_KEY_SIZE);
      const addr = generateRandomAddress();
      expect(addr).toHaveLength(NEMU_LINK_ADDRESS_SIZE);
      expect(isValidRadioAddress(addr)).toBe(true);
    });

    it("rejects all-00, all-FF, and wrong-length addresses", () => {
      expect(isValidRadioAddress(new Uint8Array([0, 0, 0, 0]))).toBe(false);
      expect(
        isValidRadioAddress(new Uint8Array([0xff, 0xff, 0xff, 0xff])),
      ).toBe(false);
      expect(isValidRadioAddress(new Uint8Array([1, 2, 3]))).toBe(false);
      expect(
        isValidRadioAddress(new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd])),
      ).toBe(true);
    });
  });

  describe("parseEvenChannels", () => {
    it("accepts 1 to 3 unique even channels in 0..80", () => {
      expect(parseEvenChannels("0, 48, 80")).toEqual({
        ok: true,
        channels: [0, 48, 80],
      });
      expect(parseEvenChannels("12")).toEqual({ ok: true, channels: [12] });
    });

    it("rejects empty, odd, duplicate, out-of-range, and >3 channels", () => {
      expect(parseEvenChannels("").ok).toBe(false);
      expect(parseEvenChannels("49").ok).toBe(false);
      expect(parseEvenChannels("82").ok).toBe(false);
      expect(parseEvenChannels("12, 12").ok).toBe(false);
      expect(parseEvenChannels("2, 4, 6, 8").ok).toBe(false);
    });
  });

  describe("computeKeyChallengeParams", () => {
    it("uses XOR mask for mock backend", () => {
      const res = computeKeyChallengeParams(
        { sequence: 3, challenge: 0x12345678 },
        true,
      );
      expect(res.sequence).toBe(3);
      expect(res.challengeResponse).toBe((0x12345678 ^ 0xa5a55a03) >>> 0);
    });

    it("echoes challenge directly with next non-zero sequence for real backend", () => {
      const res = computeKeyChallengeParams(
        { sequence: 0, challenge: 0xdeadbeef },
        false,
      );
      expect(res.sequence).toBe(1);
      expect(res.challengeResponse).toBe(0xdeadbeef);

      const wrapped = computeKeyChallengeParams(
        { sequence: 255, challenge: 0x11223344 },
        false,
      );
      expect(wrapped.sequence).toBe(1);
    });
  });

  describe("RF survey report build and decode", () => {
    it("builds and decodes QUERY, STATUS, and READ frames", () => {
      const queryReq = buildRfSurveyCommandReport(RF_SURVEY_CMD.QUERY, {
        sessionId: 0x01020304,
      });
      expect(queryReq).toHaveLength(NEMU_LINK_RF_REPORT_SIZE);
      expect(queryReq[0]).toBe(NEMU_LINK_RF_REPORT_ID);
      expect(queryReq[2]).toBe(RF_SURVEY_CMD.QUERY);
      queryReq[15] = 1;
      queryReq[20] = 4;
      queryReq[21] = 16;

      const decodedQuery = decodeRfSurveyReport(queryReq);
      expect(decodedQuery?.commandName).toBe("QUERY");
      expect(decodedQuery?.sessionId).toBe(0x01020304);
      expect(decodedQuery?.queryDetails?.minRounds).toBe(4);
      expect(decodedQuery?.queryDetails?.maxRounds).toBe(16);

      const readReq = buildRfSurveyCommandReport(RF_SURVEY_CMD.READ, {
        readPage: 7,
      });
      expect(new DataView(readReq.buffer).getUint16(8, true)).toBe(7);
      readReq[10] = 48; // channel
      readReq[13] = 0x03; // valid + complete
      readReq[59] = 0xc4; // -60 int8
      readReq[60] = 0xd3; // -45 int8
      const decodedRead = decodeRfSurveyReport(readReq);
      expect(decodedRead?.readDetails?.channel).toBe(48);
      expect(decodedRead?.readDetails?.valid).toBe(true);
      expect(decodedRead?.readDetails?.complete).toBe(true);
      expect(decodedRead?.readDetails?.rssiMinDbm).toBe(-60);
      expect(decodedRead?.readDetails?.rssiMaxDbm).toBe(-45);
    });
  });

  describe("recommendQuietEvenChannels and formatNemuLinkError", () => {
    it("picks quietest sampled even channels only", () => {
      const channels = [
        { channel: 1, minDbm: -99, maxDbm: -95, meanDbm: -97, sampleCount: 10 },
        { channel: 2, minDbm: -90, maxDbm: -80, meanDbm: -85, sampleCount: 10 },
        { channel: 4, minDbm: -95, maxDbm: -88, meanDbm: -92, sampleCount: 10 },
        { channel: 6, minDbm: -80, maxDbm: -70, meanDbm: -75, sampleCount: 0 },
        { channel: 8, minDbm: -94, maxDbm: -85, meanDbm: -90, sampleCount: 10 },
      ];
      const recommended = recommendQuietEvenChannels(channels, 2);
      expect(recommended.map((c) => c.channel)).toEqual([4, 8]);
    });

    it("formats RPC error code and message", () => {
      expect(formatNemuLinkError(-16, "RF survey is busy")).toBe(
        "RF survey is busy (code -16)",
      );
      expect(formatNemuLinkError(-22)).toBe("Request failed (code -22)");
    });
  });
});
