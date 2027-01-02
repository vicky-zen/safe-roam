import { useState } from 'react';
import { BellOff, MapPinOff, MicOff, RefreshCw } from 'lucide-react';
import { BTN_SECONDARY } from '../../lib/ui';

export type PermissionKind = 'location' | 'notifications' | 'microphone';
export type BrowserEnv = 'ios-safari' | 'android-chrome' | 'installed-pwa';

const ENV_LABELS: Record<BrowserEnv, string> = {
  'ios-safari': 'iPhone Safari',
  'android-chrome': 'Android Chrome',
  'installed-pwa': 'Installed PWA',
};

const ENV_ORDER: BrowserEnv[] = ['ios-safari', 'android-chrome', 'installed-pwa'];

export function detectBrowserEnvironment(): BrowserEnv {
  if (typeof window === 'undefined') return 'ios-safari';
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
  if (isStandalone) return 'installed-pwa';

  const ua = nav.userAgent ?? '';
  if (/Android/i.test(ua)) return 'android-chrome';
  return 'ios-safari';
}

const PERMISSION_META: Record<
  PermissionKind,
  {
    defaultTitle: string;
    defaultReason: string;
    settingName: string;
    steps: Record<BrowserEnv, string[]>;
  }
> = {
  location: {
    defaultTitle: 'Location access is turned off',
    defaultReason:
      'SafeRoam needs permission to read your device location before it can attach coordinates.',
    settingName: 'Location',
    steps: {
      'ios-safari': [
        'Open the iPhone Settings app, then go to Privacy & Security > Location Services and make sure it is On.',
        'Scroll down to Safari Websites and select While Using the App.',
        'Return to Safari, tap the page menu icon (aA or icon left of the address bar), open Website Settings > Location, and choose Allow.',
      ],
      'android-chrome': [
        'Tap the tune/lock icon to the left of the address bar in Chrome.',
        'Tap Permissions > Location and choose Allow.',
        'If it is still blocked, open Android Settings > Apps > Chrome > Permissions > Location and select Allow only while using the app.',
      ],
      'installed-pwa': [
        'On iPhone: open Settings > SafeRoam (or Privacy & Security > Location Services > Safari Websites) and allow Location while using the app.',
        'On Android: press and hold the SafeRoam app icon, tap App info > Permissions > Location, and choose Allow only while using the app.',
        'Reopen SafeRoam from your Home Screen and tap Try again below.',
      ],
    },
  },
  notifications: {
    defaultTitle: 'Notifications are blocked',
    defaultReason:
      'SafeRoam cannot show check-in reminders or emergency status updates while notifications are blocked.',
    settingName: 'Notifications',
    steps: {
      'ios-safari': [
        'On iPhone, web notifications require adding SafeRoam to your Home Screen (Share > Add to Home Screen).',
        'Open iPhone Settings > Notifications > SafeRoam and turn on Allow Notifications.',
        'Return to SafeRoam and tap Try again below.',
      ],
      'android-chrome': [
        'Tap the tune/lock icon to the left of the address bar in Chrome.',
        'Tap Permissions > Notifications and switch it to Allow.',
        'If Notifications is turned off for Chrome, open Android Settings > Apps > Chrome > Notifications and enable it.',
      ],
      'installed-pwa': [
        'On iPhone: open Settings > Notifications > SafeRoam and switch Allow Notifications On.',
        'On Android: press and hold the SafeRoam app icon, tap App info > Notifications, and switch All SafeRoam notifications On.',
        'Return to SafeRoam and tap Try again below.',
      ],
    },
  },
  microphone: {
    defaultTitle: 'Microphone access is blocked',
    defaultReason:
      'SafeRoam needs microphone permission to record foreground audio evidence.',
    settingName: 'Microphone',
    steps: {
      'ios-safari': [
        'In Safari, tap the page menu icon (aA or icon left of the address bar).',
        'Open Website Settings > Microphone and choose Allow.',
        'If Safari still blocks it, check iPhone Settings > Privacy & Security > Microphone and allow Safari.',
      ],
      'android-chrome': [
        'Tap the tune/lock icon to the left of the address bar in Chrome.',
        'Tap Permissions > Microphone and choose Allow.',
        'If it is still blocked, open Android Settings > Apps > Chrome > Permissions > Microphone and select Allow only while using the app.',
      ],
      'installed-pwa': [
        'On iPhone: open Settings > Privacy & Security > Microphone (or Safari Website Settings) and allow SafeRoam.',
        'On Android: press and hold the SafeRoam app icon, tap App info > Permissions > Microphone, and choose Allow only while using the app.',
        'Reopen SafeRoam from your Home Screen and tap Try again below.',
      ],
    },
  },
};

export function PermissionRecovery({
  permission,
  onRetry,
  busy = false,
  title,
  reason,
}: {
  permission: PermissionKind;
  onRetry: () => void;
  busy?: boolean;
  title?: string;
  reason?: string;
}) {
  const [selectedEnv, setSelectedEnv] = useState<BrowserEnv>(() => detectBrowserEnvironment());
  const meta = PERMISSION_META[permission];
  const Icon =
    permission === 'location' ? MapPinOff : permission === 'notifications' ? BellOff : MicOff;

  return (
    <div
      role="region"
      aria-label={`How to re-enable ${meta.settingName}`}
      className="space-y-3 rounded-[14px] border border-sr-border-card bg-sr-inset p-4 text-sm text-sr-ink"
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="font-bold text-sr-ink [overflow-wrap:anywhere]">{title ?? meta.defaultTitle}</p>
          <p className="text-xs leading-relaxed text-sr-ink-secondary [overflow-wrap:anywhere]">
            {reason ?? meta.defaultReason}
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Choose your browser or app"
        className="flex flex-wrap gap-1.5"
      >
        {ENV_ORDER.map((env) => {
          const active = selectedEnv === env;
          return (
            <button
              key={env}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedEnv(env)}
              className={`min-h-[44px] rounded-[10px] border-[1.5px] px-3 py-2 text-xs font-bold transition-colors ${
                active
                  ? 'border-sr-brand-text bg-sr-brand-soft text-sr-brand-soft-ink'
                  : 'border-sr-border-control bg-sr-surface text-sr-ink-secondary hover:bg-sr-canvas'
              }`}
            >
              {ENV_LABELS[env]}
            </button>
          );
        })}
      </div>

      <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-sr-ink-secondary">
        {meta.steps[selectedEnv].map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          className={BTN_SECONDARY}
          disabled={busy}
          aria-busy={busy}
          onClick={onRetry}
        >
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{busy ? 'Checking…' : 'Try again'}</span>
        </button>
      </div>
    </div>
  );
}
