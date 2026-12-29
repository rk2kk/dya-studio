import type {
  FrequencyScanChannel,
  GetKeyStatusResponse,
} from "../proto/zmk/nemu_link/nemu_link";

export const NEMU_LINK_SUBSYSTEM_IDENTIFIER = "nemu_link";
export const NEMU_LINK_KEY_SIZE = 16;
export const NEMU_LINK_ADDRESS_SIZE = 4;
export const NEMU_LINK_CHANNEL_MAX = 80;
export const NEMU_LINK_CHANNEL_COUNT_MAX = 3;
export const NEMU_LINK_FULL_SCAN_CHANNELS = 80;
export const NEMU_LINK_SCAN_PAGE_MAX = 16;
export const NEMU_LINK_RF_REPORT_ID = 0x7c;
export const NEMU_LINK_RF_REPORT_VERSION = 1;
export const NEMU_LINK_RF_REPORT_SIZE = 64;

export const RF_SURVEY_CMD = {
  QUERY: 0x20,
  PREPARE: 0x21,
  START: 0x22,
  STATUS: 0x23,
  READ: 0x24,
  CANCEL: 0x25,
} as const;

export type RfSurveyCommandCode =
  (typeof RF_SURVEY_CMD)[keyof typeof RF_SURVEY_CMD];

const RF_COMMAND_NAMES: Record<number, string> = {
  [RF_SURVEY_CMD.QUERY]: "QUERY",
  [RF_SURVEY_CMD.PREPARE]: "PREPARE",
  [RF_SURVEY_CMD.START]: "START",
  [RF_SURVEY_CMD.STATUS]: "STATUS",
  [RF_SURVEY_CMD.READ]: "READ",
  [RF_SURVEY_CMD.CANCEL]: "CANCEL",
};

const RF_STATE_NAMES: Record<number, string> = {
  0: "IDLE",
  1: "PREPARED",
  2: "RX_READY",
  3: "RUNNING",
  4: "COMPLETE",
  5: "CANCELED",
  6: "ERROR",
  7: "RESTORED",
};

const RF_ROLE_NAMES: Record<number, string> = {
  1: "Receiver",
  2: "Keyboard",
};

const RF_TOPOLOGY_NAMES: Record<number, string> = {
  0: "Dongle",
  1: "Single",
  2: "Left",
  3: "Right",
};

/** Format a Uint8Array as uppercase hex bytes, optionally separated (e.g. ":" or " "). */
export function formatBytesHex(bytes: Uint8Array, separator = ""): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join(separator)
    .toUpperCase();
}

/** Format a 32-bit unsigned integer as 0xXXXXXXXX. */
export function formatUint32Hex(value: number): string {
  return `0x${(value >>> 0).toString(16).padStart(8, "0").toUpperCase()}`;
}

/** Format a byte array as a multi-line hex dump (16 bytes per row). */
export function formatHexDump(bytes: Uint8Array, bytesPerRow = 16): string {
  const rows: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += bytesPerRow) {
    const slice = bytes.slice(offset, offset + bytesPerRow);
    const addr = offset.toString(16).padStart(2, "0").toUpperCase();
    const hex = Array.from(slice, (b) =>
      b.toString(16).padStart(2, "0").toUpperCase(),
    ).join(" ");
    rows.push(`${addr}: ${hex}`);
  }
  return rows.join("\n");
}

/** Parse a hex string (spaces, colons, hyphens, and optional 0x prefixes ignored). */
export function parseHexBytes(input: string): Uint8Array | null {
  const cleaned = input
    .replace(/0x/gi, "")
    .replace(/[\s:,-]/g, "")
    .trim();
  if (cleaned.length === 0) {
    return new Uint8Array(0);
  }
  if (cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    return null;
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Validate a 4-byte radio address (cannot be all-0x00 or all-0xFF). */
export function isValidRadioAddress(address: Uint8Array): boolean {
  if (address.length !== NEMU_LINK_ADDRESS_SIZE) {
    return false;
  }
  let anyNonZero = 0;
  let allFf = 0xff;
  for (const byte of address) {
    anyNonZero |= byte;
    allFf &= byte;
  }
  return anyNonZero !== 0 && allFf !== 0xff;
}

/** Check whether a 4-byte address is all zeros (unassigned). */
export function isZeroAddress(address: Uint8Array): boolean {
  return address.length === 0 || address.every((b) => b === 0);
}

/** Fill random bytes using Web Crypto when available, falling back to Math.random. */
function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(out);
  } else {
    for (let i = 0; i < length; i++) {
      out[i] = Math.floor(Math.random() * 256);
    }
  }
  return out;
}

