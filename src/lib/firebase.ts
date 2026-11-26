import { initializeApp, FirebaseOptions } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';

// Load optional local firebase-applet-config.json without failing builds when omitted in GitHub repos
const configModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
}) as Record<string, { default?: FirebaseOptions }>;

const fileConfig = Object.values(configModules)[0]?.default;

const envConfig: FirebaseOptions | undefined = import.meta.env.VITE_FIREBASE_API_KEY
  ? {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
    }
  : undefined;

const resolvedConfig = envConfig || fileConfig;

export const isFirebaseConfigured = Boolean(
  resolvedConfig?.apiKey && resolvedConfig?.projectId
);

let authInstance: Auth | null = null;
if (isFirebaseConfigured && resolvedConfig) {
  const app = initializeApp(resolvedConfig);
  authInstance = getAuth(app);
}

export const auth: Auth | null = authInstance;
export const googleAuthProvider = new GoogleAuthProvider();
