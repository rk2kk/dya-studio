import { useState } from "react";
import {
  IconDice5,
  IconEye,
  IconEyeOff,
  IconKey,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import {
  KeyProvisionState,
  type GetKeyStatusResponse,
} from "../../proto/zmk/nemu_link/nemu_link";
import { useLanguage } from "../../hooks/useLanguage";
import {
  SectionCard,
  SectionSummaryBadge,
} from "../troubleshooting/SectionCard";
import { ResponsiveButton } from "../ResponsiveButton";
import {
  NEMU_LINK_ADDRESS_SIZE,
  NEMU_LINK_KEY_SIZE,
  formatBytesHex,
  formatUint32Hex,
  generateRandomAddress,
  generateRandomKey,
  isValidRadioAddress,
  isZeroAddress,
  parseEvenChannels,
  parseHexBytes,
} from "../../lib/nemuLink";
import type {
  ClearKeyInput,
  ProvisionKeyInput,
  UpdateChannelsInput,
} from "../../hooks/useNemuLink";

interface NemuLinkKeySectionProps {
  keyStatus: GetKeyStatusResponse | null;
  supported: boolean;
  rfSurveyBusy: boolean;
  isBusy: boolean;
  suggestedChannels?: { id: number; channels: number[] } | null;
  onRefresh: () => Promise<unknown>;
  onProvisionKey: (input: ProvisionKeyInput) => Promise<boolean>;
  onUpdateChannels: (input: UpdateChannelsInput) => Promise<boolean>;
  onClearKey: (input?: ClearKeyInput) => Promise<boolean>;
}

function stateBadge(
  state: KeyProvisionState,
  t: (k: string) => string,
): { label: string; tone: "ok" | "amber" | "red" } {
  switch (state) {
    case KeyProvisionState.KEY_PROVISION_STATE_READY:
      return { label: t("READY"), tone: "ok" };
    case KeyProvisionState.KEY_PROVISION_STATE_BUSY:
      return { label: t("BUSY"), tone: "amber" };
    case KeyProvisionState.KEY_PROVISION_STATE_ERROR:
      return { label: t("ERROR"), tone: "red" };
    default:
      return { label: t("EMPTY"), tone: "amber" };
  }
}

export function NemuLinkKeySection({
  keyStatus,
  supported,
  rfSurveyBusy,
  isBusy,
  suggestedChannels,
  onRefresh,
  onProvisionKey,
  onUpdateChannels,
  onClearKey,
}: NemuLinkKeySectionProps) {
  const { t } = useLanguage();
  const [pskHex, setPskHex] = useState("");
  const [showPsk, setShowPsk] = useState(false);
  const [addressHex, setAddressHex] = useState("");
  const [provisionChannelsText, setProvisionChannelsText] = useState("48");
  const [updateChannelsText, setUpdateChannelsText] = useState("48");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Adjust local form state during render when firmware channels or scan
  // recommendations change, matching TabNavigation's React 19 pattern.
  const currentChannelsStr = keyStatus?.channels.join(", ") ?? "";
  const [prevChannelsStr, setPrevChannelsStr] = useState(currentChannelsStr);
  if (currentChannelsStr !== prevChannelsStr) {
    setPrevChannelsStr(currentChannelsStr);
    if (currentChannelsStr) {
      setUpdateChannelsText(currentChannelsStr);
    }
  }

  const suggestedId = suggestedChannels?.id ?? null;
  const [prevSuggestedId, setPrevSuggestedId] = useState<number | null>(
    suggestedId,
  );
  if (suggestedId !== prevSuggestedId) {
    setPrevSuggestedId(suggestedId);
    if (suggestedChannels && suggestedChannels.channels.length > 0) {
      const joined = suggestedChannels.channels.join(", ");
      setProvisionChannelsText(joined);
      setUpdateChannelsText(joined);
      setFeedback(
        t("Applied scan channels ({{channels}}) to channel fields.", {
          channels: joined,
        }),
      );
    }
  }

  const badge = keyStatus ? stateBadge(keyStatus.state, t) : null;

  const handleGenerateKey = () => {
    setPskHex(formatBytesHex(generateRandomKey()));
    setShowPsk(true);
    setValidationError(null);
  };

  const handleGenerateAddress = () => {
    setAddressHex(formatBytesHex(generateRandomAddress(), ":"));
    setValidationError(null);
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setFeedback(null);

    const keyBytes = parseHexBytes(pskHex);
    if (!keyBytes || keyBytes.length !== NEMU_LINK_KEY_SIZE) {
      setValidationError(
        t("PSK must be exactly 16 bytes (32 hexadecimal characters)."),
      );
      return;
    }

    let addressBytes: Uint8Array | undefined;
    if (addressHex.trim().length > 0) {
      const parsedAddr = parseHexBytes(addressHex);
      if (!parsedAddr || parsedAddr.length !== NEMU_LINK_ADDRESS_SIZE) {
        setValidationError(
          t("Radio address must be 4 bytes (8 hex characters) or left empty."),
        );
        return;
      }
      if (!isValidRadioAddress(parsedAddr)) {
        setValidationError(t("Radio address cannot be all 00 or all FF."));
        return;
      }
      addressBytes = parsedAddr;
    }

    const parsedCh = parseEvenChannels(provisionChannelsText);
    if (!parsedCh.ok) {
      setValidationError(t(parsedCh.error));
      return;
    }

    const ok = await onProvisionKey({
      key: keyBytes,
      address: addressBytes,
      channels: parsedCh.channels,
    });
    if (ok) {
      setFeedback(t("Key provisioning accepted."));
    }
  };

  const handleUpdateChannels = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setFeedback(null);

    const parsedCh = parseEvenChannels(updateChannelsText);
    if (!parsedCh.ok) {
      setValidationError(t(parsedCh.error));
      return;
    }

    const ok = await onUpdateChannels({ channels: parsedCh.channels });
    if (ok) {
      setFeedback(t("Channel list updated."));
    }
  };

  const handleConfirmClear = async () => {
    setConfirmClearOpen(false);
    setValidationError(null);
    setFeedback(null);
    const ok = await onClearKey();
    if (ok) {
      setFeedback(t("Stored key, address, and channels cleared."));
    }
  };

  const isKeyReady =
    keyStatus?.state === KeyProvisionState.KEY_PROVISION_STATE_READY;

  return (
    <>
      <SectionCard
        icon={<IconKey size={20} className="text-[var(--color-electric)]" />}
        title={t("Key, Address & Channel Management")}
        subtitle={t(
          "Provision 16-byte PSK, radio address, and hopping channels (even 0-80)",
        )}
        defaultOpen
        summary={
          badge && (
            <SectionSummaryBadge tone={badge.tone}>
              {badge.label}
            </SectionSummaryBadge>
          )
        }
        actions={
          supported && (
            <ResponsiveButton
              label={t("Refresh")}
              onClick={() => void onRefresh()}
              disabled={isBusy}
              className="btn-ghost flex items-center gap-2 text-sm"
              aria-label={t("Refresh key status")}
            >
              <IconRefresh size={14} />
            </ResponsiveButton>
          )
        }
      >
        {!supported ? (
          <p className="text-sm text-[var(--color-text-muted)]">
            {t("Key provisioning is not supported by this firmware.")}
          </p>
        ) : (
          <div className="space-y-5">
            {rfSurveyBusy && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                {t(
                  "RF survey is currently busy. Key and channel writes will be rejected until it finishes.",
                )}
              </div>
            )}

            {validationError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-400">
                {validationError}
              </div>
            )}

            {feedback && (
              <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/25 text-xs text-green-400">
                {feedback}
              </div>
            )}

            {/* Current key status summary */}
            <div className="grid grid-cols-2 tablet:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Provision State")}
                </p>
                <p
                  className="font-mono text-sm text-[var(--color-text)]"
                  data-testid="nemu-key-state"
                >
                  {badge ? badge.label : "—"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Fingerprint")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {keyStatus ? formatUint32Hex(keyStatus.fingerprint) : "—"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Radio Address")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {keyStatus && !isZeroAddress(keyStatus.address)
                    ? formatBytesHex(keyStatus.address, ":")
                    : t("Not set")}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Configured Channels")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {keyStatus && keyStatus.channels.length > 0
                    ? keyStatus.channels.join(", ")
                    : "—"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Challenge / Sequence")}
                </p>
                <p className="font-mono text-xs text-[var(--color-text)]">
                  {keyStatus
                    ? `${formatUint32Hex(keyStatus.challenge)} / #${keyStatus.sequence}`
                    : "—"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Error Code")}
                </p>
                <p
                  className={`font-mono text-sm ${
                    keyStatus && keyStatus.errorCode !== 0
                      ? "text-red-400"
                      : "text-[var(--color-text)]"
                  }`}
                >
                  {keyStatus ? keyStatus.errorCode : "—"}
                </p>
              </div>
            </div>

            {/* Provision Key form */}
            <form
              onSubmit={(e) => void handleProvision(e)}
              className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] space-y-3"
            >
              <h3 className="text-sm font-medium text-[var(--color-text)]">
                {t("Provision Key")}
              </h3>
              <div className="space-y-2">
                <label className="block text-xs text-[var(--color-text-muted)]">
                  {t("16-byte PSK (32 hex chars)")}
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type={showPsk ? "text" : "password"}
                    value={pskHex}
                    onChange={(e) => setPskHex(e.target.value)}
                    placeholder="00112233445566778899AABBCCDDEEFF"
                    aria-label={t("16-byte PSK (32 hex chars)")}
                    className="input-field flex-1 min-w-[200px] font-mono text-xs"
                    disabled={isBusy}
                  />
                  <button
                    type="button"
                    className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1"
                    onClick={() => setShowPsk((v) => !v)}
                    aria-label={showPsk ? t("Hide PSK") : t("Show PSK")}
                  >
                    {showPsk ? <IconEyeOff size={14} /> : <IconEye size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1"
                    onClick={handleGenerateKey}
                    disabled={isBusy}
                  >
                    <IconDice5 size={14} />
                    {t("Generate")}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 tablet:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs text-[var(--color-text-muted)]">
                    {t("Radio Address (optional, 4 bytes hex)")}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={addressHex}
                      onChange={(e) => setAddressHex(e.target.value)}
                      placeholder="AA:BB:CC:DD"
                      aria-label={t("Radio Address (optional, 4 bytes hex)")}
                      className="input-field flex-1 font-mono text-xs"
                      disabled={isBusy}
                    />
                    <button
                      type="button"
                      className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1"
                      onClick={handleGenerateAddress}
                      disabled={isBusy}
                    >
                      <IconDice5 size={14} />
                      {t("Random")}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs text-[var(--color-text-muted)]">
                    {t("Hop Channels (1-3 even numbers, 0-80)")}
                  </label>
                  <input
                    type="text"
                    value={provisionChannelsText}
                    onChange={(e) => setProvisionChannelsText(e.target.value)}
                    placeholder="12, 48, 76"
                    aria-label={t("Provision hop channels")}
                    className="input-field w-full font-mono text-xs"
                    disabled={isBusy}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="btn-electric text-xs px-4 py-2"
                  disabled={isBusy || rfSurveyBusy}
                >
                  {t("Write Key & Channels")}
                </button>
              </div>
            </form>

            {/* Update channels only + Clear key */}
            <div className="grid grid-cols-1 tablet:grid-cols-2 gap-4">
              <form
                onSubmit={(e) => void handleUpdateChannels(e)}
                className="p-4 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] space-y-3"
              >
                <div>
                  <h3 className="text-sm font-medium text-[var(--color-text)]">
                    {t("Update Channels Only")}
                  </h3>
                  <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                    {t(
                      "Keep the existing PSK and address while changing 1-3 even channels.",
                    )}
                  </p>
                </div>
                <input
                  type="text"
                  value={updateChannelsText}
                  onChange={(e) => setUpdateChannelsText(e.target.value)}
                  placeholder="20, 60"
                  aria-label={t("Update channels")}
                  className="input-field w-full font-mono text-xs"
                  disabled={isBusy || !isKeyReady}
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="btn-ghost text-xs px-3 py-1.5 border border-[var(--color-border)]"
                    disabled={isBusy || rfSurveyBusy || !isKeyReady}
                  >
                    {t("Update Channels")}
                  </button>
                </div>
              </form>

              <div className="p-4 rounded-lg bg-[var(--color-surface)] border border-red-500/20 flex flex-col justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-[var(--color-text)]">
                    {t("Clear Key Record")}
                  </h3>
                  <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                    {t(
                      "Erase the stored PSK, radio address, and channel configuration from this device.",
                    )}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn-ghost text-xs px-3 py-1.5 text-red-400 hover:text-red-300 border border-red-500/30 flex items-center gap-1.5"
                    onClick={() => setConfirmClearOpen(true)}
                    disabled={isBusy || rfSurveyBusy}
                  >
                    <IconTrash size={14} />
                    {t("Clear Key")}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {confirmClearOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nemu-clear-key-dialog-title"
        >
          <div className="glass-card p-6 max-w-md mx-4 border-red-500/25 bg-[var(--color-surface)]">
            <h3
              id="nemu-clear-key-dialog-title"
              className="text-base font-medium text-[var(--color-text)] mb-2"
            >
              {t("Clear stored nemu-link key?")}
            </h3>
            <p className="text-sm text-[var(--color-text-secondary)] mb-4">
              {t(
                "This erases the 16-byte PSK, radio address, and channel list on the device. You will need to re-provision both dongle and keyboard halves.",
              )}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className="btn-ghost text-sm px-4 py-2"
                onClick={() => setConfirmClearOpen(false)}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-red-500 hover:bg-red-600 transition-colors"
                onClick={() => void handleConfirmClear()}
              >
                {t("Clear Key")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
