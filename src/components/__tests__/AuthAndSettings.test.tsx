import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDriveStore } from '../../store/useDriveStore';
import { AuthScreen } from '../AuthScreen';
import { SettingsModal } from '../SettingsModal';

describe('Faz 3 AuthScreen & SettingsModal Security/UX', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    useDriveStore.getState().setLocale('tr');
  });

  it('SettingsModal never prefills built-in env API credentials into visible inputs', () => {
    render(<SettingsModal open={true} onClose={vi.fn()} />);

    const apiIdInput = screen.getByPlaceholderText('API ID') as HTMLInputElement;
    const apiHashInput = screen.getByPlaceholderText('API Hash') as HTMLInputElement;

    // Must be empty when user has not explicitly saved custom overrides
    expect(apiIdInput.value).toBe('');
    expect(apiHashInput.value).toBe('');
    expect(apiHashInput.type).toBe('password');
  });

  it('AuthScreen renders custom searchable country picker and primary Telegram CTA', () => {
    render(<AuthScreen />);

    // Primary Telegram submit button exists
    const sendCodeBtn = screen.getByRole('button', { name: /Doğrulama Kodu Gönder/i });
    expect(sendCodeBtn).toBeInTheDocument();

    // Open custom searchable country picker
    const pickerTrigger = screen.getByRole('button', { name: /TR \+90/i });
    fireEvent.click(pickerTrigger);

    const searchInput = screen.getByPlaceholderText('Ülke veya kod ara...');
    fireEvent.change(searchInput, { target: { value: 'ABD' } });

    const usOption = screen.getByRole('option', { name: /\+1/i });
    fireEvent.click(usOption);

    expect(screen.getByRole('button', { name: /US \+1/i })).toBeInTheDocument();
  });
});
