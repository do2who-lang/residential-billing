import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type TranslationKey } from '@/lib/i18n';
import type { BuildingSettings } from '@/types/models';

const state = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  settings: {
    name: 'Cedar Building',
    address: 'Amman',
    currency: 'JOD',
    defaultLang: 'en' as 'en' | 'ar',
    cashOnHandMinor: 0,
    cashCountedAt: null,
    residentPasswordRequired: false,
  } as BuildingSettings,
  saveSettings: vi.fn<(next: BuildingSettings) => Promise<void>>(),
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
  useEffect: () => {},
}));
vi.mock('@/context/I18nContext', () => ({
  useI18n: () => ({
    lang: 'en',
    t: (key: TranslationKey) => translate('en', key),
  }),
}));
vi.mock('@/context/SettingsContext', () => ({
  useSettings: () => ({
    settings: state.settings,
    saveSettings: state.saveSettings,
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    profile: { displayName: 'Treasurer', phone: '+962790000000' },
  }),
}));

import { SettingsPage } from '@/pages/SettingsPage';
import { Button } from '@/components/ui/Button';

interface Control {
  id?: string;
  checked?: boolean;
  children?: ReactNode;
  onChange?: (event: { target: { checked: boolean; value?: string } }) => void;
  onClick?: () => void;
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
  return SettingsPage();
}

beforeEach(() => {
  state.values = [];
  state.cursor = 0;
  state.settings = {
    name: 'Cedar Building',
    address: 'Amman',
    currency: 'JOD',
    defaultLang: 'en',
    cashOnHandMinor: 0,
    cashCountedAt: null,
    residentPasswordRequired: false,
  };
  state.saveSettings.mockReset().mockResolvedValue(undefined);
});

describe('settings resident password toggle', () => {
  it('allows the treasurer to enable or disable resident password sign-in and saves the choice', async () => {
    const initial = renderPage();
    const checkbox = findControl(
      initial,
      (el) => el.props.id === 'settings-require-resident-password',
    );
    expect(checkbox).toBeDefined();
    expect(checkbox?.props.checked).toBe(false);

    checkbox?.props.onChange?.({ target: { checked: true } });

    const updated = renderPage();
    const checkedBox = findControl(
      updated,
      (el) => el.props.id === 'settings-require-resident-password',
    );
    expect(checkedBox?.props.checked).toBe(true);

    const saveButton = findControl(
      updated,
      (el) => el.type === Button && el.props.children === translate('en', 'action.save'),
    );
    expect(saveButton).toBeDefined();
    await saveButton?.props.onClick?.();

    expect(state.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Cedar Building',
        residentPasswordRequired: true,
      }),
    );
  });
});