/** Generate a random 16-byte PSK. */
export function generateRandomKey(): Uint8Array {
  return randomBytes(NEMU_LINK_KEY_SIZE);
}

/** Generate a valid random 4-byte radio address (never all-0x00 or all-0xFF). */
export function generateRandomAddress(): Uint8Array {
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = randomBytes(NEMU_LINK_ADDRESS_SIZE);
    if (isValidRadioAddress(candidate)) {
      return candidate;
    }
  }
  return new Uint8Array([0x52, 0x4f, 0x42, 0x41]);
}

export type ChannelParseResult =
  | { ok: true; channels: number[] }
  | { ok: false; error: string };

/**
 * Parse and validate 1..3 unique even channel numbers in 0..80.
 * Accepts comma or whitespace separated numbers (e.g. "12, 48, 76").
 */
export function parseEvenChannels(input: string): ChannelParseResult {
  const tokens = input
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (tokens.length === 0) {
    return { ok: false, error: "Specify 1 to 3 even channels (0-80)." };
  }
  if (tokens.length > NEMU_LINK_CHANNEL_COUNT_MAX) {
    return { ok: false, error: "At most 3 channels can be configured." };
  }

  const channels: number[] = [];
  const seen = new Set<number>();

  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return { ok: false, error: `Invalid channel number: ${token}` };
    }
    const ch = Number.parseInt(token, 10);
    if (ch < 0 || ch > NEMU_LINK_CHANNEL_MAX) {
      return { ok: false, error: `Channel ${ch} must be between 0 and 80.` };
    }
    if ((ch & 1) !== 0) {
      return { ok: false, error: `Channel ${ch} must be an even number.` };
    }
    if (seen.has(ch)) {
      return { ok: false, error: `Duplicate channel: ${ch}` };
    }
    seen.add(ch);
    channels.push(ch);
  }

  return { ok: true, channels };
}

/**
 * Compute sequence & challengeResponse for key provisioning RPCs.
 *
 * - Real `sekigon-gonnoc/zmk-feature-nemu-link` backend expects a non-zero
 *   uint8 sequence (1..255) and `challengeResponse === status.challenge`.
 * - In-memory mock backend (`capabilities.mockBackend === true`) expects
 *   `sequence === status.sequence` and
 *   `challengeResponse === (challenge ^ (0xA5A55A00 | sequence)) >>> 0`.
 */
export function computeKeyChallengeParams(
  keyStatus: Pick<GetKeyStatusResponse, "sequence" | "challenge">,
  isMockBackend: boolean,
): { sequence: number; challengeResponse: number } {
  if (isMockBackend) {
    const seq = keyStatus.sequence & 0xff || 1;
    const response = (keyStatus.challenge ^ (0xa5a55a00 | seq)) >>> 0;
    return { sequence: seq, challengeResponse: response };
  }

  const seq = keyStatus.sequence > 0 ? (keyStatus.sequence % 255) + 1 : 1;
  return { sequence: seq, challengeResponse: keyStatus.challenge >>> 0 };
}

/** Format an ErrorResponse from the nemu_link RPC subsystem. */
export function formatNemuLinkError(code: number, message?: string): string {
  if (message && message.trim().length > 0) {
    return code !== 0 ? `${message} (code ${code})` : message;
  }
  return `Request failed (code ${code})`;
}

/** Build a 64-byte HID feature report 0x7c command payload. */
export function buildRfSurveyCommandReport(
  command: RfSurveyCommandCode,
  options?: { sessionId?: number; readPage?: number },
): Uint8Array {
  const report = new Uint8Array(NEMU_LINK_RF_REPORT_SIZE);
  const view = new DataView(report.buffer);
  report[0] = NEMU_LINK_RF_REPORT_ID;
  report[1] = NEMU_LINK_RF_REPORT_VERSION;
  report[2] = command;

  if (options?.sessionId !== undefined) {
    view.setUint32(4, options.sessionId >>> 0, true);
  }
  if (command === RF_SURVEY_CMD.READ && options?.readPage !== undefined) {
    view.setUint16(8, options.readPage & 0xffff, true);
  }
  return report;
}

