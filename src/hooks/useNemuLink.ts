import { useState, useEffect, useCallback, useRef } from "react";
import { useCustomSubsystem, useLockAwareCall } from "./useCustomSubsystem";
import {
  Request,
  Response,
  type FrequencyScanChannel,
  type GetKeyStatusResponse,
  type GetPacketStatsResponse,
  type GetStatusResponse,
  type RadioMode,
  type RfSurveyGetResponse,
} from "../proto/zmk/nemu_link/nemu_link";
import {
  NEMU_LINK_FULL_SCAN_CHANNELS,
  NEMU_LINK_SCAN_PAGE_MAX,
  NEMU_LINK_SUBSYSTEM_IDENTIFIER,
  computeKeyChallengeParams,
  formatNemuLinkError,
} from "../lib/nemuLink";

export { NEMU_LINK_SUBSYSTEM_IDENTIFIER };

const CODEC = {
  encode: (request: Request) => Request.encode(request).finish(),
  decode: (payload: Uint8Array) => Response.decode(payload),
};

export interface FrequencyScanState {
  running: boolean;
  currentChannel: number;
  totalChannels: number;
  durationMs: number | null;
  channels: FrequencyScanChannel[];
}

export interface ProvisionKeyInput {
  key: Uint8Array;
  address?: Uint8Array;
  channels: number[];
  sequence?: number;
  challengeResponse?: number;
}

export interface UpdateChannelsInput {
  channels: number[];
  sequence?: number;
  challengeResponse?: number;
}

export interface ClearKeyInput {
  sequence?: number;
  challengeResponse?: number;
}

export interface UseNemuLinkReturn {
  isAvailable: boolean;
  status: GetStatusResponse | null;
  keyStatus: GetKeyStatusResponse | null;
  packetStats: GetPacketStatsResponse | null;
  frequencyScan: FrequencyScanState;
  rfSurvey: RfSurveyGetResponse | null;
  isLoading: boolean;
  isMutating: boolean;
  error: string | null;
  clearError: () => void;
  refreshAll: () => Promise<void>;
  loadStatus: () => Promise<GetStatusResponse | null>;
  setRadioMode: (
    mode: RadioMode,
    broadcastToPeers?: boolean,
  ) => Promise<boolean>;
  loadKeyStatus: () => Promise<GetKeyStatusResponse | null>;
  provisionKey: (input: ProvisionKeyInput) => Promise<boolean>;
  updateChannels: (input: UpdateChannelsInput) => Promise<boolean>;
  clearKey: (input?: ClearKeyInput) => Promise<boolean>;
  loadPacketStats: (channel?: number) => Promise<GetPacketStatsResponse | null>;
  resetPacketStats: (channel?: number) => Promise<boolean>;
  startFrequencyScan: (durationMs?: number) => Promise<boolean>;
  stopFrequencyScan: () => Promise<boolean>;
  loadFrequencyScanResults: () => Promise<FrequencyScanState | null>;
  getRfSurvey: () => Promise<RfSurveyGetResponse | null>;
  setRfSurvey: (report: Uint8Array) => Promise<boolean>;
}

const INITIAL_SCAN_STATE: FrequencyScanState = {
  running: false,
  currentChannel: 0,
  totalChannels: NEMU_LINK_FULL_SCAN_CHANNELS,
  durationMs: null,
  channels: [],
};

