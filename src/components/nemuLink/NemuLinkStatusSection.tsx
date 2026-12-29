import { useState } from "react";
import {
  IconAlertTriangle,
  IconBluetooth,
  IconBroadcast,
  IconCheck,
  IconRadio,
  IconUsb,
} from "@tabler/icons-react";
import {
  DeviceRole,
  RadioMode,
  type GetStatusResponse,
} from "../../proto/zmk/nemu_link/nemu_link";
import { useLanguage } from "../../hooks/useLanguage";

interface NemuLinkStatusSectionProps {
  status: GetStatusResponse | null;
  connectionMethod: string | null;
  isBusy: boolean;
  onSetRadioMode: (
    mode: RadioMode,
    broadcastToPeers: boolean,
  ) => Promise<boolean>;
}

function roleLabel(role: DeviceRole, t: (k: string) => string): string {
  switch (role) {
    case DeviceRole.DEVICE_ROLE_DONGLE:
      return t("Dongle");
    case DeviceRole.DEVICE_ROLE_PERIPHERAL:
      return t("Peripheral");
    default:
      return t("Unknown");
  }
}

function radioModeLabel(mode: RadioMode, t: (k: string) => string): string {
  switch (mode) {
    case RadioMode.RADIO_MODE_ESB:
      return "2.4GHz (ESB)";
    case RadioMode.RADIO_MODE_BLE:
      return "BLE";
    default:
      return t("Unknown");
  }
}

function connectionMethodLabel(
  method: string | null,
  t: (k: string) => string,
): string {
  switch (method) {
    case "serial":
    case "webusb":
    case "usb":
      return "USB";
    case "ble":
    case "bluetooth":
      return "BLE";
    case "demo":
      return "Demo";
    default:
      return method ? method.toUpperCase() : t("Unknown");
  }
}

