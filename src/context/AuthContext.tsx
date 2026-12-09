import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { getDoc, onSnapshot } from 'firebase/firestore';
import { auth, isFirebaseConfigured } from '@/firebase/config';
import {
  authSettingsRef,
  residentPortalDocRef,
  userDocRef,
} from '@/firebase/collections';
import { errorKey } from '@/lib/errors';
import { normalizePhoneNumber, phoneAuthEmail } from '@/lib/phoneAuth';
import {
  residentPortalFromData,
  type ResidentPortalSnapshot,
} from '@/lib/residentPortal';
import type { TranslationKey } from '@/lib/i18n';
import type { AppUser } from '@/types/models';

const PHONE_SESSION_KEY = 'building-ledger.phoneSession';

function readPhoneSession(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PHONE_SESSION_KEY);
    if (!raw) return null;
    return normalizePhoneNumber(raw);
  } catch {
    return null;
  }
}

function writePhoneSession(phone: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (phone) {
      window.localStorage.setItem(PHONE_SESSION_KEY, phone);
    } else {
      window.localStorage.removeItem(PHONE_SESSION_KEY);
    }
  } catch {
    /* storage blocked — phone session will not survive a reload */
  }
}

function createAuthError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

export type AuthMode = 'password' | 'phone' | null;

