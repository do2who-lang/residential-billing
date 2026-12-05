import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SectionCard } from '@/components/ui/Page';

describe('SectionCard', () => {
  it('renders body without a toggle button when not collapsible', () => {
    const markup = renderToStaticMarkup(
      createElement(SectionCard, {
        title: 'Details',
        children: createElement('p', null, 'Body content'),
      }),
    );
    expect(markup).toContain('Details');
    expect(markup).toContain('Body content');
    expect(markup).not.toContain('aria-expanded');
  });

  it('starts expanded when collapsible without defaultCollapsed', () => {
    const markup = renderToStaticMarkup(
      createElement(SectionCard, {
        title: 'Details',
        collapsible: true,
        children: createElement('p', null, 'Body content'),
      }),
    );
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain('Body content');
  });

  it('starts collapsed when collapsible and defaultCollapsed are true', () => {
    const markup = renderToStaticMarkup(
      createElement(SectionCard, {
        title: 'Monthly summary',
        collapsible: true,
        defaultCollapsed: true,
        children: createElement('p', null, 'Hidden body'),
      }),
    );
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain('Hidden body');
  });

  it('places the collapse toggle button at row end after actions', () => {
    const markup = renderToStaticMarkup(
      createElement(SectionCard, {
        title: 'Building payment status',
        collapsible: true,
        actions: createElement('span', null, '5 / 7 settled'),
        children: createElement('p', null, 'Body content'),
      }),
    );
    const actionsIndex = markup.indexOf('5 / 7 settled');
    const toggleIndex = markup.indexOf('aria-expanded="true"');
    expect(actionsIndex).toBeGreaterThan(-1);
    expect(toggleIndex).toBeGreaterThan(actionsIndex);
  });
});
