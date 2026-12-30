import {initializeApp, getApps} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId,
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = dbInstance;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export function formatGoogleAuthError(err: unknown, lang: 'en' | 'ur' = 'en'): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code || '')
      : err instanceof Error
        ? err.message
        : String(err);

  if (code.includes('auth/internal-error')) {
    return lang === 'ur'
      ? 'Google سائن ان بلاک یا نامکمل ہے (auth/internal-error)۔ یہ عام طور پر APK/EXE، iframe، یا غیر مجاز ڈومین پر ہوتا ہے۔ آپ فوری طور پر اوپر "سائن ان / نیا اکاؤنٹ / لنک کوڈ" سے تمام ڈیوائسز (آف لائن + رئیل ٹائم) سنک کر سکتے ہیں۔'
      : 'Google Sign-In hit auth/internal-error (usually caused by an unauthorized domain, blocked third-party cookies/popup, or running inside APK/EXE WebView). Use the built-in Username / Password & Link Code sync above for reliable Web + APK + EXE offline-first sync.';
  }
  if (code.includes('auth/unauthorized-domain')) {
    return lang === 'ur'
      ? 'یہ ڈومین Firebase Authorized Domains میں شامل نہیں ہے۔ Firebase Console → Authentication → Settings → Authorized domains میں یہ ڈومین شامل کریں، یا اوپر یوزرنیم/پاس ورڈ سنک استعمال کریں۔'
      : 'This domain is not authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains, or use Username / Password & Link Code sync above.';
  }
  if (code.includes('auth/popup-blocked')) {
    return lang === 'ur'
      ? 'براؤزر نے Google پاپ اپ بلاک کر دیا۔ پاپ اپ کی اجازت دیں یا اوپر یوزرنیم/پاس ورڈ سنک استعمال کریں۔'
      : 'Browser blocked the Google Sign-In popup. Allow popups for this site or use Username / Password sync above.';
  }
  if (code.includes('auth/popup-closed-by-user')) {
    return lang === 'ur'
      ? 'Google سائن ان ونڈو بند کر دی گئی۔ دوبارہ کوشش کریں۔'
      : 'Google Sign-In popup was closed before completing.';
  }
  return lang === 'ur'
    ? `Google سائن ان ناکام: ${code}`
    : `Google Sign-In failed: ${code}`;
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

export const firebaseProjectInfo = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
};
