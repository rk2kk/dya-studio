import { renderHook, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { ZMKAppContext } from "@cormoran/zmk-studio-react-hook";
import { useNemuLink, NEMU_LINK_SUBSYSTEM_IDENTIFIER } from "../useNemuLink";
import {
  DeviceRole,
  KeyProvisionState,
  RadioMode,
  Request,
  Response,
} from "../../proto/zmk/nemu_link/nemu_link";
import { NemuLinkHandler } from "../../lib/transport/demo-nemu-link";
import { RF_SURVEY_CMD, buildRfSurveyCommandReport } from "../../lib/nemuLink";

const mockCallRPC = jest.fn();

jest.mock("@cormoran/zmk-studio-react-hook", () => {
  const actual = jest.requireActual("@cormoran/zmk-studio-react-hook");
  const {
    createUseCustomSubsystemMock,
    // eslint-disable-next-line @typescript-eslint/no-require-imports
  } = require("../testUtils/mockUseCustomSubsystem");
  const ZMKCustomSubsystem = jest.fn().mockImplementation(() => ({
    callRPC: mockCallRPC,
  }));
  return {
    ...actual,
    ZMKCustomSubsystem,
    useCustomSubsystem: createUseCustomSubsystemMock(
      actual.ZMKAppContext,
      ZMKCustomSubsystem,
    ),
  };
});

function createWrapper(available: boolean) {
  const value = {
    state: {
      connection: available ? ({ isConnected: true } as never) : null,
      customSubsystems: available
        ? [{ index: 0, identifier: NEMU_LINK_SUBSYSTEM_IDENTIFIER }]
        : [],
    },
    findSubsystem: (id: string) =>
      available && id === NEMU_LINK_SUBSYSTEM_IDENTIFIER
        ? { index: 0, identifier: id }
        : null,
  };
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ZMKAppContext.Provider value={value as never}>
        {children}
      </ZMKAppContext.Provider>
    );
  };
}

describe("useNemuLink", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("reports unavailable when the nemu_link subsystem is absent", () => {
    const { result } = renderHook(() => useNemuLink(), {
      wrapper: createWrapper(false),
    });
    expect(result.current.isAvailable).toBe(false);
    expect(result.current.status).toBeNull();
    expect(mockCallRPC).not.toHaveBeenCalled();
  });

  it("exercises all 13 RPCs end-to-end against NemuLinkHandler", async () => {
    const handler = new NemuLinkHandler();
    mockCallRPC.mockImplementation(async (payload: Uint8Array) => {
      const req = Request.decode(payload);
      const resp = handler.process(req);
      return Response.encode(resp).finish();
    });

    const { result } = renderHook(() => useNemuLink(), {
      wrapper: createWrapper(true),
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.isAvailable).toBe(true);
    expect(result.current.status?.role).toBe(DeviceRole.DEVICE_ROLE_DONGLE);
    expect(result.current.keyStatus?.state).toBe(
      KeyProvisionState.KEY_PROVISION_STATE_EMPTY,
    );
    expect(result.current.packetStats?.txSuccess).toBe(120);
    expect(result.current.rfSurvey?.report).toHaveLength(64);

    // 2. SetRadioMode
    await act(async () => {
      const ok = await result.current.setRadioMode(RadioMode.RADIO_MODE_ESB);
      expect(ok).toBe(true);
    });
    expect(result.current.status?.activeMode).toBe(RadioMode.RADIO_MODE_ESB);

    // 4. ProvisionKey
    await act(async () => {
      const ok = await result.current.provisionKey({
        key: new Uint8Array(16).fill(0x22),
        address: new Uint8Array([0x11, 0x22, 0x33, 0x44]),
        channels: [12, 48, 76],
      });
      expect(ok).toBe(true);
    });
    expect(result.current.keyStatus?.state).toBe(
      KeyProvisionState.KEY_PROVISION_STATE_READY,
    );
    expect(result.current.keyStatus?.channels).toEqual([12, 48, 76]);

    // 5. UpdateChannels
    await act(async () => {
      const ok = await result.current.updateChannels({ channels: [20, 60] });
      expect(ok).toBe(true);
    });
    expect(result.current.keyStatus?.channels).toEqual([20, 60]);

    // 6. ClearKey
    await act(async () => {
      const ok = await result.current.clearKey();
      expect(ok).toBe(true);
    });
    expect(result.current.keyStatus?.state).toBe(
      KeyProvisionState.KEY_PROVISION_STATE_EMPTY,
    );

    // 7 & 8. PacketStats & ResetPacketStats
    await act(async () => {
      const stats = await result.current.loadPacketStats(48);
      expect(stats?.isChannelSpecific).toBe(true);
      const resetOk = await result.current.resetPacketStats();
      expect(resetOk).toBe(true);
    });
    expect(result.current.packetStats?.txSuccess).toBe(0);

    // 9, 10, 11. Frequency scan start, 5-page read (80ch), stop
    await act(async () => {
      const started = await result.current.startFrequencyScan(5000);
      expect(started).toBe(true);
      const scanState = await result.current.loadFrequencyScanResults();
      expect(scanState?.channels).toHaveLength(80);
      await result.current.stopFrequencyScan();
    });
    expect(result.current.frequencyScan.channels).toHaveLength(80);

    // 12 & 13. RF Survey Set & Get
    await act(async () => {
      const ok = await result.current.setRfSurvey(
        buildRfSurveyCommandReport(RF_SURVEY_CMD.QUERY),
      );
      expect(ok).toBe(true);
    });
    expect(result.current.rfSurvey?.report[2]).toBe(RF_SURVEY_CMD.QUERY);
  });

  it("surfaces firmware ErrorResponse messages", async () => {
    mockCallRPC.mockResolvedValue(
      Response.encode(
        Response.create({
          error: { code: -16, message: "RF survey is busy" },
        }),
      ).finish(),
    );

    const { result } = renderHook(() => useNemuLink(), {
      wrapper: createWrapper(true),
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.error).toBe("RF survey is busy (code -16)");
  });
});
