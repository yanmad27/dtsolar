// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppRoutes } from './router';

describe('web smoke', () => {
  it('redirects unauthenticated users to the login page', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/dashboard']}><AppRoutes /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Đăng nhập', { selector: 'h1' })).toBeTruthy();
  });
});
