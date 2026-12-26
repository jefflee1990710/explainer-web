// The public site key is shared by the two production hostnames, never by localhost.
export function trialHostnames(value = process.env.TURNSTILE_HOSTNAMES ?? '') {
  return value.split(',').map(host => host.trim().toLowerCase()).filter(host =>
    host && (process.env.NODE_ENV !== 'production' || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)));
}

export async function verifyTurnstile(token: string, ip: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const hosts = trialHostnames();
  if (!secret || !hosts.length || !token || token.length > 2048) return false;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true && result.action === 'claim_trial' && hosts.includes(result.hostname);
  } catch {
    return false;
  }
}
