/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { TalkingHeadPipFields } from './talking-head-pip-fields';

Object.assign(globalThis, { React });

test('talking head pip fields offer four corners and four frames', () => {
  const html = renderToStaticMarkup(
    <TalkingHeadPipFields isZh={false} toolParams={{}} onToolParam={() => undefined} />,
  );
  for (const label of ['Top left', 'Top right', 'Bottom left', 'Bottom right', 'Rectangle', 'Rounded', 'Circle', 'Circle border']) {
    assert.ok(html.includes(label), label);
  }
});
