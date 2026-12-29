/**
 * Demo nemu-link Custom Subsystem Handler
 *
 * Mirrors zmk-module-nemu-link-rpc's mock backend (nemu_link_backend_mock.c)
 * so all 13 RPCs can be exercised in Demo mode without physical hardware.
 */

import {
  DeviceRole,
  KeyProvisionState,
  RadioMode,
  type FrequencyScanChannel,
  type Request,
  type Response,
} from "../../proto/zmk/nemu_link/nemu_link";
import {
  NEMU_LINK_ADDRESS_SIZE,
  NEMU_LINK_CHANNEL_COUNT_MAX,
  NEMU_LINK_CHANNEL_MAX,
  NEMU_LINK_FULL_SCAN_CHANNELS,
  NEMU_LINK_KEY_SIZE,
  NEMU_LINK_RF_REPORT_ID,
  NEMU_LINK_RF_REPORT_SIZE,
  NEMU_LINK_RF_REPORT_VERSION,
  NEMU_LINK_SCAN_PAGE_MAX,
  NEMU_LINK_SUBSYSTEM_IDENTIFIER,
  RF_SURVEY_CMD,
} from "../nemuLink";

export const NEMU_LINK_IDENTIFIER = NEMU_LINK_SUBSYSTEM_IDENTIFIER;

const ENOENT = -2;
const EACCES = -13;
const EBUSY = -16;
const EINVAL = -22;
const ENOTSUP = -95;

