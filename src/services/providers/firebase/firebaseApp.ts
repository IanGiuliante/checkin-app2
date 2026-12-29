import { initializeApp, getApps, deleteApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseApp =
  getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const firebaseAuth = getAuth(firebaseApp);
export const firebaseDb = getFirestore(firebaseApp);

/**
 * Crea una app secundaria temporal para dar de alta usuarios en Firebase Auth
 * desde el panel SuperAdmin o Admin (alta de cuenta Kiosco) sin cerrar la sesión actual.
 * 100% compatible con plan gratuito Spark (sin Cloud Functions ni Firebase Storage).
 */
export async function withSecondaryAuth<T>(
  fn: (secondaryAuth: Auth) => Promise<T>
): Promise<T> {
  const secondaryName = `secondary-auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    return await fn(secondaryAuth);
  } finally {
    try {
      await secondaryAuth.signOut();
    } catch {
      // Ignorar si no hubo sesión iniciada
    }
    await deleteApp(secondaryApp);
  }
}
