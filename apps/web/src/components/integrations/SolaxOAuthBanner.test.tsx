// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SolaxOAuthBanner } from './SolaxOAuthBanner';
import { SOLAX_REASON_COPY } from './solax-reasons';

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/settings'); });

describe('SolaX sign-in outcome copy', () => {
  it.each([
    ['oauth_completed', /đã hoàn tất ủy quyền OAuth/],
    ['connection_busy', /đang đồng bộ dữ liệu/],
    ['oauth_disabled', /đang tắt cho tổ chức demo/],
    ['something_new', /Không thể hoàn tất ủy quyền SolaX/],
  ])('shows Vietnamese copy for reason %s', (reason, re) => {
    window.history.replaceState(null, '', `/settings?solax=error&reason=${reason}`);
    render(<SolaxOAuthBanner />);
    expect(screen.getByRole('alert').textContent).toMatch(re);
  });
  it('renders nothing without the query', () => {
    render(<SolaxOAuthBanner />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('covers every reason the API can emit', () => {
    expect(Object.keys(SOLAX_REASON_COPY).sort()).toEqual(['connection_busy', 'connection_unavailable', 'denied', 'exchange_failed', 'invalid_request', 'invalid_state', 'oauth_completed', 'oauth_disabled', 'unavailable']);
  });
});