function fnv1aU32(data: Uint8Array): number {
  let h = 2166136261;
  for (const byte of data) {
    h ^= byte;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function expectedChallengeResponse(
  challenge: number,
  sequence: number,
): number {
  return (challenge ^ (0xa5a55a00 | (sequence & 0xff))) >>> 0;
}

function validateChannels(channels: number[]): boolean {
  if (channels.length === 0 || channels.length > NEMU_LINK_CHANNEL_COUNT_MAX) {
    return false;
  }
  const seen = new Set<number>();
  for (const ch of channels) {
    if (
      ch < 0 ||
      ch > NEMU_LINK_CHANNEL_MAX ||
      (ch & 1) !== 0 ||
      seen.has(ch)
    ) {
      return false;
    }
    seen.add(ch);
  }
  return true;
}

export class NemuLinkHandler {
  private esbActive = false;
  private rfBusy = false;
  private debugState = 0x05;

  private keyState: KeyProvisionState =
    KeyProvisionState.KEY_PROVISION_STATE_EMPTY;
  private keySequence = 1;
  private keyErrorCode = 0;
  private keyChallenge = 0x12345678;
  private keyFingerprint = 0;
  private keyAddress = new Uint8Array(NEMU_LINK_ADDRESS_SIZE);
  private keyChannels: number[] = [48];

  private stats = {
    txSuccess: 120,
    txFailure: 2,
    disconnects: 0,
    rssiSamples: 10,
    rssiSum: -520,
    rssiMinDbm: -60,
    rssiMaxDbm: -45,
    haveRssi: true,
  };

  private scanRunning = false;
  private scanCurrentChannel = 0;
  private scanChannels: FrequencyScanChannel[] = Array.from(
    { length: NEMU_LINK_FULL_SCAN_CHANNELS },
    (_, channel) => ({
      channel,
      minDbm: 0,
      maxDbm: 0,
      meanDbm: 0,
      sampleCount: 0,
    }),
  );

  private rfReport = new Uint8Array(NEMU_LINK_RF_REPORT_SIZE);

  constructor() {
    this.rfReport[0] = NEMU_LINK_RF_REPORT_ID;
    this.rfReport[1] = NEMU_LINK_RF_REPORT_VERSION;
    this.rfReport[2] = RF_SURVEY_CMD.QUERY;
    this.rfReport[15] = 1; // Receiver
  }

  private error(code: number, message: string): Response {
    return { error: { code, message } };
  }

  private sampleScanChannels(): void {
    for (let ch = 0; ch < NEMU_LINK_FULL_SCAN_CHANNELS; ch++) {
      const base = -88 + ((ch * 7) % 24);
      this.scanChannels[ch] = {
        channel: ch,
        minDbm: base - 4,
        maxDbm: base + 6,
        meanDbm: base,
        sampleCount: this.scanChannels[ch].sampleCount + 1,
      };
    }
  }

  process(request: Request): Response {
    if (request.getStatus !== undefined) {
      return {
        getStatus: {
          role: DeviceRole.DEVICE_ROLE_DONGLE,
          deviceId: 1,
          activeMode: this.esbActive
            ? RadioMode.RADIO_MODE_ESB
            : RadioMode.RADIO_MODE_BLE,
          debugState: this.debugState,
          rfSurveyBusy: this.rfBusy,
          capabilities: {
            modeSwitch: true,
            peerModeSwitch: true,
            keyProvision: true,
            batteryStatus: true,
            packetStats: true,
            frequencyScan: true,
            rfSurvey: true,
            mockBackend: true,
          },
          hopChannels: [...this.keyChannels],
          activeChannelIndex: 0,
          batteries: [
            {
              sourceId: 0,
              known: true,
              connected: this.esbActive,
              level: 85,
            },
            {
              sourceId: 1,
              known: true,
              connected: this.esbActive,
              level: 92,
            },
          ],
        },
      };
    }

    if (request.setRadioMode !== undefined) {
      const { mode, broadcastToPeers } = request.setRadioMode;
      if (
        mode !== RadioMode.RADIO_MODE_BLE &&
        mode !== RadioMode.RADIO_MODE_ESB
      ) {
        return this.error(EINVAL, "Invalid radio mode");
      }
      const targetEsb = mode === RadioMode.RADIO_MODE_ESB;
      if (broadcastToPeers && targetEsb) {
        return this.error(
          ENOTSUP,
          "Broadcast to peers is only supported when switching to BLE",
        );
      }
      this.esbActive = targetEsb;
      return {
        setRadioMode: {
          accepted: true,
          activeMode: this.esbActive
            ? RadioMode.RADIO_MODE_ESB
            : RadioMode.RADIO_MODE_BLE,
        },
      };
    }

    if (request.getKeyStatus !== undefined) {
      return {
        getKeyStatus: {
          state: this.keyState,
          sequence: this.keySequence,
          errorCode: this.keyErrorCode,
          challenge: this.keyChallenge,
          fingerprint: this.keyFingerprint,
          address: new Uint8Array(this.keyAddress),
          channels: [...this.keyChannels],
        },
      };
    }

    if (request.provisionKey !== undefined) {
      const { sequence, challengeResponse, key, address, channels } =
        request.provisionKey;
      if (this.rfBusy) {
        return this.error(EBUSY, "RF survey is busy");
      }
      if (sequence > 255 || key.length !== NEMU_LINK_KEY_SIZE) {
        return this.error(EINVAL, "Invalid key length or sequence");
      }
      if (address.length !== 0 && address.length !== NEMU_LINK_ADDRESS_SIZE) {
        return this.error(EINVAL, "Invalid radio address length");
      }
      if (!validateChannels(channels)) {
        return this.error(EINVAL, "Invalid channel list");
      }
      if (
        sequence !== this.keySequence ||
        challengeResponse >>> 0 !==
          expectedChallengeResponse(this.keyChallenge, sequence)
      ) {
        this.keyErrorCode = 1;
        return this.error(EACCES, "Challenge validation failed");
      }

      this.keyState = KeyProvisionState.KEY_PROVISION_STATE_READY;
      this.keyErrorCode = 0;
      this.keyFingerprint = fnv1aU32(key);
      if (
        address.length === NEMU_LINK_ADDRESS_SIZE &&
        address.some((b) => b !== 0)
      ) {
        this.keyAddress = new Uint8Array(address);
      } else {
        this.keyAddress = new Uint8Array(NEMU_LINK_ADDRESS_SIZE);
      }
      this.keyChannels = [...channels];
      this.keySequence = (this.keySequence + 1) & 0xff || 1;
      this.keyChallenge = (this.keyFingerprint ^ this.keySequence) >>> 0;

      return { provisionKey: { accepted: true } };
    }

    if (request.updateChannels !== undefined) {
      const { sequence, challengeResponse, channels } = request.updateChannels;
      if (this.rfBusy) {
        return this.error(EBUSY, "RF survey is busy");
      }
      if (this.keyState !== KeyProvisionState.KEY_PROVISION_STATE_READY) {
        return this.error(ENOENT, "No provisioned key found");
      }
      if (sequence > 255 || !validateChannels(channels)) {
        return this.error(EINVAL, "Invalid channel list");
      }
      if (
        sequence !== this.keySequence ||
        challengeResponse >>> 0 !==
          expectedChallengeResponse(this.keyChallenge, sequence)
      ) {
        this.keyErrorCode = 1;
        return this.error(EACCES, "Challenge validation failed");
      }

      this.keyErrorCode = 0;
      this.keyChannels = [...channels];
      this.keySequence = (this.keySequence + 1) & 0xff || 1;
      this.keyChallenge = (this.keyChallenge + 0x10101) >>> 0;

      return { updateChannels: { accepted: true } };
    }

    if (request.clearKey !== undefined) {
      const { sequence, challengeResponse } = request.clearKey;
      if (this.rfBusy) {
        return this.error(EBUSY, "RF survey is busy");
      }
      if (sequence > 255) {
        return this.error(EINVAL, "Invalid sequence");
      }
      if (
        sequence !== this.keySequence ||
        challengeResponse >>> 0 !==
          expectedChallengeResponse(this.keyChallenge, sequence)
      ) {
        this.keyErrorCode = 1;
        return this.error(EACCES, "Challenge validation failed");
      }

      this.keyState = KeyProvisionState.KEY_PROVISION_STATE_EMPTY;
      this.keyErrorCode = 0;
      this.keyFingerprint = 0;
      this.keyAddress = new Uint8Array(NEMU_LINK_ADDRESS_SIZE);
      this.keyChannels = [48];
      this.keySequence = (this.keySequence + 1) & 0xff || 1;
      this.keyChallenge = (this.keyChallenge + 0x20202) >>> 0;

      return { clearKey: { accepted: true } };
    }

    if (request.getPacketStats !== undefined) {
      const { hasChannel, channel } = request.getPacketStats;
      if (
        hasChannel &&
        (channel > NEMU_LINK_CHANNEL_MAX || (channel & 1) !== 0)
      ) {
        return this.error(EINVAL, "Channel must be an even number (0-80)");
      }
      if (!hasChannel) {
        return {
          getPacketStats: {
            isChannelSpecific: false,
            channel: 0,
            ...this.stats,
          },
        };
      }
      if (this.keyChannels.includes(channel)) {
        return {
          getPacketStats: {
            isChannelSpecific: true,
            channel,
            ...this.stats,
          },
        };
      }
      return {
        getPacketStats: {
          isChannelSpecific: true,
          channel,
          txSuccess: 0,
          txFailure: 0,
          disconnects: 0,
          rssiSamples: 0,
          rssiSum: 0,
          rssiMinDbm: 0,
          rssiMaxDbm: 0,
          haveRssi: false,
        },
      };
    }

    if (request.resetPacketStats !== undefined) {
      this.stats = {
        txSuccess: 0,
        txFailure: 0,
        disconnects: 0,
        rssiSamples: 0,
        rssiSum: 0,
        rssiMinDbm: 0,
        rssiMaxDbm: 0,
        haveRssi: false,
      };
      return { resetPacketStats: { success: true } };
    }

    if (request.startFrequencyScan !== undefined) {
      if (this.scanRunning) {
        return this.error(EBUSY, "Frequency scan is already running");
      }
      const durationMs =
        request.startFrequencyScan.durationMs > 0
          ? Math.min(
              Math.max(request.startFrequencyScan.durationMs, 1000),
              60000,
            )
          : 10000;
      this.scanRunning = true;
      this.scanCurrentChannel = 0;
      this.sampleScanChannels();
      return {
        startFrequencyScan: {
          started: true,
          durationMs,
          totalChannels: NEMU_LINK_FULL_SCAN_CHANNELS,
        },
      };
    }

    if (request.stopFrequencyScan !== undefined) {
      const wasRunning = this.scanRunning;
      this.scanRunning = false;
      return { stopFrequencyScan: { stopped: wasRunning } };
    }

    if (request.getFrequencyScanResult !== undefined) {
      const { startChannel, count } = request.getFrequencyScanResult;
      if (startChannel >= NEMU_LINK_FULL_SCAN_CHANNELS) {
        return this.error(EINVAL, "start_channel out of range");
      }
      const pageCount = Math.min(
        count > 0 ? count : NEMU_LINK_SCAN_PAGE_MAX,
        NEMU_LINK_SCAN_PAGE_MAX,
        NEMU_LINK_FULL_SCAN_CHANNELS - startChannel,
      );
      if (this.scanRunning) {
        this.scanCurrentChannel = Math.min(
          NEMU_LINK_FULL_SCAN_CHANNELS,
          startChannel + pageCount,
        );
        if (this.scanCurrentChannel >= NEMU_LINK_FULL_SCAN_CHANNELS) {
          this.scanRunning = false;
        }
      }
      return {
        getFrequencyScanResult: {
          running: this.scanRunning,
          currentChannel: this.scanCurrentChannel,
          totalChannels: NEMU_LINK_FULL_SCAN_CHANNELS,
          startChannel,
          channels: this.scanChannels
            .slice(startChannel, startChannel + pageCount)
            .map((ch) => ({ ...ch })),
        },
      };
    }

    if (request.rfSurveyGet !== undefined) {
      return {
        rfSurveyGet: {
          busy: this.rfBusy,
          report: new Uint8Array(this.rfReport),
        },
      };
    }

    if (request.rfSurveySet !== undefined) {
      const { report } = request.rfSurveySet;
      if (report.length === 0 || report.length > NEMU_LINK_RF_REPORT_SIZE) {
        return this.error(EINVAL, "Invalid RF survey report length");
      }
      if (report[0] !== NEMU_LINK_RF_REPORT_ID) {
        return this.error(EINVAL, "RF survey report must start with 0x7c");
      }
      this.rfReport = new Uint8Array(NEMU_LINK_RF_REPORT_SIZE);
      this.rfReport.set(report);
      this.rfReport[15] = 1; // Receiver
      if (report[2] === RF_SURVEY_CMD.QUERY) {
        const view = new DataView(this.rfReport.buffer);
        this.rfReport[20] = 4;
        this.rfReport[21] = 16;
        view.setUint16(22, 18, true);
        view.setUint16(24, 120, true);
        view.setUint16(26, 50, true);
        view.setUint16(28, 50, true);
      }
      return { rfSurveySet: { accepted: true } };
    }

    return this.error(ENOTSUP, "Unsupported nemu_link request");
  }
}
