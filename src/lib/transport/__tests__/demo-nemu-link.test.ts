import {
  DeviceRole,
  KeyProvisionState,
  RadioMode,
  Request,
} from "../../../proto/zmk/nemu_link/nemu_link";
import {
  RF_SURVEY_CMD,
  buildRfSurveyCommandReport,
  computeKeyChallengeParams,
} from "../../nemuLink";
import { NemuLinkHandler } from "../demo-nemu-link";

describe("NemuLinkHandler (demo transport)", () => {
  it("handles status and radio mode switching including broadcast validation", () => {
    const handler = new NemuLinkHandler();

    const statusResp = handler.process(Request.create({ getStatus: {} }));
    expect(statusResp.getStatus?.role).toBe(DeviceRole.DEVICE_ROLE_DONGLE);
    expect(statusResp.getStatus?.activeMode).toBe(RadioMode.RADIO_MODE_BLE);
    expect(statusResp.getStatus?.capabilities?.mockBackend).toBe(true);
    expect(statusResp.getStatus?.batteries).toHaveLength(2);

    const toEsb = handler.process(
      Request.create({
        setRadioMode: {
          mode: RadioMode.RADIO_MODE_ESB,
          broadcastToPeers: false,
        },
      }),
    );
    expect(toEsb.setRadioMode?.accepted).toBe(true);
    expect(toEsb.setRadioMode?.activeMode).toBe(RadioMode.RADIO_MODE_ESB);

    const badBroadcast = handler.process(
      Request.create({
        setRadioMode: {
          mode: RadioMode.RADIO_MODE_ESB,
          broadcastToPeers: true,
        },
      }),
    );
    expect(badBroadcast.error?.code).toBe(-95);

    const bleBroadcast = handler.process(
      Request.create({
        setRadioMode: {
          mode: RadioMode.RADIO_MODE_BLE,
          broadcastToPeers: true,
        },
      }),
    );
    expect(bleBroadcast.setRadioMode?.accepted).toBe(true);
    expect(bleBroadcast.setRadioMode?.activeMode).toBe(
      RadioMode.RADIO_MODE_BLE,
    );
  });

  it("handles key provisioning, channel update, and clear key lifecycle", () => {
    const handler = new NemuLinkHandler();

    const ks1 = handler.process(
      Request.create({ getKeyStatus: {} }),
    ).getKeyStatus!;
    expect(ks1.state).toBe(KeyProvisionState.KEY_PROVISION_STATE_EMPTY);

    const ch1 = computeKeyChallengeParams(ks1, true);
    const key = new Uint8Array(16).fill(0x42);
    const address = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);

    const prov = handler.process(
      Request.create({
        provisionKey: {
          sequence: ch1.sequence,
          challengeResponse: ch1.challengeResponse,
          key,
          address,
          channels: [12, 48, 76],
        },
      }),
    );
    expect(prov.provisionKey?.accepted).toBe(true);

    const ks2 = handler.process(
      Request.create({ getKeyStatus: {} }),
    ).getKeyStatus!;
    expect(ks2.state).toBe(KeyProvisionState.KEY_PROVISION_STATE_READY);
    expect(ks2.channels).toEqual([12, 48, 76]);
    expect(ks2.address).toEqual(address);

    const ch2 = computeKeyChallengeParams(ks2, true);
    const upd = handler.process(
      Request.create({
        updateChannels: {
          sequence: ch2.sequence,
          challengeResponse: ch2.challengeResponse,
          channels: [20, 60],
        },
      }),
    );
    expect(upd.updateChannels?.accepted).toBe(true);

    const ks3 = handler.process(
      Request.create({ getKeyStatus: {} }),
    ).getKeyStatus!;
    expect(ks3.channels).toEqual([20, 60]);

    const ch3 = computeKeyChallengeParams(ks3, true);
    const clr = handler.process(
      Request.create({
        clearKey: {
          sequence: ch3.sequence,
          challengeResponse: ch3.challengeResponse,
        },
      }),
    );
    expect(clr.clearKey?.accepted).toBe(true);

    const ks4 = handler.process(
      Request.create({ getKeyStatus: {} }),
    ).getKeyStatus!;
    expect(ks4.state).toBe(KeyProvisionState.KEY_PROVISION_STATE_EMPTY);
  });

  it("handles packet stats, 80ch frequency scan pagination, and RF survey", () => {
    const handler = new NemuLinkHandler();

    const globalStats = handler.process(
      Request.create({ getPacketStats: { hasChannel: false, channel: 0 } }),
    );
    expect(globalStats.getPacketStats?.txSuccess).toBe(120);

    const oddErr = handler.process(
      Request.create({ getPacketStats: { hasChannel: true, channel: 51 } }),
    );
    expect(oddErr.error?.code).toBe(-22);

    const reset = handler.process(Request.create({ resetPacketStats: {} }));
    expect(reset.resetPacketStats?.success).toBe(true);
    expect(
      handler.process(
        Request.create({ getPacketStats: { hasChannel: false, channel: 0 } }),
      ).getPacketStats?.txSuccess,
    ).toBe(0);

    const started = handler.process(
      Request.create({ startFrequencyScan: { durationMs: 5000 } }),
    );
    expect(started.startFrequencyScan?.started).toBe(true);
    expect(started.startFrequencyScan?.totalChannels).toBe(80);

    const dupStart = handler.process(
      Request.create({ startFrequencyScan: { durationMs: 5000 } }),
    );
    expect(dupStart.error?.code).toBe(-16);

    const page = handler.process(
      Request.create({
        getFrequencyScanResult: { startChannel: 70, count: 16 },
      }),
    );
    expect(page.getFrequencyScanResult?.channels).toHaveLength(10);
    expect(page.getFrequencyScanResult?.channels[0].channel).toBe(70);
    expect(page.getFrequencyScanResult?.channels[9].channel).toBe(79);

    const stopped = handler.process(Request.create({ stopFrequencyScan: {} }));
    expect(stopped.stopFrequencyScan).toBeDefined();

    const queryFrame = buildRfSurveyCommandReport(RF_SURVEY_CMD.QUERY);
    const rfSet = handler.process(
      Request.create({ rfSurveySet: { report: queryFrame } }),
    );
    expect(rfSet.rfSurveySet?.accepted).toBe(true);

    const rfGet = handler.process(Request.create({ rfSurveyGet: {} }));
    expect(rfGet.rfSurveyGet?.report).toHaveLength(64);
    expect(rfGet.rfSurveyGet?.report[2]).toBe(RF_SURVEY_CMD.QUERY);
  });
});
