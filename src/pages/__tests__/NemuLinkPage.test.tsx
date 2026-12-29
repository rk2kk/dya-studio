import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NemuLinkPage } from "../NemuLinkPage";
import { ConnectionContext } from "../../contexts/DeviceConnectionContext";
import { TabActiveContext } from "../../contexts/TabActiveContext";
import {
  DeviceRole,
  KeyProvisionState,
  RadioMode,
} from "../../proto/zmk/nemu_link/nemu_link";
import { RF_SURVEY_CMD, buildRfSurveyCommandReport } from "../../lib/nemuLink";

jest.mock("../../hooks/useNemuLink");
import { useNemuLink, type UseNemuLinkReturn } from "../../hooks/useNemuLink";

const mockUseNemuLink = useNemuLink as jest.MockedFunction<typeof useNemuLink>;

function createMockHook(
  overrides: Partial<UseNemuLinkReturn> = {},
): UseNemuLinkReturn {
  return {
    isAvailable: true,
    status: {
      role: DeviceRole.DEVICE_ROLE_DONGLE,
      deviceId: 1,
      activeMode: RadioMode.RADIO_MODE_BLE,
      debugState: 0x05,
      rfSurveyBusy: false,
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
      hopChannels: [12, 48],
      activeChannelIndex: 0,
      batteries: [
        { sourceId: 0, known: true, connected: true, level: 85 },
        { sourceId: 1, known: true, connected: false, level: 92 },
      ],
    },
    keyStatus: {
      state: KeyProvisionState.KEY_PROVISION_STATE_READY,
      sequence: 2,
      errorCode: 0,
      challenge: 0x12345678,
      fingerprint: 0xabcdef01,
      address: new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]),
      channels: [12, 48],
    },
    packetStats: {
      isChannelSpecific: false,
      channel: 0,
      txSuccess: 120,
      txFailure: 2,
      disconnects: 0,
      rssiSamples: 10,
      rssiSum: -520,
      rssiMinDbm: -60,
      rssiMaxDbm: -45,
      haveRssi: true,
    },
    frequencyScan: {
      running: false,
      currentChannel: 0,
      totalChannels: 80,
      durationMs: null,
      channels: [
        { channel: 10, minDbm: -96, maxDbm: -88, meanDbm: -92, sampleCount: 8 },
        { channel: 36, minDbm: -92, maxDbm: -84, meanDbm: -88, sampleCount: 8 },
        { channel: 72, minDbm: -90, maxDbm: -82, meanDbm: -86, sampleCount: 8 },
      ],
    },
    rfSurvey: {
      busy: false,
      report: buildRfSurveyCommandReport(RF_SURVEY_CMD.QUERY),
    },
    isLoading: false,
    isMutating: false,
    error: null,
    clearError: jest.fn(),
    refreshAll: jest.fn().mockResolvedValue(undefined),
    loadStatus: jest.fn().mockResolvedValue(null),
    setRadioMode: jest.fn().mockResolvedValue(true),
    loadKeyStatus: jest.fn().mockResolvedValue(null),
    provisionKey: jest.fn().mockResolvedValue(true),
    updateChannels: jest.fn().mockResolvedValue(true),
    clearKey: jest.fn().mockResolvedValue(true),
    loadPacketStats: jest.fn().mockResolvedValue(null),
    resetPacketStats: jest.fn().mockResolvedValue(true),
    startFrequencyScan: jest.fn().mockResolvedValue(true),
    stopFrequencyScan: jest.fn().mockResolvedValue(true),
    loadFrequencyScanResults: jest.fn().mockResolvedValue(null),
    getRfSurvey: jest.fn().mockResolvedValue(null),
    setRfSurvey: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function renderPage(
  hookOverrides: Partial<UseNemuLinkReturn> = {},
  isTabActive = true,
) {
  const hook = createMockHook(hookOverrides);
  mockUseNemuLink.mockReturnValue(hook);
  const view = render(
    <ConnectionContext.Provider
      value={{
        isConnected: true,
        deviceName: "roBa Dongle",
        connectionMethod: "serial",
        onConnect: jest.fn(),
        onDisconnect: jest.fn(),
        isLoading: false,
        error: null,
      }}
    >
      <TabActiveContext.Provider value={isTabActive}>
        <NemuLinkPage />
      </TabActiveContext.Provider>
    </ConnectionContext.Provider>,
  );
  return { hook, ...view };
}

