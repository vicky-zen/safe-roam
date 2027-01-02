export type SosDeliveryFormatResult = {
  readonly isError: boolean;
  readonly text: string;
  readonly isTerminal: boolean;
};

/**
 * Formats honest user-facing SOS delivery status text.
 * Identical for normal and covert duress sessions — never reveals duress state.
 * Keeps the emergency number (e.g. 112) visible in every state.
 */
export function formatSosDeliveryMessage(
  overallStatus: string | undefined,
  emergencyNumber = '112',
  unknownHint = ''
): SosDeliveryFormatResult {
  if (overallStatus === 'delivered') {
    return {
      isError: false,
      text: `Delivered to trusted contact(s).${unknownHint} Call ${emergencyNumber} if you need immediate help.`,
      isTerminal: true,
    };
  }
  if (overallStatus === 'sent') {
    return {
      isError: false,
      text: `Sent to provider — waiting for delivery confirmation.${unknownHint} Call ${emergencyNumber} if you need immediate help.`,
      isTerminal: false,
    };
  }
  if (overallStatus === 'no_contacts') {
    return {
      isError: true,
      text: `Not sent. No trusted contacts configured — nobody was notified. Call ${emergencyNumber}.${unknownHint}`,
      isTerminal: true,
    };
  }
  if (overallStatus === 'failed') {
    return {
      isError: true,
      text: `Not sent. Call ${emergencyNumber}.${unknownHint}`,
      isTerminal: true,
    };
  }
  return {
    isError: true,
    text: `Saved to retry. Not sent yet. Call ${emergencyNumber}.${unknownHint}`,
    isTerminal: false,
  };
}