export interface DecodedRfSurveyReport {
  reportId: number;
  version: number;
  command: number;
  commandName: string;
  state: number;
  stateName: string;
  sessionId: number;
  durationMs: number;
  slotMs: number;
  surveyRounds: number;
  role: number;
  roleName: string;
  topology: number;
  topologyName: string;
  nativeId: number;
  errorCode: number;
  phase: number;
  statusDetails?: {
    completedSlots: number;
    currentRound: number;
    currentChannel: number;
    progressFlags: number;
    elapsedMs: number;
    completedWindows: number;
  };
  queryDetails?: {
    minRounds: number;
    maxRounds: number;
    minDurationSec: number;
    maxDurationSec: number;
    minSlotMs: number;
    maxSlotMs: number;
  };
  readDetails?: {
    channel: number;
    leg: number;
    direction: number;
    flags: number;
    valid: boolean;
    complete: boolean;
    rounds: number;
    txCompleteMask: number;
    rxCompleteMask: number;
    rssiMinDbm: number;
    rssiMaxDbm: number;
  };
}

/** Decode a 64-byte nemu-link RF survey HID feature report (0x7c). */
export function decodeRfSurveyReport(
  report: Uint8Array,
): DecodedRfSurveyReport | null {
  if (report.length < 20) {
    return null;
  }
  const view = new DataView(
    report.buffer,
    report.byteOffset,
    report.byteLength,
  );
  const reportId = report[0];
  const version = report[1];
  const command = report[2];
  const state = report[3];
  const sessionId = view.getUint32(4, true);
  const durationMs = view.getUint32(8, true);
  const slotMs = view.getUint16(12, true);
  const surveyRounds = report[14];
  const role = report[15];
  const topology = report[16];
  const nativeId = report[17];
  const errorCode = report[18];
  const phase = report[19];

  const decoded: DecodedRfSurveyReport = {
    reportId,
    version,
    command,
    commandName:
      RF_COMMAND_NAMES[command] ??
      `0x${command.toString(16).padStart(2, "0").toUpperCase()}`,
    state,
    stateName: RF_STATE_NAMES[state] ?? `UNKNOWN (${state})`,
    sessionId,
    durationMs,
    slotMs,
    surveyRounds,
    role,
    roleName: RF_ROLE_NAMES[role] ?? `Unknown (${role})`,
    topology,
    topologyName: RF_TOPOLOGY_NAMES[topology] ?? `Unknown (${topology})`,
    nativeId,
    errorCode,
    phase,
  };

  if (command === RF_SURVEY_CMD.QUERY && report.length >= 40) {
    decoded.queryDetails = {
      minRounds: report[20],
      maxRounds: report[21],
      minDurationSec: view.getUint16(22, true),
      maxDurationSec: view.getUint16(24, true),
      minSlotMs: view.getUint16(26, true),
      maxSlotMs: view.getUint16(28, true),
    };
  } else if (command === RF_SURVEY_CMD.STATUS && report.length >= 33) {
    decoded.statusDetails = {
      completedSlots: view.getUint16(20, true),
      currentRound: report[22],
      currentChannel: report[23],
      progressFlags: report[24],
      elapsedMs: view.getUint32(25, true),
      completedWindows: view.getUint32(29, true),
    };
  } else if (command === RF_SURVEY_CMD.READ && report.length >= 61) {
    const recOffset = 10;
    const flags = report[recOffset + 3];
    decoded.readDetails = {
      channel: report[recOffset + 0],
      leg: report[recOffset + 1],
      direction: report[recOffset + 2],
      flags,
      valid: (flags & 0x01) !== 0,
      complete: (flags & 0x02) !== 0,
      rounds: report[recOffset + 4],
      txCompleteMask: view.getUint16(recOffset + 37, true),
      rxCompleteMask: view.getUint16(recOffset + 39, true),
      rssiMinDbm: view.getInt8(recOffset + 49),
      rssiMaxDbm: view.getInt8(recOffset + 50),
    };
  }

  return decoded;
}

/**
 * Pick up to `count` quietest even channels (lowest meanDbm, tie-breaking by
 * lowest maxDbm) from 2.4GHz frequency scan results.
 */
export function recommendQuietEvenChannels(
  channels: FrequencyScanChannel[],
  count = 3,
): FrequencyScanChannel[] {
  return channels
    .filter((ch) => ch.sampleCount > 0 && (ch.channel & 1) === 0)
    .slice()
    .sort((a, b) => a.meanDbm - b.meanDbm || a.maxDbm - b.maxDbm)
    .slice(0, count);
}