describe("NemuLinkPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows unavailable notice when nemu_link subsystem is not advertised", () => {
    renderPage({ isAvailable: false, status: null });
    expect(
      screen.getByText(
        /nemu-link RPC subsystem \(nemu_link\) is not available/,
      ),
    ).toBeInTheDocument();
  });

  it("confirms before switching radio mode and supports peer broadcast", async () => {
    const { hook } = renderPage();

    // Click 2.4GHz (ESB), then cancel — no RPC sent
    fireEvent.click(screen.getByRole("button", { name: /2\.4GHz \(ESB\)/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(hook.setRadioMode).not.toHaveBeenCalled();

    // Enable broadcast and switch to BLE with confirmation
    fireEvent.click(screen.getByLabelText(/Also broadcast BLE switch request/));
    fireEvent.click(screen.getByRole("button", { name: /^BLE$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() =>
      expect(hook.setRadioMode).toHaveBeenCalledWith(
        RadioMode.RADIO_MODE_BLE,
        true,
      ),
    );
  });

  it("validates and submits key provisioning, channel updates, and clear key", async () => {
    const { hook } = renderPage();

    // Invalid PSK length shows validation error without RPC
    fireEvent.click(
      screen.getByRole("button", { name: "Write Key & Channels" }),
    );
    expect(
      screen.getByText(/PSK must be exactly 16 bytes/),
    ).toBeInTheDocument();
    expect(hook.provisionKey).not.toHaveBeenCalled();

    // Valid PSK + channels
    fireEvent.change(screen.getByLabelText("16-byte PSK (32 hex chars)"), {
      target: { value: "00112233445566778899AABBCCDDEEFF" },
    });
    fireEvent.change(screen.getByLabelText("Provision hop channels"), {
      target: { value: "12, 48, 76" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Write Key & Channels" }),
    );

    await waitFor(() =>
      expect(hook.provisionKey).toHaveBeenCalledWith(
        expect.objectContaining({
          channels: [12, 48, 76],
        }),
      ),
    );

    // Update channels only
    fireEvent.change(screen.getByLabelText("Update channels"), {
      target: { value: "20, 60" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Channels" }));
    await waitFor(() =>
      expect(hook.updateChannels).toHaveBeenCalledWith({ channels: [20, 60] }),
    );

    // Clear key requires dialog confirmation
    fireEvent.click(screen.getByRole("button", { name: "Clear Key" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const clearButtons = screen.getAllByRole("button", { name: "Clear Key" });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    await waitFor(() => expect(hook.clearKey).toHaveBeenCalledTimes(1));
  });

  it("displays battery and packet stats and supports resetting stats", async () => {
    const { hook } = renderPage();

    expect(screen.getByText("85%")).toBeInTheDocument();
    expect(screen.getByText("92%")).toBeInTheDocument();
    expect(screen.getByTestId("nemu-tx-success")).toHaveTextContent("120");

    fireEvent.click(
      screen.getByRole("button", { name: "Reset packet statistics" }),
    );
    await waitFor(() =>
      expect(hook.resetPacketStats).toHaveBeenCalledWith(undefined),
    );
  });

  it("starts 80ch frequency scan and applies recommended channels", async () => {
    const { hook } = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Start Scan" }));
    await waitFor(() =>
      expect(hook.startFrequencyScan).toHaveBeenCalledWith(10000),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Use in Channel Form" }),
    );
    expect(screen.getByLabelText("Provision hop channels")).toHaveValue(
      "10, 36, 72",
    );
  });

  it("expands RF survey section and sends QUERY command", async () => {
    const { hook } = renderPage();

    fireEvent.click(screen.getByText("RF Survey (HID Report 0x7C)"));
    fireEvent.click(screen.getByRole("button", { name: "QUERY (0x20)" }));

    await waitFor(() => expect(hook.setRfSurvey).toHaveBeenCalledTimes(1));
    const sentReport = hook.setRfSurvey.mock.calls[0][0];
    expect(sentReport[0]).toBe(0x7c);
    expect(sentReport[2]).toBe(RF_SURVEY_CMD.QUERY);
  });
});
