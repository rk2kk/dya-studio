import { useContext, useEffect, useState } from "react";
import {
  IconAlertTriangleFilled,
  IconBroadcast,
  IconRefresh,
} from "@tabler/icons-react";
import { ConnectionContext } from "../contexts/DeviceConnectionContext";
import { useLanguage } from "../hooks/useLanguage";
import { useNemuLink } from "../hooks/useNemuLink";
import { useIsTabActive } from "../hooks/useIsTabActive";
import { ResponsiveButton } from "../components/ResponsiveButton";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { NemuLinkStatusSection } from "../components/nemuLink/NemuLinkStatusSection";
import { NemuLinkKeySection } from "../components/nemuLink/NemuLinkKeySection";
import { NemuLinkTelemetrySection } from "../components/nemuLink/NemuLinkTelemetrySection";
import { NemuLinkFrequencyScanSection } from "../components/nemuLink/NemuLinkFrequencyScanSection";
import { NemuLinkRfSurveySection } from "../components/nemuLink/NemuLinkRfSurveySection";

const SCAN_POLL_INTERVAL_MS = 1000;

export function NemuLinkPage() {
  const { t } = useLanguage();
  const connection = useContext(ConnectionContext);
  const nemuLink = useNemuLink();
  const isTabActive = useIsTabActive();
  const [suggestedChannels, setSuggestedChannels] = useState<{
    id: number;
    channels: number[];
  } | null>(null);

  const {
    isAvailable,
    status,
    keyStatus,
    packetStats,
    frequencyScan,
    rfSurvey,
    isLoading,
    isMutating,
    error,
    refreshAll,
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
  } = nemuLink;

  // Poll 80ch scan progress while scanning and this tab is active.
  useEffect(() => {
    if (!isAvailable || !isTabActive || !frequencyScan.running) {
      return;
    }
    let cancelled = false;
    let inFlight = false;

    const pollOnce = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        await loadFrequencyScanResults();
      } finally {
        inFlight = false;
      }
    };

    void pollOnce();
    const timer = setInterval(() => {
      void pollOnce();
    }, SCAN_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    isAvailable,
    isTabActive,
    frequencyScan.running,
    loadFrequencyScanResults,
  ]);

  const isBusy = isLoading || isMutating;
  const caps = status?.capabilities;

  return (
    <div className="app-page p-4 sm:p-6 h-full">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="page-header flex flex-wrap items-center justify-between gap-x-6 gap-y-4 mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:block p-2 rounded-lg bg-[var(--color-electric)]/10 border border-[var(--color-electric)]/20">
              <IconBroadcast
                size={24}
                className="text-[var(--color-electric)]"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-medium text-[var(--color-text)]">
                nemu-link
              </h1>
              <p className="page-header-description text-sm text-[var(--color-text-muted)]">
                {t(
                  "Manage 2.4GHz ESB radio mode, keys, telemetry, 80ch scan, and RF survey",
                )}
              </p>
            </div>
          </div>
          {connection.isConnected && isAvailable && (
            <div className="page-header-actions flex flex-wrap items-center gap-2">
              <ResponsiveButton
                label={t("Refresh")}
                title={t("Read nemu-link status, keys, and statistics again")}
                className="btn-ghost flex items-center gap-2"
                onClick={() => void refreshAll()}
                disabled={isBusy}
                aria-label={t("Refresh nemu-link")}
              >
                <IconRefresh
                  size={16}
                  className={isLoading ? "animate-spin" : ""}
                />
              </ResponsiveButton>
            </div>
          )}
        </div>

        {/* Unavailable notice */}
        {!isAvailable && !isLoading && (
          <div className="mb-6 p-4 rounded-lg bg-[var(--color-border)] border border-[var(--color-border-hover)] flex items-start gap-3">
            <div className="p-2">
              <IconAlertTriangleFilled size={24} className="text-amber-500" />
            </div>
            <p className="min-w-0 flex-1 text-sm text-[var(--color-text-muted)]">
              {t(
                "nemu-link RPC subsystem (nemu_link) is not available on this device.",
              )}
              <br />
              {t(
                "Enable CONFIG_ZMK_NEMU_LINK_RPC=y in your firmware with zmk-module-nemu-link-rpc.",
              )}
            </p>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div
            className="glass-card p-4 mb-4 border-red-500/25 bg-red-500/10"
            role="alert"
          >
            <p className="text-sm text-red-400">⚠️ {t(error)}</p>
          </div>
        )}

        {isAvailable && isLoading && !status && (
          <LoadingIndicator
            className="mb-4"
            label={t("Loading nemu-link status...")}
          />
        )}

        {isAvailable && (
          <div className="space-y-6">
            <NemuLinkStatusSection
              status={status}
              connectionMethod={connection.connectionMethod ?? null}
              isBusy={isBusy}
              onSetRadioMode={setRadioMode}
            />

            <NemuLinkKeySection
              keyStatus={keyStatus}
              supported={caps ? caps.keyProvision : true}
              rfSurveyBusy={Boolean(status?.rfSurveyBusy)}
              isBusy={isBusy}
              suggestedChannels={suggestedChannels}
              onRefresh={loadKeyStatus}
              onProvisionKey={provisionKey}
              onUpdateChannels={updateChannels}
              onClearKey={clearKey}
            />

            <NemuLinkTelemetrySection
              batteries={status?.batteries ?? []}
              batterySupported={caps ? caps.batteryStatus : true}
              packetStats={packetStats}
              packetStatsSupported={caps ? caps.packetStats : true}
              hopChannels={status?.hopChannels ?? []}
              isBusy={isBusy}
              onLoadPacketStats={loadPacketStats}
              onResetPacketStats={resetPacketStats}
            />

            <NemuLinkFrequencyScanSection
              scan={frequencyScan}
              supported={caps ? caps.frequencyScan : true}
              hopChannels={status?.hopChannels ?? []}
              isBusy={isBusy}
              onStartScan={startFrequencyScan}
              onStopScan={stopFrequencyScan}
              onReadResults={loadFrequencyScanResults}
              onApplyRecommendedChannels={(chs) =>
                setSuggestedChannels((prev) => ({
                  id: (prev?.id ?? 0) + 1,
                  channels: chs,
                }))
              }
            />

            <NemuLinkRfSurveySection
              rfSurvey={rfSurvey}
              supported={caps ? caps.rfSurvey : true}
              isBusy={isBusy}
              onGetReport={getRfSurvey}
              onSetReport={setRfSurvey}
            />
          </div>
        )}
      </div>
    </div>
  );
}