export function useNemuLink(): UseNemuLinkReturn {
  const {
    subsystem,
    ready,
    call: gatedCall,
  } = useCustomSubsystem(NEMU_LINK_SUBSYSTEM_IDENTIFIER, CODEC);

  const [status, setStatus] = useState<GetStatusResponse | null>(null);
  const [keyStatus, setKeyStatus] = useState<GetKeyStatusResponse | null>(null);
  const [packetStats, setPacketStats] = useState<GetPacketStatsResponse | null>(
    null,
  );
  const [frequencyScan, setFrequencyScan] =
    useState<FrequencyScanState>(INITIAL_SCAN_STATE);
  const [rfSurvey, setRfSurveyState] = useState<RfSurveyGetResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = useLockAwareCall(gatedCall, setError);
  const statusRef = useRef<GetStatusResponse | null>(null);
  statusRef.current = status;

  const clearError = useCallback(() => setError(null), []);

  const loadStatus =
    useCallback(async (): Promise<GetStatusResponse | null> => {
      if (!ready) return null;
      try {
        const resp = await call(Request.create({ getStatus: {} }));
        if (!resp) return null;
        if (resp.getStatus) {
          setStatus(resp.getStatus);
          return resp.getStatus;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        }
      } catch (err) {
        setError(
          `Failed to load nemu-link status: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      }
      return null;
    }, [ready, call]);

  const loadKeyStatus =
    useCallback(async (): Promise<GetKeyStatusResponse | null> => {
      if (!ready) return null;
      try {
        const resp = await call(Request.create({ getKeyStatus: {} }));
        if (!resp) return null;
        if (resp.getKeyStatus) {
          setKeyStatus(resp.getKeyStatus);
          return resp.getKeyStatus;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        }
      } catch (err) {
        setError(
          `Failed to load key status: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      }
      return null;
    }, [ready, call]);

  const loadPacketStats = useCallback(
    async (channel?: number): Promise<GetPacketStatsResponse | null> => {
      if (!ready) return null;
      try {
        const resp = await call(
          Request.create({
            getPacketStats: {
              hasChannel: channel !== undefined,
              channel: channel ?? 0,
            },
          }),
        );
        if (!resp) return null;
        if (resp.getPacketStats) {
          setPacketStats(resp.getPacketStats);
          return resp.getPacketStats;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        }
      } catch (err) {
        setError(
          `Failed to load packet stats: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      }
      return null;
    },
    [ready, call],
  );

  const loadFrequencyScanResults =
    useCallback(async (): Promise<FrequencyScanState | null> => {
      if (!ready) return null;
      try {
        const collected: FrequencyScanChannel[] = [];
        let running = false;
        let currentChannel = 0;
        let totalChannels = NEMU_LINK_FULL_SCAN_CHANNELS;

        for (
          let startChannel = 0;
          startChannel < totalChannels;
          startChannel += NEMU_LINK_SCAN_PAGE_MAX
        ) {
          const resp = await call(
            Request.create({
              getFrequencyScanResult: {
                startChannel,
                count: NEMU_LINK_SCAN_PAGE_MAX,
              },
            }),
          );
          if (!resp) return null;
          if (resp.error) {
            setError(formatNemuLinkError(resp.error.code, resp.error.message));
            return null;
          }
          const page = resp.getFrequencyScanResult;
          if (!page) {
            setError("Unexpected response for frequency scan result");
            return null;
          }
          running = page.running;
          currentChannel = page.currentChannel;
          totalChannels = page.totalChannels || NEMU_LINK_FULL_SCAN_CHANNELS;
          collected.push(...page.channels);
          if (page.channels.length === 0) {
            break;
          }
        }

        const nextState: FrequencyScanState = {
          running,
          currentChannel,
          totalChannels,
          durationMs: null,
          channels: collected,
        };
        setFrequencyScan((prev) => ({
          ...nextState,
          durationMs: prev.durationMs,
        }));
        return nextState;
      } catch (err) {
        setError(
          `Failed to load frequency scan results: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return null;
      }
    }, [ready, call]);

  const getRfSurvey =
    useCallback(async (): Promise<RfSurveyGetResponse | null> => {
      if (!ready) return null;
      try {
        const resp = await call(Request.create({ rfSurveyGet: {} }));
        if (!resp) return null;
        if (resp.rfSurveyGet) {
          setRfSurveyState(resp.rfSurveyGet);
          return resp.rfSurveyGet;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        }
      } catch (err) {
        setError(
          `Failed to get RF survey report: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      }
      return null;
    }, [ready, call]);

  const refreshAll = useCallback(async () => {
    if (!ready) return;
    setIsLoading(true);
    setError(null);
    try {
      const nextStatus = await loadStatus();
      const caps = nextStatus?.capabilities;
      if (!caps || caps.keyProvision) {
        await loadKeyStatus();
      }
      if (!caps || caps.packetStats) {
        await loadPacketStats();
      }
      if (caps?.rfSurvey) {
        await getRfSurvey();
      }
    } finally {
      setIsLoading(false);
    }
  }, [ready, loadStatus, loadKeyStatus, loadPacketStats, getRfSurvey]);

  const resolveKeyChallenge = useCallback(
    async (
      explicitSequence?: number,
      explicitChallengeResponse?: number,
    ): Promise<{ sequence: number; challengeResponse: number } | null> => {
      if (
        explicitSequence !== undefined &&
        explicitChallengeResponse !== undefined
      ) {
        return {
          sequence: explicitSequence,
          challengeResponse: explicitChallengeResponse >>> 0,
        };
      }
      const latestKeyStatus = await loadKeyStatus();
      if (!latestKeyStatus) {
        return null;
      }
      const isMock = statusRef.current?.capabilities?.mockBackend ?? false;
      const computed = computeKeyChallengeParams(latestKeyStatus, isMock);
      return {
        sequence: explicitSequence ?? computed.sequence,
        challengeResponse:
          explicitChallengeResponse !== undefined
            ? explicitChallengeResponse >>> 0
            : computed.challengeResponse,
      };
    },
    [loadKeyStatus],
  );

  const setRadioMode = useCallback(
    async (mode: RadioMode, broadcastToPeers = false): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const resp = await call(
          Request.create({
            setRadioMode: { mode, broadcastToPeers },
          }),
        );
        if (!resp) return false;
        if (resp.setRadioMode?.accepted) {
          await loadStatus();
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to change radio mode");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to change radio mode: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, loadStatus],
  );

  const provisionKey = useCallback(
    async (input: ProvisionKeyInput): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const challenge = await resolveKeyChallenge(
          input.sequence,
          input.challengeResponse,
        );
        if (!challenge) return false;

        const resp = await call(
          Request.create({
            provisionKey: {
              sequence: challenge.sequence,
              challengeResponse: challenge.challengeResponse,
              key: input.key,
              address: input.address ?? new Uint8Array(0),
              channels: input.channels,
            },
          }),
        );
        if (!resp) return false;
        if (resp.provisionKey?.accepted) {
          await loadKeyStatus();
          await loadStatus();
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to provision key");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to provision key: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, resolveKeyChallenge, loadKeyStatus, loadStatus],
  );

  const updateChannels = useCallback(
    async (input: UpdateChannelsInput): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const challenge = await resolveKeyChallenge(
          input.sequence,
          input.challengeResponse,
        );
        if (!challenge) return false;

        const resp = await call(
          Request.create({
            updateChannels: {
              sequence: challenge.sequence,
              challengeResponse: challenge.challengeResponse,
              channels: input.channels,
            },
          }),
        );
        if (!resp) return false;
        if (resp.updateChannels?.accepted) {
          await loadKeyStatus();
          await loadStatus();
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to update channels");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to update channels: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, resolveKeyChallenge, loadKeyStatus, loadStatus],
  );

  const clearKey = useCallback(
    async (input?: ClearKeyInput): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const challenge = await resolveKeyChallenge(
          input?.sequence,
          input?.challengeResponse,
        );
        if (!challenge) return false;

        const resp = await call(
          Request.create({
            clearKey: {
              sequence: challenge.sequence,
              challengeResponse: challenge.challengeResponse,
            },
          }),
        );
        if (!resp) return false;
        if (resp.clearKey?.accepted) {
          await loadKeyStatus();
          await loadStatus();
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to clear key");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to clear key: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, resolveKeyChallenge, loadKeyStatus, loadStatus],
  );

  const resetPacketStats = useCallback(
    async (channel?: number): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const resp = await call(Request.create({ resetPacketStats: {} }));
        if (!resp) return false;
        if (resp.resetPacketStats?.success) {
          await loadPacketStats(channel);
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to reset packet stats");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to reset packet stats: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, loadPacketStats],
  );

  const startFrequencyScan = useCallback(
    async (durationMs = 0): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const resp = await call(
          Request.create({
            startFrequencyScan: { durationMs },
          }),
        );
        if (!resp) return false;
        if (resp.startFrequencyScan?.started) {
          const started = resp.startFrequencyScan;
          setFrequencyScan((prev) => ({
            ...prev,
            running: true,
            currentChannel: 0,
            totalChannels:
              started.totalChannels || NEMU_LINK_FULL_SCAN_CHANNELS,
            durationMs: started.durationMs,
          }));
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to start frequency scan");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to start frequency scan: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call],
  );

  const stopFrequencyScan = useCallback(async (): Promise<boolean> => {
    if (!ready) return false;
    setIsMutating(true);
    setError(null);
    try {
      const resp = await call(Request.create({ stopFrequencyScan: {} }));
      if (!resp) return false;
      if (resp.stopFrequencyScan) {
        await loadFrequencyScanResults();
        return resp.stopFrequencyScan.stopped;
      }
      if (resp.error) {
        setError(formatNemuLinkError(resp.error.code, resp.error.message));
      } else {
        setError("Failed to stop frequency scan");
      }
      return false;
    } catch (err) {
      setError(
        `Failed to stop frequency scan: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
      return false;
    } finally {
      setIsMutating(false);
    }
  }, [ready, call, loadFrequencyScanResults]);

  const setRfSurvey = useCallback(
    async (report: Uint8Array): Promise<boolean> => {
      if (!ready) return false;
      setIsMutating(true);
      setError(null);
      try {
        const resp = await call(Request.create({ rfSurveySet: { report } }));
        if (!resp) return false;
        if (resp.rfSurveySet?.accepted) {
          await getRfSurvey();
          return true;
        }
        if (resp.error) {
          setError(formatNemuLinkError(resp.error.code, resp.error.message));
        } else {
          setError("Failed to send RF survey command");
        }
        return false;
      } catch (err) {
        setError(
          `Failed to send RF survey command: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [ready, call, getRfSurvey],
  );

  useEffect(() => {
    if (ready) {
      void refreshAll();
    } else {
      setStatus(null);
      setKeyStatus(null);
      setPacketStats(null);
      setFrequencyScan(INITIAL_SCAN_STATE);
      setRfSurveyState(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return {
    isAvailable: subsystem !== null,
    status,
    keyStatus,
    packetStats,
    frequencyScan,
    rfSurvey,
    isLoading,
    isMutating,
    error,
    clearError,
    refreshAll,
    loadStatus,
    setRadioMode,
    loadKeyStatus,
    provisionKey,
    updateChannels,
    clearKey,
    loadPacketStats,
    resetPacketStats,
    startFrequencyScan,
    stopFrequencyScan,
    loadFrequencyScanResults,
    getRfSurvey,
    setRfSurvey,
  };
}
