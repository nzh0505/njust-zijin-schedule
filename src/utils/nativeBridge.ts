import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';

export interface NjustSyncResult {
  success: boolean;
  cancelled?: boolean;
  code?: 'OK' | 'EMPTY_FIELDS' | 'INVALID_CREDENTIALS' | 'CAPTCHA_REQUIRED' | 'NETWORK_UNREACHABLE' | 'SESSION_EXPIRED';
  studentId?: string;
  studentName?: string;
  college?: string;
  campus?: 'xiaolingwei' | 'jiangyin';
  html?: string;
  examsHtml?: string;
  gradesHtml?: string;
  url?: string;
  message?: string;
}

export interface NjustSyncPluginInterface {
  loginWithCredentials(options: {
    studentId: string;
    password: string;
    baseUrl?: string;
  }): Promise<NjustSyncResult>;
  clearSession(): Promise<{ cleared: boolean }>;
  openPortalLogin(options: { url: string; title?: string }): Promise<NjustSyncResult>;
  silentRefresh(options: { url: string }): Promise<NjustSyncResult>;
  openExternalMap(options: { lat: number; lng: number; label: string }): Promise<{ opened: boolean }>;
}

export const NjustSyncPlugin = registerPlugin<NjustSyncPluginInterface>('NjustSync');

export const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export async function syncStatusBarTheme(hexColor: string, isDarkTheme: boolean) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setBackgroundColor({ color: hexColor });
    await StatusBar.setStyle({ style: isDarkTheme ? Style.Dark : Style.Dark });
  } catch {
    // ignore in browser
  }
}

export async function sendScheduleAlertNotification(title: string, body: string) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return;
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Math.floor(Date.now() % 1000000),
          title,
          body,
          schedule: { at: new Date(Date.now() + 800) },
          smallIcon: 'ic_stat_njust',
        },
      ],
    });
  } catch {
    // ignore if notifications unavailable
  }
}

export async function openMapNavigation(lat: number, lng: number, label: string) {
  if (isNativeAndroid()) {
    try {
      await NjustSyncPlugin.openExternalMap({ lat, lng, label });
      return;
    } catch {
      // fallback below
    }
  }
  const encoded = encodeURIComponent(label);
  const url = `https://uri.amap.com/marker?position=${lng},${lat}&name=${encoded}&coordinate=gaode&callnative=1`;
  window.open(url, '_blank', 'noopener,noreferrer');
}