interface AuthValue {
  firebaseUser: User | null;
  profile: AppUser | null;
  phonePortal: ResidentPortalSnapshot | null;
  authMode: AuthMode;
  isAuthenticated: boolean;
  canChangePassword: boolean;
  residentPasswordRequired: boolean;
  authPolicyReady: boolean;
  loading: boolean;
  isAdmin: boolean;
  hasAccess: boolean;
  profileError: TranslationKey | null;
  signIn: (identifier: string, password: string) => Promise<void>;
  signInWithPhone: (identifier: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [profileReady, setProfileReady] = useState(!isFirebaseConfigured);
  const [profileError, setProfileError] = useState<TranslationKey | null>(null);

  const [residentPasswordRequired, setResidentPasswordRequired] = useState(true);
  const [authPolicyReady, setAuthPolicyReady] = useState(!isFirebaseConfigured);
  const [phoneSession, setPhoneSession] = useState<string | null>(() => readPhoneSession());
  const [phonePortal, setPhonePortal] = useState<ResidentPortalSnapshot | null>(null);
  const [phonePortalReady, setPhonePortalReady] = useState(
    !isFirebaseConfigured || readPhoneSession() === null,
  );

  // Public auth policy: determines whether residents can sign in with phone only.
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsubscribe = onSnapshot(
      authSettingsRef(),
      (snapshot) => {
        const required = !snapshot.exists()
          || snapshot.data().residentPasswordRequired !== false;
        setResidentPasswordRequired(required);
        setAuthPolicyReady(true);
      },
      () => {
        setResidentPasswordRequired(true);
        setAuthPolicyReady(true);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        writePhoneSession(null);
        setPhoneSession(null);
        setPhonePortal(null);
        setPhonePortalReady(true);
      } else {
        setProfile(null);
        setProfileError(null);
        setProfileReady(true);
      }
    });
  }, []);

  // Live profile for password-authenticated Firebase accounts.
  useEffect(() => {
    if (!firebaseUser) return;
    setProfileReady(false);
    const unsubscribe = onSnapshot(
      userDocRef(firebaseUser.uid),
      (snapshot) => {
        setProfile(snapshot.exists() ? snapshot.data() : null);
        setProfileError(null);
        setProfileReady(true);
      },
      (error) => {
        setProfile(null);
        setProfileError(errorKey(error));
        setProfileReady(true);
      },
    );
    return unsubscribe;
  }, [firebaseUser]);

  // Live portal snapshot for phone-only resident sessions.
  useEffect(() => {
    if (!isFirebaseConfigured || firebaseUser || !phoneSession) {
      setPhonePortal(null);
      setPhonePortalReady(true);
      return;
    }
    if (!authPolicyReady) return;
    if (residentPasswordRequired) {
      writePhoneSession(null);
      setPhoneSession(null);
      setPhonePortal(null);
      setPhonePortalReady(true);
      return;
    }

    setPhonePortalReady(false);
    const unsubscribe = onSnapshot(
      residentPortalDocRef(phoneSession),
      (snapshot) => {
        if (!snapshot.exists()) {
          writePhoneSession(null);
          setPhoneSession(null);
          setPhonePortal(null);
          setPhonePortalReady(true);
          return;
        }
        const parsed = residentPortalFromData(phoneSession, snapshot.data());
        if (!parsed) {
          writePhoneSession(null);
          setPhoneSession(null);
          setPhonePortal(null);
          setPhonePortalReady(true);
          return;
        }
        setPhonePortal(parsed);
        setPhonePortalReady(true);
      },
      () => {
        writePhoneSession(null);
        setPhoneSession(null);
        setPhonePortal(null);
        setPhonePortalReady(true);
      },
    );
    return unsubscribe;
  }, [firebaseUser, phoneSession, authPolicyReady, residentPasswordRequired]);

  const signIn = useCallback(async (identifier: string, password: string) => {
    await signInWithEmailAndPassword(auth, phoneAuthEmail(identifier), password);
    writePhoneSession(null);
    setPhoneSession(null);
    setPhonePortal(null);
    setPhonePortalReady(true);
  }, []);

  const signInWithPhone = useCallback(async (identifier: string) => {
    const phone = normalizePhoneNumber(identifier);
    let snapshot;
    try {
      snapshot = await getDoc(residentPortalDocRef(phone));
    } catch (error) {
      if (errorKey(error) === 'errors.permission') {
        throw createAuthError('app/password-required', 'Password sign-in is required.');
      }
      throw error;
    }
    if (!snapshot.exists()) {
      throw createAuthError('app/phone-not-registered', 'Phone number is not registered.');
    }
    const parsed = residentPortalFromData(phone, snapshot.data());
    if (!parsed) {
      throw createAuthError('app/phone-not-registered', 'Phone number is not registered.');
    }
    if (!parsed.active) {
      throw createAuthError('app/account-inactive', 'This account has been deactivated.');
    }
    writePhoneSession(phone);
    setPhoneSession(phone);
    setPhonePortal(parsed);
    setPhonePortalReady(true);
    setResidentPasswordRequired(false);
  }, []);

  const signOut = useCallback(async () => {
    writePhoneSession(null);
    setPhoneSession(null);
    setPhonePortal(null);
    setPhonePortalReady(true);
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const user = auth.currentUser;
    if (!user?.email) throw new Error('No password account is signed in.');
    await reauthenticateWithCredential(
      user,
      EmailAuthProvider.credential(user.email, currentPassword),
    );
    await updatePassword(user, newPassword);
  }, []);

  const activePhonePortal = !firebaseUser && phoneSession ? phonePortal : null;
  const effectiveProfile = firebaseUser ? profile : (activePhonePortal?.profile ?? null);
  const authMode: AuthMode = firebaseUser ? 'password' : activePhonePortal ? 'phone' : null;
  const isAuthenticated = Boolean(firebaseUser || activePhonePortal);
  // Admin privileges always require a real password-authenticated Firebase user.
  const isAdmin = Boolean(
    firebaseUser && effectiveProfile && effectiveProfile.active && effectiveProfile.role === 'admin',
  );
  const hasAccess = Boolean(effectiveProfile && effectiveProfile.active);
  const canChangePassword = Boolean(firebaseUser);
  const loading =
    !authReady ||
    (firebaseUser !== null && !profileReady) ||
    (firebaseUser === null &&
      phoneSession !== null &&
      (!authPolicyReady || (!residentPasswordRequired && !phonePortalReady)));

  const value = useMemo<AuthValue>(
    () => ({
      firebaseUser,
      profile: effectiveProfile,
      phonePortal: activePhonePortal,
      authMode,
      isAuthenticated,
      canChangePassword,
      residentPasswordRequired,
      authPolicyReady,
      loading,
      isAdmin,
      hasAccess,
      profileError: firebaseUser ? profileError : null,
      signIn,
      signInWithPhone,
      signOut,
      changePassword,
    }),
    [
      firebaseUser,
      effectiveProfile,
      activePhonePortal,
      authMode,
      isAuthenticated,
      canChangePassword,
      residentPasswordRequired,
      authPolicyReady,
      loading,
      isAdmin,
      hasAccess,
      profileError,
      signIn,
      signInWithPhone,
      signOut,
      changePassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
