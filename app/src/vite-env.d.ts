interface ImportMetaEnv {
  readonly VITE_EMULATORS?: string;
  readonly VITE_FIREBASE_CONFIG?: string;
  readonly VITE_RECAPTCHA_SITE_KEY?: string;
  readonly VITE_PICKER_API_KEY?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_PICKER_APP_ID?: string;
  readonly VITE_FCM_VAPID_KEY?: string;
}

declare const __APP_VERSION__: string;
