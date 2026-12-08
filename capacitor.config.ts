import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.base6972dcae305936a313eddb67.app',
  appName: 'Habibi Sanctuary',
  webDir: 'dist',
  backgroundColor: '#0b0614',
  android: {
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    useLegacyBridge: false,
    backgroundColor: '#0b0614'
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_sanctuary',
      iconColor: '#10b981',
      presentationOptions: ['badge', 'sound', 'banner', 'list']
    },
    CapacitorHttp: {
      enabled: false
    }
  },
  server: {
    androidScheme: 'https',
    cleartext: true,
    allowNavigation: [
      'ais-pre-76pavphwwrsnvxct7fkfit-271069005357.europe-west3.run.app',
      'ais-dev-76pavphwwrsnvxct7fkfit-271069005357.europe-west3.run.app',
      '*.run.app',
      'habibi-hub.netlify.app',
      '*.netlify.app',
      'accounts.google.com',
      '*.firebaseapp.com',
      '*.googleapis.com',
      '*.gstatic.com'
    ]
  }
};

export default config;

