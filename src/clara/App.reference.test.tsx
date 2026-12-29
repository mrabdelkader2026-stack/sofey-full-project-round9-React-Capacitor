import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Reference-design smoke test: the app must boot onto Together · Living
 * Stage (never an empty/ambient screen) and every reference tab must
 * render real, non-empty content.
 */
vi.mock('./lib/backend', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/backend')>().catch(() => ({}));
  return {
    ...actual,
    authFetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    isDirectMode: () => false,
  };
});

import App from './App';

describe('Sofey reference UI', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('clara_intro_v1', 'off');
  });

  it('boots onto Together Living Stage with reference tab bar', async () => {
    render(<App />);
    expect(await screen.findByText('Together · Living Stage')).toBeTruthy();
    expect(screen.getByPlaceholderText(/Message Sofey/)).toBeTruthy();
    for (const label of ['Together', 'Talk', 'Her', 'Routines', 'Engine']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    // Stage scene + bilingual welcome bubble are present, not empty beige.
    expect(document.querySelector('.sofey-stage-bg')).toBeTruthy();
    expect(screen.getByText(/أهلاً بيك/)).toBeTruthy();
  });

  it('opens the Background & Ambience sheet from the stage', async () => {
    render(<App />);
    fireEvent.click(await screen.findByLabelText('Background and ambience'));
    expect(await screen.findByText('Background & Ambience')).toBeTruthy();
    expect(screen.getByText('Dancing Together')).toBeTruthy();
    expect(screen.getByText('Candlelit Room')).toBeTruthy();
    expect(screen.getByText(/Import Video \(MP4\)/)).toBeTruthy();
    fireEvent.click(screen.getByText('Candlelit Room'));
    await waitFor(() =>
      expect(localStorage.getItem('sofey_stage_background_v1')).toBe('candlelit-room'),
    );
  });

  it('Routines tab shows routine toggles and Talk card', async () => {
    render(<App />);
    await screen.findByText('Together · Living Stage');
    fireEvent.click(screen.getAllByText('Routines')[0]!);
    expect(await screen.findByText('Your Daily Routines')).toBeTruthy();
    expect(screen.getByText('Morning Chat')).toBeTruthy();
    expect(screen.getByText('Evening Relax')).toBeTruthy();
    expect(screen.getByText('Learn Together')).toBeTruthy();
    const toggle = screen.getByLabelText('Learn Together routine');
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(localStorage.getItem('sofey_routines_v1')).toContain('"learn":true'),
    );
  });

  it('Engine tab shows Engine & Privacy with real model state', async () => {
    render(<App />);
    await screen.findByText('Together · Living Stage');
    fireEvent.click(screen.getAllByText('Engine')[0]!);
    expect(await screen.findByText('Engine & Privacy')).toBeTruthy();
    expect(screen.getByText('On-Device Model (GGUF)')).toBeTruthy();
    expect(screen.getByText(/Egyptian Arabic \(ar-EG\)|ar-EG/)).toBeTruthy();
    expect(screen.getByText('Delete Local Data')).toBeTruthy();
  });

  it('Her tab renders persona content over the scene wash', async () => {
    render(<App />);
    await screen.findByText('Together · Living Stage');
    fireEvent.click(screen.getAllByText('Her')[0]!);
    expect(await screen.findByText(/Her · look, tone/)).toBeTruthy();
    expect(await screen.findByText('Choose Persona')).toBeTruthy();
  });
});
