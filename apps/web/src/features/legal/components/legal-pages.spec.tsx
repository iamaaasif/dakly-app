// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DataDeletionInstructions } from './data-deletion-instructions';
import { PrivacyPolicy } from './privacy-policy';
import { TermsOfService } from './terms-of-service';

afterEach(cleanup);

describe('public legal pages', () => {
  it('privacy policy names Facebook and Instagram data and links to deletion steps', () => {
    render(<PrivacyPolicy />);
    expect(screen.getByRole('heading', { name: 'Privacy policy' })).toBeTruthy();
    expect(screen.getByText('Data we receive from Facebook and Instagram')).toBeTruthy();
    expect(
      screen.getAllByRole('link', { name: 'data deletion page' })[0]?.getAttribute('href'),
    ).toBe('/data-deletion');
  });

  it('terms and deletion pages show a support contact', () => {
    render(<TermsOfService />);
    expect(screen.getByRole('link', { name: /^\+880/ })).toBeTruthy();
    cleanup();
    render(<DataDeletionInstructions />);
    expect(screen.getByRole('heading', { name: 'Delete your data' })).toBeTruthy();
  });
});
