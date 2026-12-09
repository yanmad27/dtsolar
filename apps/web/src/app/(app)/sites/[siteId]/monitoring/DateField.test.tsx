// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { DateField } from './DateField';

afterEach(cleanup);

function Harness() {
  const [date, setDate] = useState('2026-12-09');
  return <><DateField committed={date} range="day" onCommit={setDate} /><output data-testid="committed">{date}</output></>;
}

describe('DateField', () => {
  it('keeps partial typing and commits only a complete valid date', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Ngày') as HTMLInputElement;
    expect(input.value).toBe('09/12/2026');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: '1' } });
    fireEvent.change(input, { target: { value: '15/03' } });
    expect(input.value).toBe('15/03');
    expect(screen.getByTestId('committed').textContent).toBe('2026-12-09');
    fireEvent.change(input, { target: { value: '15/03/2026' } });
    expect(input.value).toBe('15/03/2026');
    expect(screen.getByTestId('committed').textContent).toBe('2026-03-15');
  });
  it('prev/next steps the committed date and resyncs the text', () => {
    render(<Harness />);
    fireEvent.click(screen.getByLabelText('Kỳ trước'));
    expect((screen.getByLabelText('Ngày') as HTMLInputElement).value).toBe('08/12/2026');
  });
});
