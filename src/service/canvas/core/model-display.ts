// Keep provider-qualified IDs intact for routing and saved graphs.
export function displayModelText(text: string): string {
  return text.replace(/\bargolink:(?=[a-z0-9])/gi, '');
}
