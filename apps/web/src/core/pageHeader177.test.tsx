// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './index';

describe('PageHeader vertical metrics (#177)', () => {
  it('keeps the measured 4px top / 20px bottom spacing', () => {
    const { container } = render(<PageHeader title="Tiêu đề" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('mt-1');
    expect(root.className).toContain('mb-5');
    expect(root.className).not.toContain('mt-1.5');
  });
});
