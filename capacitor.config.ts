import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cn.edu.njust.zijinschedule',
  appName: '紫金课表·南理工',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#5B2A86',
  },
  server: {
    androidScheme: 'https',
    cleartext: true,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      overlaysWebView: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_njust',
      iconColor: '#5B2A86',
    },
  },
};

export default config;
