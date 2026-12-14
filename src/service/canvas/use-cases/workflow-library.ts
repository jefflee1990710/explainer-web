// Never trust a canvas ID from the URL as evidence of membership.
export async function libraryScope(scope: string, canvas: string, user: string,
  member: (canvas:string,user:string)=>Promise<boolean>) {
  if (!user) throw Error('Sign in required');
  if (scope === 'community') return 'community';
  if (scope !== 'team' || typeof canvas !== 'string' || !/^[a-f0-9]{24}$/.test(canvas) || !(await member(canvas,user))) {
    throw Error('Canvas membership required');
  }
  return canvas;
}
