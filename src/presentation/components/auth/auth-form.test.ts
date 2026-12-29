import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Exercise the form callbacks without a browser, Firebase or analytics network calls.
test('signup tracks first edits, native validation and pre-consent Google clicks without input data', () => {
  const events: [string, Record<string, string>][] = [];
  let focused = false;
  let signup = false;
  type Control = { ref?: { current: unknown }; 'data-signup-form'?: boolean; type: string; onFocus(): void; onChange(event: unknown): void; onInvalid(event: unknown): void; onClick(): void };
  const controls = new Map<string, Control>();
  function jsx(tag: string, props: Control) {
    if (tag === 'div' && props['data-signup-form']) signup = true;
    if (props.ref) props.ref.current = { focus: () => { focused = true; } };
    if ((tag === 'button' || tag === 'input') && !controls.has(props.type)) controls.set(props.type, props);
  }
  const mocks: Record<string, unknown> = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useId: () => 'terms', useState: (value: unknown) => [value, () => {}], useEffect: () => {}, useRef: (current: unknown) => ({ current }) },
    '@/presentation/components/i18n-provider': { useI18n: () => ({ t: String }) },
    '@/presentation/components/analytics/track': { track: (...args: [string, Record<string, string>]) => events.push(structuredClone(args)) },
    '@/service/affiliate/referral-code': { referralCodeOrNull: () => null },
  };
  const exports = {} as typeof import('./auth-form');
  const script = ts.transpileModule(readFileSync(new URL('./auth-form.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(script, { exports, URLSearchParams, require: (id: string) => mocks[id] ?? {} });
  exports.AuthForm({ mode: 'sign-up' });
  for (const field of ['email', 'password']) {
    const input = controls.get(field)!;
    input.onFocus();
    for (const value of ['', 'private', 'private2']) input.onChange({ target: { value }, currentTarget: { value } });
    input.onInvalid({ currentTarget: { validity: { typeMismatch: field === 'email', tooShort: field === 'password' }, validationMessage: 'private' } });
  }
  controls.get('button')!.onClick();
  assert.ok(focused);
  assert.equal(signup, true);
  assert.equal([...controls.keys()][0], 'checkbox');
  for (const checked of [true, false]) controls.get('checkbox')!.onChange({ target: { checked }, currentTarget: { checked } });
  assert.deepEqual(events.map(([name]) => name), [
    'auth_form_engaged', 'email_input_started', 'signup_validation_failed', 'password_input_started',
    'signup_validation_failed', 'google_button_click', 'legal_accept_error', 'signup_validation_failed', 'terms_checked',
  ]);
  assert.deepEqual(events.filter(([name]) => name === 'signup_validation_failed').map(([, data]) => data.reason), ['invalid_format', 'too_short', 'required']);
  assert.doesNotMatch(JSON.stringify(events), /private/);
});