export function NemuLinkStatusSection({
  status,
  connectionMethod,
  isBusy,
  onSetRadioMode,
}: NemuLinkStatusSectionProps) {
  const { t } = useLanguage();
  const [broadcastToPeers, setBroadcastToPeers] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{
    mode: RadioMode;
    broadcast: boolean;
  } | null>(null);

  const caps = status?.capabilities;
  const activeMode = status?.activeMode ?? RadioMode.RADIO_MODE_UNKNOWN;
  const canSwitchMode = caps ? caps.modeSwitch : true;
  const canBroadcast = Boolean(caps?.peerModeSwitch);

  const requestModeChange = (mode: RadioMode, broadcast: boolean) => {
    setPendingSwitch({ mode, broadcast });
  };

  const confirmModeChange = async () => {
    if (!pendingSwitch) return;
    const { mode, broadcast } = pendingSwitch;
    setPendingSwitch(null);
    await onSetRadioMode(mode, broadcast);
  };

  const capabilityBadges: Array<{ label: string; supported: boolean }> = caps
    ? [
        { label: t("Mode switch"), supported: caps.modeSwitch },
        { label: t("Peer switch"), supported: caps.peerModeSwitch },
        { label: t("Key provision"), supported: caps.keyProvision },
        { label: t("Battery"), supported: caps.batteryStatus },
        { label: t("Packet stats"), supported: caps.packetStats },
        { label: t("80ch scan"), supported: caps.frequencyScan },
        { label: t("RF survey"), supported: caps.rfSurvey },
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Overview strip */}
      <div className="glass-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <IconRadio size={18} className="text-[var(--color-electric)]" />
            <h2 className="text-sm font-medium text-[var(--color-text)]">
              {t("Radio Status & Mode")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {caps?.mockBackend && (
              <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30">
                MOCK BACKEND
              </span>
            )}
            {status?.rfSurveyBusy && (
              <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {t("RF Survey Busy")}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 tablet:grid-cols-4 gap-3 mb-4">
          <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">
              {t("Active Radio Mode")}
            </p>
            <p
              className="text-sm font-medium text-[var(--color-text)]"
              data-testid="nemu-active-mode"
            >
              {radioModeLabel(activeMode, t)}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">
              {t("Device Role")}
            </p>
            <p className="text-sm font-medium text-[var(--color-text)]">
              {status ? roleLabel(status.role, t) : t("Unknown")}
              {status !== null && (
                <span className="ml-1.5 text-xs font-mono text-[var(--color-text-muted)]">
                  #{status.deviceId}
                </span>
              )}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">
              {t("Studio Link")}
            </p>
            <p className="text-sm font-medium text-[var(--color-text)] flex items-center gap-1.5">
              <IconUsb size={14} className="text-[var(--color-text-muted)]" />
              {connectionMethodLabel(connectionMethod, t)}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">
              {t("Debug State")}
            </p>
            <p className="text-sm font-mono text-[var(--color-text)]">
              {status
                ? `0x${status.debugState.toString(16).padStart(2, "0").toUpperCase()}`
                : "—"}
            </p>
          </div>
        </div>

        {/* Hop channels */}
        {status && status.hopChannels.length > 0 && (
          <div className="mb-4">
            <p className="text-xs text-[var(--color-text-muted)] mb-1.5">
              {t("Active Hop Channels")}
            </p>
            <div className="flex flex-wrap gap-2">
              {status.hopChannels.map((ch, idx) => {
                const isActive = idx === status.activeChannelIndex;
                return (
                  <span
                    key={`${ch}-${idx}`}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono border ${
                      isActive
                        ? "bg-[var(--color-electric)]/20 border-[var(--color-electric)]/50 text-[var(--color-electric)] font-medium"
                        : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]"
                    }`}
                  >
                    CH {ch} ({2400 + ch} MHz)
                    {isActive ? ` · ${t("Active")}` : ""}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Radio mode switcher */}
        <div
          className="pt-4 border-t border-[var(--color-border)]"
          role="group"
          aria-labelledby="nemu-radio-mode-label"
        >
          <div className="flex flex-col tablet:flex-row tablet:items-center justify-between gap-4">
            <div>
              <h3
                id="nemu-radio-mode-label"
                className="text-sm font-medium text-[var(--color-text)]"
              >
                {t("Switch Radio Mode")}
              </h3>
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                {canSwitchMode
                  ? t("Switch between 2.4GHz ESB (nemu-link) and Bluetooth LE.")
                  : t(
                      "Runtime mode switching is not enabled in this firmware build.",
                    )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all ${
                  activeMode === RadioMode.RADIO_MODE_ESB
                    ? "bg-[var(--color-electric)]/20 border border-[var(--color-electric)]/40"
                    : "bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-border-hover)]"
                }`}
                aria-pressed={activeMode === RadioMode.RADIO_MODE_ESB}
                onClick={() =>
                  requestModeChange(RadioMode.RADIO_MODE_ESB, false)
                }
                disabled={isBusy || !canSwitchMode}
              >
                <IconBroadcast
                  size={16}
                  className={
                    activeMode === RadioMode.RADIO_MODE_ESB
                      ? "text-[var(--color-electric)]"
                      : "text-[var(--color-text-muted)]"
                  }
                />
                <span
                  className={`text-sm ${
                    activeMode === RadioMode.RADIO_MODE_ESB
                      ? "text-[var(--color-electric)] font-medium"
                      : "text-[var(--color-text-secondary)]"
                  }`}
                >
                  2.4GHz (ESB)
                </span>
                {activeMode === RadioMode.RADIO_MODE_ESB && (
                  <IconCheck size={14} className="text-[var(--color-neon)]" />
                )}
              </button>

              <button
                type="button"
                className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all ${
                  activeMode === RadioMode.RADIO_MODE_BLE
                    ? "bg-[var(--color-cyber)]/20 border border-[var(--color-cyber)]/40"
                    : "bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-border-hover)]"
                }`}
                aria-pressed={activeMode === RadioMode.RADIO_MODE_BLE}
                onClick={() =>
                  requestModeChange(RadioMode.RADIO_MODE_BLE, broadcastToPeers)
                }
                disabled={isBusy || !canSwitchMode}
              >
                <IconBluetooth
                  size={16}
                  className={
                    activeMode === RadioMode.RADIO_MODE_BLE
                      ? "text-[var(--color-cyber)]"
                      : "text-[var(--color-text-muted)]"
                  }
                />
                <span
                  className={`text-sm ${
                    activeMode === RadioMode.RADIO_MODE_BLE
                      ? "text-[var(--color-cyber)] font-medium"
                      : "text-[var(--color-text-secondary)]"
                  }`}
                >
                  BLE
                </span>
                {activeMode === RadioMode.RADIO_MODE_BLE && (
                  <IconCheck size={14} className="text-[var(--color-neon)]" />
                )}
              </button>
            </div>
          </div>

          {canBroadcast && (
            <label className="mt-3 flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={broadcastToPeers}
                onChange={(e) => setBroadcastToPeers(e.target.checked)}
                disabled={isBusy || !canSwitchMode}
                className="w-4 h-4 rounded accent-[var(--color-electric)]"
              />
              <span>
                {t(
                  "Also broadcast BLE switch request to connected peripherals (dongle only)",
                )}
              </span>
            </label>
          )}
        </div>

        {/* Capabilities strip */}
        {capabilityBadges.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[var(--color-border)] flex flex-wrap gap-1.5">
            {capabilityBadges.map((cap) => (
              <span
                key={cap.label}
                className={`px-2 py-0.5 rounded text-[11px] border ${
                  cap.supported
                    ? "bg-green-500/10 border-green-500/25 text-green-400"
                    : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-muted)] opacity-60"
                }`}
              >
                {cap.supported ? "✓ " : "— "}
                {cap.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Mode switch confirmation dialog */}
      {pendingSwitch && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nemu-mode-dialog-title"
        >
          <div className="glass-card p-6 max-w-md mx-4 border-yellow-500/20 bg-[var(--color-surface)]">
            <div className="flex items-start gap-3 mb-4">
              <IconAlertTriangle
                size={24}
                className="text-yellow-500 flex-shrink-0 mt-0.5"
              />
              <div>
                <h3
                  id="nemu-mode-dialog-title"
                  className="text-base font-medium text-[var(--color-text)] mb-2"
                >
                  {t("Switch radio mode to {{mode}}?", {
                    mode: radioModeLabel(pendingSwitch.mode, t),
                  })}
                </h3>
                <p className="text-sm text-[var(--color-text-secondary)] mb-2">
                  {t(
                    "Changing the radio mode may disconnect wireless Studio sessions. USB connections remain active.",
                  )}
                </p>
                {pendingSwitch.broadcast && (
                  <p className="text-xs text-amber-300">
                    {t(
                      "Connected peripherals will also be requested to switch back to BLE.",
                    )}
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                className="btn-ghost text-sm px-4 py-2"
                onClick={() => setPendingSwitch(null)}
                disabled={isBusy}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="btn-electric text-sm px-4 py-2"
                onClick={() => void confirmModeChange()}
                disabled={isBusy}
              >
                {t("Continue")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
