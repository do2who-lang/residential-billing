import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type TranslationKey } from '@/lib/i18n';

const state = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  residentPasswordRequired: false,
  signIn: vi.fn<(id: string, pw: string) => Promise<void>>(),
  signInWithPhone: vi.fn<(id: string) => Promise<void>>(),
  navigate: vi.fn(),
}));

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const index = state.cursor++;
    if (!(index in state.values)) {
      state.values[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    return [state.values[index] as T, (value: T) => { state.values[index] = value; }];
  },
}));
vi.mock('react-router-dom', () => ({
  Navigate: () => null,
  useNavigate: () => state.navigate,
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    firebaseUser: null,
    isAuthenticated: false,
    profile: null,
    residentPasswordRequired: state.residentPasswordRequired,
    signIn: state.signIn,
    signInWithPhone: state.signInWithPhone,
  }),
}));
vi.mock('@/context/I18nContext', () => ({
  useI18n: () => ({
    lang: 'en',
    setLang: vi.fn(),
    t: (key: TranslationKey) => translate('en', key),
  }),
}));
vi.mock('@/context/SettingsContext', () => ({
  useSettings: () => ({ settings: { name: 'Test building' } }),
}));
vi.mock('@/components/layout/ForgotPasswordDialog', () => ({
  ForgotPasswordDialog: () => null,
}));

import { LoginPage } from '@/pages/LoginPage';
import { Banner } from '@/components/ui/Feedback';

interface Control {
  id?: string;
  children?: ReactNode;
  'aria-pressed'?: boolean;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: () => void;
  onSubmit?: (event: { preventDefault: () => void }) => Promise<void> | void;
}

function findControl(
  tree: ReactNode,
  matches: (element: ReactElement<Control>) => boolean,
): ReactElement<Control> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<Control>(child)) continue;
    if (matches(child)) return child;
    const result = findControl(child.props.children, matches);
    if (result) return result;
  }
}

function renderPage() {
  state.cursor = 0;
  return LoginPage();
}

beforeEach(() => {
  state.values = [];
  state.cursor = 0;
  state.residentPasswordRequired = false;
  state.signIn.mockReset().mockResolvedValue(undefined);
  state.signInWithPhone.mockReset().mockResolvedValue(undefined);
  state.navigate.mockReset();
});

describe('login page phone-only mode', () => {
  it('hides the password field by default when resident password login is disabled and signs in by phone only', async () => {
    const initial = renderPage();
    expect(findControl(initial, (el) => el.props.id === 'login-identifier')).toBeDefined();
    expect(findControl(initial, (el) => el.props.id === 'login-password')).toBeUndefined();
    expect(
      findControl(
        initial,
        (el) => el.type === 'button' && el.props.children === translate('en', 'auth.forgot'),
      ),
    ).toBeUndefined();

    const phoneInput = findControl(initial, (el) => el.props.id === 'login-identifier');
    phoneInput?.props.onChange?.({ target: { value: '0791234567' } });

    const form = findControl(renderPage(), (el) => el.type === 'form');
    await form?.props.onSubmit?.({ preventDefault: vi.fn() });

    expect(state.signInWithPhone).toHaveBeenCalledExactlyOnceWith('0791234567');
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.navigate).toHaveBeenCalledExactlyOnceWith('/my', { replace: true });
  });

  it('lets the treasurer switch to password sign-in when resident password login is disabled', async () => {
    const initial = renderPage();
    const treasurerTab = findControl(
      initial,
      (el) => el.type === 'button' && el.props.children === translate('en', 'auth.treasurerTab'),
    );
    expect(treasurerTab).toBeDefined();
    treasurerTab?.props.onClick?.();

    const withPassword = renderPage();
    const phoneInput = findControl(withPassword, (el) => el.props.id === 'login-identifier');
    const passwordInput = findControl(withPassword, (el) => el.props.id === 'login-password');
    expect(passwordInput).toBeDefined();

    phoneInput?.props.onChange?.({ target: { value: '0790000000' } });
    passwordInput?.props.onChange?.({ target: { value: 'SecretPass1!' } });

    const form = findControl(renderPage(), (el) => el.type === 'form');
    await form?.props.onSubmit?.({ preventDefault: vi.fn() });

    expect(state.signIn).toHaveBeenCalledExactlyOnceWith('0790000000', 'SecretPass1!');
    expect(state.signInWithPhone).not.toHaveBeenCalled();
    expect(state.navigate).toHaveBeenCalledExactlyOnceWith('/', { replace: true });
  });

  it('shows a localized error when phone-only sign-in fails for an unregistered number', async () => {
    state.signInWithPhone.mockRejectedValueOnce({ code: 'app/phone-not-registered' });
    const phoneInput = findControl(renderPage(), (el) => el.props.id === 'login-identifier');
    phoneInput?.props.onChange?.({ target: { value: '0799999999' } });

    const form = findControl(renderPage(), (el) => el.type === 'form');
    await form?.props.onSubmit?.({ preventDefault: vi.fn() });

    const banner = findControl(renderPage(), (el) => el.type === Banner);
    expect(banner?.props.children).toBe(translate('en', 'errors.phoneNotRegistered'));
  });

  it('shows only the password form when resident password login is enabled', () => {
    state.residentPasswordRequired = true;
    const tree = renderPage();
    expect(findControl(tree, (el) => el.props.id === 'login-password')).toBeDefined();
    expect(
      findControl(
        tree,
        (el) => el.type === 'button' && el.props.children === translate('en', 'auth.treasurerTab'),
      ),
    ).toBeUndefined();
  });
});
