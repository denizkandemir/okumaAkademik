import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';

import * as authService from './auth-service';
import type { AuthResponse, SignUpInput, StudentUser, User } from './types';

import { clearReward } from '@/features/game/reward-store';
import { clearReminder } from '@/features/reminder/reminder';
import {
  API_URL,
  API_URL_SOURCE,
  ApiError,
  setAuthToken,
  setUnauthorizedHandler,
  type ApiUrlSource,
} from '@/lib/api';
import * as storage from '@/lib/storage';

/**
 * Açılışta oturum doğrulaması bu süreden uzun sürerse yerel kullanıcıyla devam edilir.
 * Açılış ekranı bu istek bitene kadar açık kaldığından kısa tutulur.
 */
const SESSION_CHECK_TIMEOUT_MS = 4_000;

type AuthContextValue = {
  user: User | null;
  /** Kayıtlı oturum okunup doğrulanırken `true`. */
  isLoading: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  signOut: () => Promise<void>;
  /** Adı sunucuda değiştirir; üst çubuk ve selamlar hemen yeni adı gösterir. */
  updateName: (name: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = use(AuthContext);
  if (!value) {
    throw new Error('useAuth, <AuthProvider> içinde kullanılmalı.');
  }
  return value;
}

/** Öğrenci ekranları için: giriş yapan öğrenci, yoksa (ya da öğretmense) `null`. */
export function useStudentUser(): StudentUser | null {
  const { user } = useAuth();
  return user?.role === 'STUDENT' ? user : null;
}

/** Uygulamanın eski sürümünün kaydettiği kullanıcıda rol yoktur; o zaman herkes öğrenciydi. */
function withRole(stored: User | Omit<StudentUser, 'role'>): User {
  return 'role' in stored ? stored : { ...stored, role: 'STUDENT' };
}

async function persistSession({ token, user }: AuthResponse) {
  await storage.setItem(storage.StorageKeys.authToken, token);
  await storage.setJSON(storage.StorageKeys.authUser, user);
}

async function clearStoredSession() {
  await storage.removeItem(storage.StorageKeys.authToken);
  await storage.removeItem(storage.StorageKeys.authUser);
}

const API_URL_SOURCE_LABELS: Record<ApiUrlSource, string> = {
  env: '.env içindeki EXPO_PUBLIC_API_URL',
  metro: 'Metro sunucusunun adresi',
  default: 'varsayılan',
};

/** Geliştirmede, açılıştaki oturum kontrolü sunucuya ulaşamazsa nedenini tek uyarıyla bildirir. */
function warnUnreachableApi(error: unknown) {
  const pointsToSelf = /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API_URL);
  let hint =
    ' Sunucunun çalıştığını (cd server && npm run dev) ve telefonla aynı ağda olduğunu kontrol edin.';
  if (pointsToSelf && Platform.OS !== 'web') {
    hint =
      API_URL_SOURCE === 'env'
        ? ' Telefon "localhost"a ulaşamaz; .env içindeki EXPO_PUBLIC_API_URL satırını kaldırın (Metro adresi otomatik kullanılır) ya da bilgisayarın yerel ağ IP\'sini yazın.'
        : ' Telefon "localhost"a ulaşamaz; .env içinde EXPO_PUBLIC_API_URL ile bilgisayarın yerel ağ IP\'sini verin.';
  }
  console.warn(
    `Açılışta oturum doğrulanamadı. API adresi: ${API_URL} (${API_URL_SOURCE_LABELS[API_URL_SOURCE]}); kayıtlı kullanıcıyla devam ediliyor.${hint}`,
    error instanceof Error ? error.message : error,
  );
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const startSession = async (response: AuthResponse) => {
    await persistSession(response);
    setAuthToken(response.token);
    setUser(response.user);
  };

  /** Yalnızca cihazdaki oturumu siler; sunucuya istek atmaz (ör. 401 alındığında). */
  const clearLocalSession = async () => {
    setAuthToken(null);
    setUser(null);
    // Son dersin ödülü bir sonraki kullanıcıya taşınmasın.
    clearReward();
    await clearStoredSession().catch((error) => console.warn('Oturum silinemedi:', error));
    // Hatırlatma çocuğun adını taşır; bir sonraki kullanıcıya kalmasın.
    await clearReminder().catch((error) => console.warn('Hatırlatma silinemedi:', error));
    // "Yeniden merhaba" günde bir kez kuralı hesaba bağlı; sonraki kullanıcı da görebilsin.
    await storage
      .removeItem(storage.StorageKeys.welcomeBackShownOn)
      .catch((error) => console.warn('Geri dönüş işareti silinemedi:', error));
  };

  const signOut = async () => {
    try {
      await authService.signOut();
    } catch {
      // Sunucuya ulaşılamasa da cihazda çıkış yapılır; token 30 gün içinde kendiliğinden düşer.
    }
    await clearLocalSession();
  };

  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      const [token, storedUser] = await Promise.all([
        storage.getItem(storage.StorageKeys.authToken),
        storage.getJSON<User | Omit<StudentUser, 'role'>>(storage.StorageKeys.authUser),
      ]);
      if (!token || cancelled) return;
      setAuthToken(token);

      try {
        const freshUser = await authService.fetchCurrentUser({
          timeoutMs: SESSION_CHECK_TIMEOUT_MS,
        });
        if (cancelled) return;
        setUser(freshUser);
        await storage.setJSON(storage.StorageKeys.authUser, freshUser);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          await clearLocalSession();
          return;
        }
        // Ağ ya da sunucu hatası: çocuk internet yokken çıkışa atılmasın, yerel kullanıcıyla devam.
        if (__DEV__) warnUnreachableApi(error);
        if (storedUser) setUser(withRole(storedUser));
      }
    };

    restoreSession()
      .catch((error) => console.warn('Oturum yüklenemedi:', error))
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void clearLocalSession());
    return () => setUnauthorizedHandler(null);
  });

  const value: AuthContextValue = {
    user,
    isLoading,
    signIn: async (username, password) =>
      startSession(await authService.signIn({ username, password })),
    signUp: async (input) => startSession(await authService.signUp(input)),
    signOut,
    updateName: async (name) => {
      const updated = await authService.updateName(name);
      setUser(updated);
      await storage.setJSON(storage.StorageKeys.authUser, updated);
    },
  };

  return <AuthContext value={value}>{children}</AuthContext>;
}
